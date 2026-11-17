const { test } = require('node:test');
const assert = require('node:assert/strict');
// UC14: BVA page=0 is invalid; database must not be queried.
test('REVIEW-01 OrderReview.pending rejects page zero', async () => {
  const { OrderReview } = require('../dist/product-manager/order-review');
  await assert.rejects(() => new OrderReview({}).pending({ userId: 1, roleName: 'PRODUCT_MANAGER' }, 0));
});
// UC17: rejected orders require a reason, consistent with recovered class design.
test('REVIEW-02 OrderReview.decide requires a rejection reason', async () => {
  const { OrderReview } = require('../dist/product-manager/order-review');
  await assert.rejects(() => new OrderReview({}).decide({ userId: 1, roleName: 'PRODUCT_MANAGER' }, 1, 'REJECTED', ' '));
});
// UC19/20: account-management service must independently enforce the Administrator boundary.
test('ADMIN-01 Administrator.list denies Product Manager', async () => {
  const { Administrator } = require('../dist/admin/accounts');
  await assert.rejects(() => new Administrator({}, {}).list({ userId: 1, roleName: 'PRODUCT_MANAGER' }));
});
// UC19: account DTO and query must never expose a password hash.
test('ADMIN-02 Administrator.list selects public account fields only', async () => {
  const { Administrator } = require('../dist/admin/accounts'); let sqlText;
  const db = { pool: { query: async sql => { sqlText = sql; return { rows: [] }; } } };
  await new Administrator(db, {}).list({ userId: 1, roleName: 'ADMIN' });
  assert.ok(!sqlText.includes('passwordHash')); assert.ok(!sqlText.includes('u.*'));
});
