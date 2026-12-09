import { Inject, Injectable, Optional } from '@nestjs/common';
import { isEmail } from 'class-validator';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { APP_CONFIG, AppConfig, loadConfig } from '../infrastructure/config';
import { Database, Queryable } from '../infrastructure/database';
import { InvalidInputException, ResourceNotFoundException } from '../exceptions/aims.exceptions';
import { enqueueOutboxEvent } from '../notifications/outbox-events';
import { Passwords } from '../staff/passwords';
import { requireActiveRole, requireRole, StaffUser } from '../staff/staff-authorization';

export interface AccountPatch { email?: string; roleName?: string; status?: string }
const ROLES = ['ADMIN', 'PRODUCT_MANAGER'];
const STATUSES = ['ACTIVE', 'BLOCKED', 'DEACTIVATED'];
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Common. Dùng UserAccount, Role, StaffSession, PasswordReset, AuditLog theo schema chung với
 *   AuthenticationController; sự kiện qua enqueueOutboxEvent.
 * - Data. appOrigin đến từ AppConfig qua DI (trước đây đọc process.env.APP_ORIGIN - common coupling).
 *   Quyền kiểm tra bằng requireActiveRole dùng chung.
 * - Stamp (chấp nhận được). Actor StaffUser còn email nhưng các operation chỉ cần userId, roleName.
 * - Data. Passwords.hash nhận mật khẩu. Các thao tác nhận userId, page, create input hoặc patch
 *   tương ứng.
 * - External. Database.query/transaction dùng SQL với khóa recheck quyền. Dùng
 *   class-validator và node:crypto.
 *
 * Cohesion - Communicational. Quản lý cùng tài khoản nhân viên (UC19–UC21). updateAccount gộp các
 * operation thiết kế blockAccount/unblockAccount/deactivateAccount/assignRole/updateUserEmail vì
 * màn hình UserFormDialog gửi một bản vá duy nhất.
 */
/**
 * Lab 12 - SOLID · PIC: cả nhóm (UC19-UC21 chưa có PIC riêng trong TESTING.md)
 * [SRP] Đạt (Lab 11: communicational trên tài khoản nhân viên). [OCP][LSP] Không vi phạm.
 * [ISP-06] Nhận AppConfig để lấy appOrigin. [DIP-01/05/07] VI PHẠM: Database + SQL 5 bảng,
 *   enqueueOutboxEvent, và fallback `config ?? loadConfig()` đọc thẳng môi trường.
 *   → Cải tiến: IUserAccountRepository, IDomainEventPublisher, inject APP_ORIGIN bắt buộc.
 */
