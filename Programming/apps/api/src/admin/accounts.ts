import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { isEmail } from 'class-validator';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { PoolClient } from 'pg';
import { Database } from '../database';
import { Passwords } from '../staff/passwords';
import { requireRole, StaffUser } from '../staff/auth';
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Common. Dùng UserAccount, Role, StaffSession, PasswordReset, AuditLog và OutboxEvent với
 *   StaffAuth, ProductManager, OrderReview và OutboxDispatcher. Đọc APP_ORIGIN để dựng liên kết
 *   reset.
 * - Stamp. Actor StaffUser còn email nhưng authorize/list/create/update/triggerReset chỉ cần
 *   roleName hoặc thêm userId. requireRole chỉ đọc roleName.
 * - Data. Passwords.hash nhận mật khẩu. Các thao tác nhận userId, page, create input hoặc patch
 *   tương ứng.
 * - External. Database.pool/transaction và PoolClient dùng SQL với khóa recheck quyền. Dùng
 *   class-validator và node:crypto.
 *
 * Cohesion - Communicational. Quản lý cùng tài khoản nhân viên, gồm thay email/vai trò/trạng thái
 * và yêu cầu đặt lại mật khẩu.
 */
@Injectable()
export class Administrator {
  constructor(private readonly db: Database, private readonly passwords: Passwords) {}
  private async authorize(client: PoolClient, actor: StaffUser) {
    requireRole(actor, 'ADMIN');
    await client.query('SELECT pg_advisory_xact_lock(18887,2)');
    const row = (await client.query('SELECT u."userId",r."roleName" FROM "UserAccount" u JOIN "Role" r USING ("roleId") WHERE u."userId"=$1 AND u."status"=\'ACTIVE\' FOR UPDATE OF u', [actor.userId])).rows[0];
    requireRole(row, 'ADMIN');
  }
  async list(actor: StaffUser, page = 1) {
    requireRole(actor, 'ADMIN');
    if (!Number.isInteger(page) || page < 1) throw new BadRequestException('Trang không hợp lệ.');
    return (await this.db.pool.query('SELECT u."userId",u."email",u."status",r."roleName" FROM "UserAccount" u JOIN "Role" r USING ("roleId") ORDER BY u."userId" LIMIT 50 OFFSET $1', [(page - 1) * 50])).rows;
  }
  async create(actor: StaffUser, input: { email: string; password: string; roleName: string }) {
    requireRole(actor, 'ADMIN');
    if (!input || typeof input.email !== 'string' || !isEmail(input.email) || input.email.length > 254 || !['ADMIN', 'PRODUCT_MANAGER'].includes(input.roleName)) throw new BadRequestException('Tài khoản hoặc vai trò không hợp lệ.');
    const hash = await this.passwords.hash(input.password);
    return this.db.transaction(async client => {
      await this.authorize(client, actor);
      const role = (await client.query('SELECT "roleId" FROM "Role" WHERE "roleName"=$1', [input.roleName])).rows[0];
      const row = (await client.query('INSERT INTO "UserAccount" ("roleId","email","passwordHash") VALUES ($1,$2,$3) RETURNING "userId","email","status"', [role.roleId, input.email.trim(), hash])).rows[0];
      await client.query('INSERT INTO "AuditLog" ("userId","action","target","details") VALUES ($1,\'ACCOUNT_CREATED\',$2,$3)', [actor.userId, String(row.userId), JSON.stringify({ roleName: input.roleName })]);
      return { ...row, roleName: input.roleName };
    });
  }
  async update(actor: StaffUser, userId: number, patch: { email?: string; roleName?: string; status?: string }) {
    requireRole(actor, 'ADMIN');
    if (!patch || Array.isArray(patch) || !Object.keys(patch).length || Object.keys(patch).some(k => !['email', 'roleName', 'status'].includes(k))) throw new BadRequestException('Thuộc tính cập nhật không hợp lệ.');
    if (patch.email !== undefined && (typeof patch.email !== 'string' || !isEmail(patch.email) || patch.email.length > 254)) throw new BadRequestException('Email không hợp lệ.');
    if (patch.roleName !== undefined && !['ADMIN', 'PRODUCT_MANAGER'].includes(patch.roleName)) throw new BadRequestException('Vai trò không hợp lệ.');
    if (patch.status !== undefined && !['ACTIVE', 'BLOCKED', 'DEACTIVATED'].includes(patch.status)) throw new BadRequestException('Trạng thái không hợp lệ.');
    return this.db.transaction(async client => {
      await this.authorize(client, actor);
      const previous = (await client.query('SELECT u.*,r."roleName" FROM "UserAccount" u JOIN "Role" r USING ("roleId") WHERE u."userId"=$1 FOR UPDATE OF u', [userId])).rows[0];
      if (!previous) throw new NotFoundException('Không tìm thấy tài khoản.');
      const roleName = patch.roleName ?? previous.roleName, status = patch.status ?? previous.status;
      if (previous.roleName === 'ADMIN' && previous.status === 'ACTIVE' && (roleName !== 'ADMIN' || status !== 'ACTIVE')) {
        const count = (await client.query('SELECT COUNT(*)::int AS n FROM "UserAccount" u JOIN "Role" r USING ("roleId") WHERE r."roleName"=\'ADMIN\' AND u."status"=\'ACTIVE\'')).rows[0].n;
        if (count <= 1) throw new BadRequestException('Phải giữ ít nhất một Administrator hoạt động.');
      }
      const role = (await client.query('SELECT "roleId" FROM "Role" WHERE "roleName"=$1', [roleName])).rows[0];
      const email = patch.email?.trim() ?? previous.email;
      await client.query('UPDATE "UserAccount" SET "email"=$2,"roleId"=$3,"status"=$4,"lockedUntil"=NULL,"loginFailures"=0 WHERE "userId"=$1', [userId, email, role.roleId, status]);
      await client.query('DELETE FROM "StaffSession" WHERE "userId"=$1', [userId]);
      await client.query('INSERT INTO "AuditLog" ("userId","action","target","details") VALUES ($1,\'ACCOUNT_UPDATED\',$2,$3)', [actor.userId, String(userId), JSON.stringify({ before: { email: previous.email, roleName: previous.roleName, status: previous.status }, after: { email, roleName, status } })]);
      if (email !== previous.email) {
        await client.query('UPDATE "PasswordReset" SET "usedAt"=NOW() WHERE "userId"=$1 AND "usedAt" IS NULL', [userId]);
        await client.query('INSERT INTO "OutboxEvent" ("dedupKey","eventType","aggregateId","payload") VALUES ($1,\'ACCOUNT_EMAIL_CHANGED\',$2,$3)', ['email-changed:' + randomUUID(), userId, { emails: [...new Set([previous.email, email])], oldEmail: previous.email, newEmail: email }]);
      }
      return { userId, email, roleName, status };
    });
  }
  async triggerReset(actor: StaffUser, userId: number) {
    requireRole(actor, 'ADMIN');
    const token = randomBytes(32).toString('hex'), hash = createHash('sha256').update(token).digest('hex');
    await this.db.transaction(async client => {
      await this.authorize(client, actor);
      const account = (await client.query('SELECT "email","status" FROM "UserAccount" WHERE "userId"=$1 FOR UPDATE', [userId])).rows[0];
      if (!account || account.status !== 'ACTIVE') throw new BadRequestException('Tài khoản không thể đặt lại mật khẩu.');
      await client.query('UPDATE "PasswordReset" SET "usedAt"=NOW() WHERE "userId"=$1 AND "usedAt" IS NULL', [userId]);
      await client.query('INSERT INTO "PasswordReset" ("tokenHash","userId") VALUES ($1,$2)', [hash, userId]);
      await client.query('INSERT INTO "AuditLog" ("userId","action","target") VALUES ($1,\'PASSWORD_RESET_REQUESTED\',$2)', [actor.userId, String(userId)]);
      const url = new URL('/staff/reset-password', process.env.APP_ORIGIN ?? 'http://localhost:4200'); url.searchParams.set('token', token);
      await client.query('INSERT INTO "OutboxEvent" ("dedupKey","eventType","aggregateId","payload") VALUES ($1,\'PASSWORD_RESET\',$2,$3)', ['password-reset:' + hash, userId, { email: account.email, resetUrl: url.toString() }]);
    });
    return { queued: true }; // Token and password hashes are never returned to the Administrator.
  }
}
