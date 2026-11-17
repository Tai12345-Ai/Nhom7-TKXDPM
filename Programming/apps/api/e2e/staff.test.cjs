// INTEGRATION: independent actors in a disposable PostgreSQL schema. Notification delivery is stubbed.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');
const { migrate } = require('../../../scripts/database.cjs');
const schema = 'aims_staff_' + randomUUID().replaceAll('-', '');
let admin, pool, db, passwords;
before(async () => {
  admin = new Pool({ connectionString: process.env.DATABASE_URL }); await admin.query(`CREATE SCHEMA "${schema}"`);
  pool = new Pool({ connectionString: process.env.DATABASE_URL, options: '-c search_path=' + schema }); await migrate(pool);
  db = { pool, transaction: async work => { const c = await pool.connect(); try { await c.query('BEGIN'); const result = await work(c); await c.query('COMMIT'); return result; } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); } } };
  passwords = new (require('../dist/staff/passwords').Passwords)();
});
after(async () => { if (pool) await pool.end(); if (admin) { assert.match(schema, /^aims_staff_[a-f0-9]{32}$/); await admin.query(`DROP SCHEMA "${schema}" CASCADE`); await admin.end(); } });
async function actor(roleName = 'ADMIN') {
  const email = randomUUID() + '@example.com', password = 'synthetic-password-123';
  const role = (await pool.query('SELECT "roleId" FROM "Role" WHERE "roleName"=$1', [roleName])).rows[0];
  const user = (await pool.query('INSERT INTO "UserAccount" ("email","passwordHash","roleId") VALUES ($1,$2,$3) RETURNING "userId"', [email, await passwords.hash(password), role.roleId])).rows[0];
  return { ...user, email, roleName, password };
}
test('STAFF-01 admin-created accounts and listings expose no password hashes', async () => {
  const { Administrator } = require('../dist/admin/accounts'); const sut = new Administrator(db, passwords); const owner = await actor();
  const user = await sut.create(owner, { email: randomUUID() + '@example.com', password: 'synthetic-password-456', roleName: 'PRODUCT_MANAGER' });
  assert.equal(user.passwordHash, undefined); assert.ok((await sut.list(owner)).every(r => !Object.hasOwn(r, 'passwordHash')));
});
test('STAFF-02 email change is audited and queues notifications to old and new email', async () => {
  const { Administrator } = require('../dist/admin/accounts'); const owner = await actor(), user = await actor('PRODUCT_MANAGER'), email = randomUUID() + '@example.com';
  await new Administrator(db, passwords).update(owner, user.userId, { email });
  const event = (await pool.query('SELECT * FROM "OutboxEvent" WHERE "aggregateId"=$1 AND "eventType"=\'ACCOUNT_EMAIL_CHANGED\'', [user.userId])).rows[0];
  assert.deepEqual(event.payload.emails.sort(), [user.email, email].sort());
  assert.equal((await pool.query('SELECT 1 FROM "AuditLog" WHERE "userId"=$1 AND "target"=$2', [owner.userId, String(user.userId)])).rowCount, 1);
});
test('STAFF-03 password reset token is one-time, not returned to admin, and revokes previous sessions', async () => {
  const { Administrator } = require('../dist/admin/accounts'), { StaffAuth } = require('../dist/staff/auth');
  const owner = await actor(), user = await actor('PRODUCT_MANAGER'), auth = new StaffAuth(db, passwords);
  const login = await auth.login(user.email, user.password);
  assert.deepEqual(await new Administrator(db, passwords).triggerReset(owner, user.userId), { queued: true });
  const event = (await pool.query('SELECT * FROM "OutboxEvent" WHERE "aggregateId"=$1 AND "eventType"=\'PASSWORD_RESET\'', [user.userId])).rows[0];
  const token = new URL(event.payload.resetUrl).searchParams.get('token');
  await auth.resetPassword(token, 'synthetic-new-password-456');
  await assert.rejects(() => auth.resetPassword(token, 'another-new-password-789'));
  await assert.rejects(() => auth.find({ cookies: { aims_staff: login.token } }));
  assert.equal((await auth.login(user.email, 'synthetic-new-password-456')).user.userId, user.userId);
});
test('STAFF-04 role/status updates take effect on existing sessions immediately', async () => {
  const { Administrator } = require('../dist/admin/accounts'), { StaffAuth } = require('../dist/staff/auth');
  const owner = await actor(), user = await actor('PRODUCT_MANAGER'), auth = new StaffAuth(db, passwords), session = await auth.login(user.email, user.password);
  await new Administrator(db, passwords).update(owner, user.userId, { status: 'BLOCKED' });
  await assert.rejects(() => auth.find({ cookies: { aims_staff: session.token } }));
  await assert.rejects(() => auth.login(user.email, user.password));
});
test('STAFF-05 failed login counter is committed and locks repeated failures', async () => {
  const { StaffAuth } = require('../dist/staff/auth'); const user = await actor('PRODUCT_MANAGER'), auth = new StaffAuth(db, passwords);
  for (let i = 0; i < 5; i++) await assert.rejects(() => auth.login(user.email, 'wrong-password'));
  const row = (await pool.query('SELECT "loginFailures","lockedUntil" FROM "UserAccount" WHERE "userId"=$1', [user.userId])).rows[0];
  assert.equal(row.loginFailures, 5); assert.ok(row.lockedUntil); await assert.rejects(() => auth.login(user.email, user.password));
});
