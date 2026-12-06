const { test } = require('node:test');
const assert = require('node:assert/strict');
const { InvalidInputException, AuthorizationException, AuthenticationException } = require('../dist/exceptions/aims.exceptions');
/*
 * Testing strategy (black-box: EP + Decision Table) - Passwords, AuthenticationController.authenticate, requireRole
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
  const { Passwords } = require('../dist/staff/passwords'); await assert.rejects(() => new Passwords().hash(''), e => e instanceof InvalidInputException);
});
// UC22: blocked account cannot authenticate even with correct credentials; fresh mock per method.
test('AUTH-04 AuthenticationController.authenticate rejects blocked staff without issuing a session', async () => {
  const { AuthenticationController } = require('../dist/staff/authentication.controller'); let writes = 0;
  const db = { transaction: work => work({ query: async sql => { if (!sql.startsWith('SELECT')) writes++; return { rows: [{ userId: 1, status: 'BLOCKED', passwordHash: 'hash', roleName: 'ADMIN', loginFailures: 0 }] }; } }) };
  await assert.rejects(() => new AuthenticationController(db, { verify: async () => true }).authenticate('test@example.com', 'password'), e => e instanceof AuthenticationException);
  assert.equal(writes, 0);
});
// UC19/20: only the Administrator role may use account-management operations.
test('AUTH-05 StaffGuard.requireRole rejects role escalation', () => {
  const { requireRole } = require('../dist/staff/staff-authorization');
  assert.throws(() => requireRole({ roleName: 'PRODUCT_MANAGER' }, 'ADMIN'), e => e instanceof AuthorizationException);
});
