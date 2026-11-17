const { test } = require('node:test');
const assert = require('node:assert/strict');
const { BadRequestException, ForbiddenException, UnauthorizedException } = require('@nestjs/common');
/*
 * Testing strategy (black-box: EP + Decision Table) - Passwords, StaffAuth.login, requireRole
 * password: valid (>=12 chars) | empty.  stored hash: valid | malformed (fails closed).
 * account status: ACTIVE | BLOCKED (login refused, nothing written).  role: ADMIN | PRODUCT_MANAGER (escalation refused).
 */
// UC22/OTH-02: password hashing, salt isolation; no password/API/database service is contacted.
test('AUTH-01 Passwords.hash creates distinct salted hashes and verifies the correct password', async () => {
  const { Passwords } = require('../dist/staff/passwords'); const sut = new Passwords();
  const a = await sut.hash('valid-test-password-123'), b = await sut.hash('valid-test-password-123');
  assert.notEqual(a, b); assert.ok(!a.includes('valid-test-password-123'));
  assert.equal(await sut.verify('valid-test-password-123', a), true);
  assert.equal(await sut.verify('incorrect-password', a), false);
});
// UC22: malformed legacy stored hash fails closed rather than authenticating/crashing.
test('AUTH-02 Passwords.verify rejects malformed stored hash', async () => {
  const { Passwords } = require('../dist/staff/passwords'); assert.equal(await new Passwords().verify('password', 'legacy-invalid-hash'), false);
});
// UC23: EP missing/blank new password; policy length is an explicit implementation assumption.
test('AUTH-03 Passwords.hash rejects an empty password', async () => {
  const { Passwords } = require('../dist/staff/passwords'); await assert.rejects(() => new Passwords().hash(''), e => e instanceof BadRequestException);
});
// UC22: blocked account cannot authenticate even with correct credentials; fresh mock per method.
test('AUTH-04 StaffAuth.login rejects blocked staff without issuing a session', async () => {
  const { StaffAuth } = require('../dist/staff/auth'); let writes = 0;
  const db = { transaction: work => work({ query: async sql => { if (!sql.startsWith('SELECT')) writes++; return { rows: [{ userId: 1, status: 'BLOCKED', passwordHash: 'hash', roleName: 'ADMIN', loginFailures: 0 }] }; } }) };
  await assert.rejects(() => new StaffAuth(db, { verify: async () => true }).login('test@example.com', 'password'), e => e instanceof UnauthorizedException);
  assert.equal(writes, 0);
});
// UC19/20: only the Administrator role may use account-management operations.
test('AUTH-05 StaffGuard.requireRole rejects role escalation', () => {
  const { requireRole } = require('../dist/staff/auth');
  assert.throws(() => requireRole({ roleName: 'PRODUCT_MANAGER' }, 'ADMIN'), e => e instanceof ForbiddenException);
});