@Injectable()
export class UserAccountController {
  private readonly appOrigin: string;
  constructor(private readonly db: Database, private readonly passwords: Passwords, @Optional() @Inject(APP_CONFIG) config?: AppConfig) {
    this.appOrigin = (config ?? loadConfig()).appOrigin;
  }
  /** Global admin lock keeps the "at least one active Administrator" invariant race-free. */
  private async authorize(client: Queryable, actor: StaffUser) {
    requireRole(actor, 'ADMIN');
    await client.query('SELECT pg_advisory_xact_lock(18887,2)');
    await requireActiveRole(client, actor.userId, 'ADMIN');
  }
  async listAccounts(actor: StaffUser, page = 1) {
    requireRole(actor, 'ADMIN');
    if (!Number.isInteger(page) || page < 1) throw new InvalidInputException('Trang không hợp lệ.');
    return (await this.db.query('SELECT u."userId",u."email",u."status",r."roleName" FROM "UserAccount" u JOIN "Role" r USING ("roleId") ORDER BY u."userId" LIMIT 50 OFFSET $1', [(page - 1) * 50])).rows;
  }
  async createAccount(actor: StaffUser, input: { email: string; password: string; roleName: string }) {
    requireRole(actor, 'ADMIN');
    if (!input || typeof input.email !== 'string' || !isEmail(input.email) || input.email.length > 254 || !ROLES.includes(input.roleName)) throw new InvalidInputException('Tài khoản hoặc vai trò không hợp lệ.');
    const hash = await this.passwords.hash(input.password);
    return this.db.transaction(async client => {
      await this.authorize(client, actor);
      const role = (await client.query('SELECT "roleId" FROM "Role" WHERE "roleName"=$1', [input.roleName])).rows[0];
      const row = (await client.query('INSERT INTO "UserAccount" ("roleId","email","passwordHash") VALUES ($1,$2,$3) RETURNING "userId","email","status"', [role.roleId, input.email.trim(), hash])).rows[0];
      await client.query('INSERT INTO "AuditLog" ("userId","action","target","details") VALUES ($1,\'ACCOUNT_CREATED\',$2,$3)', [actor.userId, String(row.userId), JSON.stringify({ roleName: input.roleName })]);
      return { ...row, roleName: input.roleName };
    });
  }
  async updateAccount(actor: StaffUser, userId: number, patch: AccountPatch) {
    requireRole(actor, 'ADMIN');
    if (!patch || Array.isArray(patch) || !Object.keys(patch).length || Object.keys(patch).some(k => !['email', 'roleName', 'status'].includes(k))) throw new InvalidInputException('Thuộc tính cập nhật không hợp lệ.');
    if (patch.email !== undefined && (typeof patch.email !== 'string' || !isEmail(patch.email) || patch.email.length > 254)) throw new InvalidInputException('Email không hợp lệ.');
    if (patch.roleName !== undefined && !ROLES.includes(patch.roleName)) throw new InvalidInputException('Vai trò không hợp lệ.');
    if (patch.status !== undefined && !STATUSES.includes(patch.status)) throw new InvalidInputException('Trạng thái không hợp lệ.');
    return this.db.transaction(async client => {
      await this.authorize(client, actor);
      const previous = (await client.query('SELECT u.*,r."roleName" FROM "UserAccount" u JOIN "Role" r USING ("roleId") WHERE u."userId"=$1 FOR UPDATE OF u', [userId])).rows[0];
      if (!previous) throw new ResourceNotFoundException('Không tìm thấy tài khoản.');
      const roleName = patch.roleName ?? previous.roleName, status = patch.status ?? previous.status;
      if (previous.roleName === 'ADMIN' && previous.status === 'ACTIVE' && (roleName !== 'ADMIN' || status !== 'ACTIVE')) {
        const count = (await client.query('SELECT COUNT(*)::int AS n FROM "UserAccount" u JOIN "Role" r USING ("roleId") WHERE r."roleName"=\'ADMIN\' AND u."status"=\'ACTIVE\'')).rows[0].n;
        if (count <= 1) throw new InvalidInputException('Phải giữ ít nhất một Administrator hoạt động.');
      }
      const role = (await client.query('SELECT "roleId" FROM "Role" WHERE "roleName"=$1', [roleName])).rows[0];
      const email = patch.email?.trim() ?? previous.email;
      await client.query('UPDATE "UserAccount" SET "email"=$2,"roleId"=$3,"status"=$4,"lockedUntil"=NULL,"loginFailures"=0 WHERE "userId"=$1', [userId, email, role.roleId, status]);
      await client.query('DELETE FROM "StaffSession" WHERE "userId"=$1', [userId]);
      await client.query('INSERT INTO "AuditLog" ("userId","action","target","details") VALUES ($1,\'ACCOUNT_UPDATED\',$2,$3)', [actor.userId, String(userId), JSON.stringify({ before: { email: previous.email, roleName: previous.roleName, status: previous.status }, after: { email, roleName, status } })]);
      if (email !== previous.email) {
        await client.query('UPDATE "PasswordReset" SET "usedAt"=NOW() WHERE "userId"=$1 AND "usedAt" IS NULL', [userId]);
        await enqueueOutboxEvent(client, 'email-changed:' + randomUUID(), 'ACCOUNT_EMAIL_CHANGED', userId, { emails: [...new Set([previous.email, email])], oldEmail: previous.email, newEmail: email });
      }
      return { userId, email, roleName, status };
    });
  }
  async triggerPasswordReset(actor: StaffUser, userId: number) {
    requireRole(actor, 'ADMIN');
    const token = randomBytes(32).toString('hex'), hash = createHash('sha256').update(token).digest('hex');
    await this.db.transaction(async client => {
      await this.authorize(client, actor);
      const account = (await client.query('SELECT "email","status" FROM "UserAccount" WHERE "userId"=$1 FOR UPDATE', [userId])).rows[0];
      if (!account || account.status !== 'ACTIVE') throw new InvalidInputException('Tài khoản không thể đặt lại mật khẩu.');
      await client.query('UPDATE "PasswordReset" SET "usedAt"=NOW() WHERE "userId"=$1 AND "usedAt" IS NULL', [userId]);
      await client.query('INSERT INTO "PasswordReset" ("tokenHash","userId") VALUES ($1,$2)', [hash, userId]);
      await client.query('INSERT INTO "AuditLog" ("userId","action","target") VALUES ($1,\'PASSWORD_RESET_REQUESTED\',$2)', [actor.userId, String(userId)]);
      const url = new URL('/staff/reset-password', this.appOrigin); url.searchParams.set('token', token);
      await enqueueOutboxEvent(client, 'password-reset:' + hash, 'PASSWORD_RESET', userId, { email: account.email, resetUrl: url.toString() });
    });
    return { queued: true }; // Token and password hashes are never returned to the Administrator.
  }
}
