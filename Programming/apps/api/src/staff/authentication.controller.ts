import { CanActivate, ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { Database } from '../infrastructure/database';
import { AuthenticationException, AuthorizationException, InvalidInputException } from '../exceptions/aims.exceptions';
import { enqueueOutboxEvent } from '../notifications/outbox-events';
import { Passwords } from './passwords';
import { StaffRequest, StaffUser } from './staff-authorization';
export { requireRole } from './staff-authorization';
export type { StaffRequest, StaffUser } from './staff-authorization';
export const STAFF_SESSION_COOKIE = 'aims_staff';
const TEMPORARY_PASSWORD_ALLOWED = 'aims:temporary-password-allowed';
/** Đánh dấu route vẫn dùng được khi tài khoản còn mật khẩu tạm. */
export const AllowTemporaryPassword = () => SetMetadata(TEMPORARY_PASSWORD_ALLOWED, true);
export const STAFF_DEVICE_COOKIE = 'aims_device';
const MAX_FAILURES = 5;
/** Hash scrypt hợp lệ của một chuỗi ngẫu nhiên: email không tồn tại cũng tốn thời gian kiểm tra như email có thật. */
const DUMMY_HASH = `scrypt$${'0'.repeat(32)}$${'0'.repeat(128)}`;
/** Nơi đăng nhập: địa chỉ người gọi và cookie của trình duyệt từng đăng nhập thành công. */
export interface LoginClient { address?: string; device?: unknown }
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Common. Dùng UserAccount, Role, StaffSession, PasswordReset, AuditLog và OutboxEvent với
 *   UserAccountController, ProductManagementController, OrderReviewService, RefundService; OutboxEvent qua
 *   enqueueOutboxEvent.
 * - Data. find/logout nhận đúng token phiên (trước đây nhận cả Express Request - stamp coupling).
 *   changePassword chỉ dùng userId và email của StaffUser.
 * - Data. Passwords.hash/verify nhận mật khẩu và hash cần thiết. login và reset nhận các chuỗi xác
 *   thực tương ứng.
 * - External. Dùng Database.query/transaction và schema PostgreSQL. Token và digest phụ thuộc
 *   node:crypto.
 *
 * Cohesion - Communicational. Thao tác xác thực, phiên và mật khẩu cùng dùng dữ liệu nhân viên và
 * thông tin định danh.
 */
/**
 * Lab 12 - SOLID · PIC: Trần Hoài Nam (UC22, UC23), Dương Thanh Minh (UC21)
 * [SRP] Chấp nhận được: đăng nhập, phiên và mật khẩu cùng dữ liệu định danh. [OCP][LSP][ISP] Không vi phạm.
 * [DIP-01] CHẤP NHẬN. SQL nằm ngay trong lớp vì hệ thống chỉ chạy PostgreSQL; thêm repository lúc này chỉ tăng số lớp mà chưa có hiện thực thứ hai (SDD 5.3.2). Băm mật khẩu qua Passwords được inject.
 */
@Injectable()
export class AuthenticationController {
  constructor(private readonly db: Database, private readonly passwords: Passwords) {}
  /**
   * Design op authenticate(email, password). Sai 5 lần thì khóa 15 phút đúng nguồn đã gõ sai (trình duyệt đã từng đăng
   * nhập, hoặc địa chỉ mạng), không khóa cả tài khoản: người lạ biết email không thể chặn chủ tài khoản.
   */
  async authenticate(email: string, password: string, from: LoginClient = {}) {
    if (typeof email !== 'string' || email.length > 254 || typeof password !== 'string' || password.length > 128) throw new AuthenticationException('Thông tin đăng nhập không hợp lệ.');
    const token = randomBytes(32).toString('hex'), device = randomBytes(32).toString('hex');
    const result = await this.db.transaction(async client => {
      const row = (await client.query('SELECT u.*,r."roleName" FROM "UserAccount" u JOIN "Role" r USING ("roleId") WHERE LOWER(BTRIM(u."email"))=$1 FOR UPDATE OF u', [email.trim().toLowerCase()])).rows[0];
      if (!row || row.status !== 'ACTIVE') { await this.passwords.verify(password, DUMMY_HASH); return null; }
      const known = typeof from.device === 'string' && /^[a-f0-9]{64}$/.test(from.device) ? 'd:' + digest(from.device).slice(0, 60) : null;
      const buckets = (await client.query('SELECT "source","lockedUntil" FROM "LoginThrottle" WHERE "userId"=$1 AND "source"=ANY($2::text[])', [row.userId, [known, 'a:' + (from.address ?? 'unknown')]])).rows;
      const source = buckets.some(b => b.source === known) ? known! : 'a:' + (from.address ?? 'unknown');
      const lockedUntil = buckets.find(b => b.source === source)?.lockedUntil;
      const locked = Boolean(lockedUntil) && new Date(lockedUntil).getTime() > Date.now();
      const matches = await this.passwords.verify(password, row.passwordHash);
      if (locked) return null;
      if (!matches) {
        await client.query(`INSERT INTO "LoginThrottle" ("userId","source","failures") VALUES ($1,$2,1) ON CONFLICT ("userId","source") DO UPDATE SET
          "failures"=CASE WHEN "LoginThrottle"."lockedUntil"<=NOW() THEN 1 ELSE "LoginThrottle"."failures"+1 END,
          "lockedUntil"=CASE WHEN "LoginThrottle"."lockedUntil" IS NULL AND "LoginThrottle"."failures"+1>=$3 THEN NOW()+INTERVAL '15 minutes' ELSE NULL END,"updatedAt"=NOW()`, [row.userId, source, MAX_FAILURES]);
        return null; // Commit failure count; throwing inside the transaction would roll it back.
      }
      await client.query('DELETE FROM "LoginThrottle" WHERE "userId"=$1 AND "source"=$2', [row.userId, source]);
      await client.query('INSERT INTO "LoginThrottle" ("userId","source") VALUES ($1,$2)', [row.userId, 'd:' + digest(device).slice(0, 60)]);
      await client.query('INSERT INTO "StaffSession" ("tokenHash","userId") VALUES ($1,$2)', [digest(token), row.userId]);
      return { userId: row.userId, email: row.email, roleName: row.roleName, mustChangePassword: row.mustChangePassword === true };
    });
    if (!result) throw new AuthenticationException('Thông tin đăng nhập không hợp lệ hoặc tài khoản không thể truy cập. Sau 5 lần sai, hãy đợi 15 phút.');
    return { token, device, user: result };
  }
  async find(token: unknown): Promise<StaffUser> {
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw new AuthenticationException('Cần đăng nhập nhân viên.');
    const user = (await this.db.query('SELECT u."userId",u."email",u."mustChangePassword",r."roleName" FROM "StaffSession" s JOIN "UserAccount" u USING ("userId") JOIN "Role" r USING ("roleId") WHERE s."tokenHash"=$1 AND s."expiresAt">NOW() AND u."status"=\'ACTIVE\'', [digest(token)])).rows[0];
    if (!user) throw new AuthenticationException('Phiên đăng nhập không hợp lệ.');
    return user;
  }
  async logout(token: unknown) {
    if (typeof token === 'string') await this.db.query('DELETE FROM "StaffSession" WHERE "tokenHash"=$1', [digest(token)]);
  }
  async changePassword(user: StaffUser, oldPassword: string, newPassword: string) {
    if (oldPassword === newPassword) throw new InvalidInputException('Mật khẩu mới phải khác mật khẩu hiện tại.');
    const hash = await this.passwords.hash(newPassword);
    await this.db.transaction(async client => {
      const account = (await client.query('SELECT * FROM "UserAccount" WHERE "userId"=$1 FOR UPDATE', [user.userId])).rows[0];
      if (!account || account.status !== 'ACTIVE' || !await this.passwords.verify(oldPassword, account.passwordHash)) throw new InvalidInputException('Mật khẩu hiện tại không đúng.');
      await client.query('UPDATE "UserAccount" SET "passwordHash"=$2,"mustChangePassword"=FALSE WHERE "userId"=$1', [user.userId, hash]);
      await client.query('DELETE FROM "StaffSession" WHERE "userId"=$1', [user.userId]);
      await client.query('INSERT INTO "AuditLog" ("userId","action","target") VALUES ($1,\'PASSWORD_CHANGED\',$2)', [user.userId, String(user.userId)]);
      await enqueueOutboxEvent(client, 'password-changed:' + randomBytes(16).toString('hex'), 'PASSWORD_CHANGED', user.userId, { email: account.email });
    });
    return { changed: true, loginRequired: true };
  }
  async resetPassword(token: string, password: string) {
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw new InvalidInputException('Mã đặt lại không hợp lệ.');
    const hash = await this.passwords.hash(password);
    await this.db.transaction(async client => {
      // User first, reset token second: same lock order as UserAccountController.triggerPasswordReset.
      const reset = (await client.query('SELECT "userId" FROM "PasswordReset" WHERE "tokenHash"=$1', [digest(token)])).rows[0];
      if (!reset) throw new InvalidInputException('Mã đặt lại không hợp lệ.');
      const user = (await client.query('SELECT * FROM "UserAccount" WHERE "userId"=$1 FOR UPDATE', [reset.userId])).rows[0];
      const accepted = await client.query('UPDATE "PasswordReset" SET "usedAt"=NOW() WHERE "tokenHash"=$1 AND "usedAt" IS NULL AND "expiresAt">NOW() RETURNING "userId"', [digest(token)]);
      if (!accepted.rowCount || !user || user.status !== 'ACTIVE') throw new InvalidInputException('Mã đặt lại hết hạn hoặc không còn hợp lệ.');
      await client.query('UPDATE "UserAccount" SET "passwordHash"=$2,"mustChangePassword"=FALSE WHERE "userId"=$1', [user.userId, hash]);
      await client.query('DELETE FROM "LoginThrottle" WHERE "userId"=$1', [user.userId]);
      await client.query('DELETE FROM "StaffSession" WHERE "userId"=$1', [user.userId]);
      await client.query('UPDATE "PasswordReset" SET "usedAt"=NOW() WHERE "userId"=$1 AND "usedAt" IS NULL', [user.userId]);
      await client.query('INSERT INTO "AuditLog" ("userId","action","target") VALUES ($1,\'PASSWORD_RESET_COMPLETED\',$2)', [user.userId, String(user.userId)]);
      await enqueueOutboxEvent(client, 'reset-complete:' + randomBytes(16).toString('hex'), 'PASSWORD_CHANGED', user.userId, { email: user.email });
    });
    return { changed: true };
  }
}
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. Chỉ đưa cookie aims_staff cho AuthenticationController.find (trước đây đưa cả request).
 * - Data. StaffUser trả từ AuthenticationController là hợp đồng truyền tới các boundary
 *   (StaffApi, ProductManagementApi, PendingOrderApi, UserAccountApi).
 * - External. Lấy request từ ExecutionContext của NestJS.
 *
 * Cohesion - Functional. Xác thực phiên nhân viên và gắn StaffUser lên StaffRequest cho các route
 * được bảo vệ.
 */
@Injectable()
export class StaffGuard implements CanActivate {
  constructor(private readonly auth: AuthenticationController) {}
  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<StaffRequest>(); request.staff = await this.auth.find(request.cookies?.[STAFF_SESSION_COOKIE]);
    // Mật khẩu tạm do Administrator đặt: chỉ được xem mình là ai và đổi mật khẩu.
    if (request.staff.mustChangePassword && !Reflect.getMetadata(TEMPORARY_PASSWORD_ALLOWED, context.getHandler())) throw new AuthorizationException('Bạn cần đổi mật khẩu tạm trước khi sử dụng hệ thống.');
    return true;
  }
}
