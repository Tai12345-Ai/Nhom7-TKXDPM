import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { Database } from '../infrastructure/database';
import { AuthenticationException, InvalidInputException } from '../exceptions/aims.exceptions';
import { enqueueOutboxEvent } from '../notifications/outbox-events';
import { Passwords } from './passwords';
import { StaffRequest, StaffUser } from './staff-authorization';
export { requireRole } from './staff-authorization';
export type { StaffRequest, StaffUser } from './staff-authorization';
export const STAFF_SESSION_COOKIE = 'aims_staff';
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Common. Dùng UserAccount, Role, StaffSession, PasswordReset, AuditLog và OutboxEvent với
 *   UserAccountController, ProductManagementController, OrderReviewService; OutboxEvent qua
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
 * Lab 12 - SOLID · PIC: cả nhóm
 * [SRP] Chấp nhận được: đăng nhập, phiên và mật khẩu cùng dữ liệu định danh. [OCP][LSP][ISP] Không vi phạm.
 * [DIP-01/05] VI PHẠM. Database + SQL (UserAccount, StaffSession, PasswordReset, AuditLog) và
 *   enqueueOutboxEvent. Điểm đạt: băm mật khẩu qua Passwords được inject.
 */
@Injectable()
export class AuthenticationController {
  constructor(private readonly db: Database, private readonly passwords: Passwords) {}
  /** Design op authenticate(email, password). */
  async authenticate(email: string, password: string) {
    if (typeof email !== 'string' || email.length > 254 || typeof password !== 'string' || password.length > 128) throw new AuthenticationException('Thông tin đăng nhập không hợp lệ.');
    const token = randomBytes(32).toString('hex');
    const result = await this.db.transaction(async client => {
      const row = (await client.query('SELECT u.*,r."roleName" FROM "UserAccount" u JOIN "Role" r USING ("roleId") WHERE LOWER(BTRIM(u."email"))=$1 FOR UPDATE OF u', [email.trim().toLowerCase()])).rows[0];
      if (!row || row.status !== 'ACTIVE' || (row.lockedUntil && new Date(row.lockedUntil).getTime() > Date.now())) return null;
      if (!await this.passwords.verify(password, row.passwordHash)) {
        await client.query('UPDATE "UserAccount" SET "loginFailures"="loginFailures"+1,"lockedUntil"=CASE WHEN "loginFailures">=4 THEN NOW()+INTERVAL \'15 minutes\' ELSE "lockedUntil" END WHERE "userId"=$1', [row.userId]);
        return null; // Commit failure count; throwing inside the transaction would roll it back.
      }
      await client.query('UPDATE "UserAccount" SET "loginFailures"=0,"lockedUntil"=NULL WHERE "userId"=$1', [row.userId]);
      await client.query('INSERT INTO "StaffSession" ("tokenHash","userId") VALUES ($1,$2)', [digest(token), row.userId]);
      return { userId: row.userId, email: row.email, roleName: row.roleName };
    });
    if (!result) throw new AuthenticationException('Thông tin đăng nhập không hợp lệ hoặc tài khoản không thể truy cập.');
    return { token, user: result };
  }
  async find(token: unknown): Promise<StaffUser> {
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw new AuthenticationException('Cần đăng nhập nhân viên.');
    const user = (await this.db.query('SELECT u."userId",u."email",r."roleName" FROM "StaffSession" s JOIN "UserAccount" u USING ("userId") JOIN "Role" r USING ("roleId") WHERE s."tokenHash"=$1 AND s."expiresAt">NOW() AND u."status"=\'ACTIVE\'', [digest(token)])).rows[0];
    if (!user) throw new AuthenticationException('Phiên đăng nhập không hợp lệ.');
    return user;
  }
  async logout(token: unknown) {
    if (typeof token === 'string') await this.db.query('DELETE FROM "StaffSession" WHERE "tokenHash"=$1', [digest(token)]);
  }
  async changePassword(user: StaffUser, oldPassword: string, newPassword: string) {
    const hash = await this.passwords.hash(newPassword);
    await this.db.transaction(async client => {
      const account = (await client.query('SELECT * FROM "UserAccount" WHERE "userId"=$1 FOR UPDATE', [user.userId])).rows[0];
      if (!account || account.status !== 'ACTIVE' || !await this.passwords.verify(oldPassword, account.passwordHash)) throw new AuthenticationException('Mật khẩu hiện tại không đúng.');
      await client.query('UPDATE "UserAccount" SET "passwordHash"=$2 WHERE "userId"=$1', [user.userId, hash]);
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
      await client.query('UPDATE "UserAccount" SET "passwordHash"=$2,"loginFailures"=0,"lockedUntil"=NULL WHERE "userId"=$1', [user.userId, hash]);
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
    const request = context.switchToHttp().getRequest<StaffRequest>(); request.staff = await this.auth.find(request.cookies?.[STAFF_SESSION_COOKIE]); return true;
  }
}
