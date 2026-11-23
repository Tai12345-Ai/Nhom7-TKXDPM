import { BadRequestException, CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { Request } from 'express';
import { Database } from '../database';
import { Passwords } from './passwords';
export interface StaffUser { userId: number; roleName: string; email: string }
export type StaffRequest = Request & { staff: StaffUser };
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
export function requireRole(user: StaffUser, role: 'ADMIN' | 'PRODUCT_MANAGER') {
  if (!user || user.roleName !== role) throw new ForbiddenException('Không có quyền thực hiện thao tác.');
}
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Common. Dùng UserAccount, Role, StaffSession, PasswordReset, AuditLog và OutboxEvent với
 *   Administrator, ProductManager, OrderReview và OutboxDispatcher.
 * - Stamp. find/logout nhận toàn bộ Request để đọc một cookie. changePassword chỉ dùng userId từ
 *   StaffUser.
 * - Data. Passwords.hash/verify nhận mật khẩu và hash cần thiết. login và reset nhận các chuỗi xác
 *   thực tương ứng.
 * - External. Dùng Database.pool/transaction và schema PostgreSQL. Token và digest phụ thuộc
 *   node:crypto.
 *
 * Cohesion - Communicational. Thao tác xác thực, phiên và mật khẩu cùng dùng dữ liệu nhân viên và
 * thông tin định danh.
 */
@Injectable()
export class StaffAuth {
  constructor(private readonly db: Database, private readonly passwords: Passwords) {}
  async login(email: string, password: string) {
    if (typeof email !== 'string' || email.length > 254 || typeof password !== 'string' || password.length > 128) throw new UnauthorizedException('Thông tin đăng nhập không hợp lệ.');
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
    if (!result) throw new UnauthorizedException('Thông tin đăng nhập không hợp lệ hoặc tài khoản không thể truy cập.');
    return { token, user: result };
  }
  async find(request: Request): Promise<StaffUser> {
    const token = request.cookies?.aims_staff;
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw new UnauthorizedException('Cần đăng nhập nhân viên.');
    const user = (await this.db.pool.query('SELECT u."userId",u."email",r."roleName" FROM "StaffSession" s JOIN "UserAccount" u USING ("userId") JOIN "Role" r USING ("roleId") WHERE s."tokenHash"=$1 AND s."expiresAt">NOW() AND u."status"=\'ACTIVE\'', [digest(token)])).rows[0];
    if (!user) throw new UnauthorizedException('Phiên đăng nhập không hợp lệ.');
    return user;
  }
  async logout(request: Request) {
    const token = request.cookies?.aims_staff;
    if (typeof token === 'string') await this.db.pool.query('DELETE FROM "StaffSession" WHERE "tokenHash"=$1', [digest(token)]);
  }
  async changePassword(user: StaffUser, oldPassword: string, newPassword: string) {
    const hash = await this.passwords.hash(newPassword);
    await this.db.transaction(async client => {
      const account = (await client.query('SELECT * FROM "UserAccount" WHERE "userId"=$1 FOR UPDATE', [user.userId])).rows[0];
      if (!account || account.status !== 'ACTIVE' || !await this.passwords.verify(oldPassword, account.passwordHash)) throw new UnauthorizedException('Mật khẩu hiện tại không đúng.');
      await client.query('UPDATE "UserAccount" SET "passwordHash"=$2 WHERE "userId"=$1', [user.userId, hash]);
      await client.query('DELETE FROM "StaffSession" WHERE "userId"=$1', [user.userId]);
      await client.query('INSERT INTO "AuditLog" ("userId","action","target") VALUES ($1,\'PASSWORD_CHANGED\',$2)', [user.userId, String(user.userId)]);
      await client.query('INSERT INTO "OutboxEvent" ("dedupKey","eventType","aggregateId","payload") VALUES ($1,\'PASSWORD_CHANGED\',$2,$3)', ['password-changed:' + randomBytes(16).toString('hex'), user.userId, { email: account.email }]);
    });
    return { changed: true, loginRequired: true };
  }
  async resetPassword(token: string, password: string) {
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw new BadRequestException('Mã đặt lại không hợp lệ.');
    const hash = await this.passwords.hash(password);
    await this.db.transaction(async client => {
      // User first, reset token second: same lock order as Administrator.triggerReset.
      const reset = (await client.query('SELECT "userId" FROM "PasswordReset" WHERE "tokenHash"=$1', [digest(token)])).rows[0];
      if (!reset) throw new BadRequestException('Mã đặt lại không hợp lệ.');
      const user = (await client.query('SELECT * FROM "UserAccount" WHERE "userId"=$1 FOR UPDATE', [reset.userId])).rows[0];
      const accepted = await client.query('UPDATE "PasswordReset" SET "usedAt"=NOW() WHERE "tokenHash"=$1 AND "usedAt" IS NULL AND "expiresAt">NOW() RETURNING "userId"', [digest(token)]);
      if (!accepted.rowCount || !user || user.status !== 'ACTIVE') throw new BadRequestException('Mã đặt lại hết hạn hoặc không còn hợp lệ.');
      await client.query('UPDATE "UserAccount" SET "passwordHash"=$2,"loginFailures"=0,"lockedUntil"=NULL WHERE "userId"=$1', [user.userId, hash]);
      await client.query('DELETE FROM "StaffSession" WHERE "userId"=$1', [user.userId]);
      await client.query('UPDATE "PasswordReset" SET "usedAt"=NOW() WHERE "userId"=$1 AND "usedAt" IS NULL', [user.userId]);
      await client.query('INSERT INTO "AuditLog" ("userId","action","target") VALUES ($1,\'PASSWORD_RESET_COMPLETED\',$2)', [user.userId, String(user.userId)]);
      await client.query('INSERT INTO "OutboxEvent" ("dedupKey","eventType","aggregateId","payload") VALUES ($1,\'PASSWORD_CHANGED\',$2,$3)', ['reset-complete:' + randomBytes(16).toString('hex'), user.userId, { email: user.email }]);
    });
    return { changed: true };
  }
}
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Stamp. Đưa StaffRequest cho StaffAuth.find dù hàm chỉ đọc cookie.
 * - Data. StaffUser trả từ StaffAuth là hợp đồng truyền tới StaffController,
 *   ProductManagerController, OrderReviewController và AdministratorController.
 * - External. Lấy request từ ExecutionContext của NestJS.
 *
 * Cohesion - Functional. Xác thực phiên nhân viên và gắn StaffUser lên StaffRequest cho các route
 * được bảo vệ.
 */
@Injectable()
export class StaffGuard implements CanActivate {
  constructor(private readonly auth: StaffAuth) {}
  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<StaffRequest>(); request.staff = await this.auth.find(request); return true;
  }
}
