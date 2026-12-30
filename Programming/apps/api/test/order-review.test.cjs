const { test } = require('node:test');
const assert = require('node:assert/strict');
const { InvalidInputException, AuthorizationException } = require('../dist/exceptions/aims.exceptions');
/*
 * Testing strategy (black-box: EP + BVA + Decision Table) - PendingOrderController, OrderReviewService, UserAccountController
 * page: >=1 | 0 (BVA).   decision: APPROVED | REJECTED with reason | REJECTED with blank reason.
 * actor role: ADMIN | PRODUCT_MANAGER (denied on account management).  Account query must not expose passwordHash.
 */
// UC14: BVA page=0 is invalid; database must not be queried.
test('REVIEW-01 PendingOrderController.listPendingOrders rejects page zero', async () => {
  const { PendingOrderController } = require('../dist/manager/pending-order.controller');
  await assert.rejects(() => new PendingOrderController({}, {}, {}).listPendingOrders({ userId: 1, roleName: 'PRODUCT_MANAGER' }, 0), e => e instanceof InvalidInputException);
});
// UC17: rejected orders require a reason, consistent with recovered class design.
test('REVIEW-02 OrderReviewService.reject requires a rejection reason', async () => {
  const { OrderReviewService } = require('../dist/manager/order-review.service');
  await assert.rejects(() => new OrderReviewService({}, {}, {}).reject({ userId: 1, roleName: 'PRODUCT_MANAGER' }, 1, ' '), e => e instanceof InvalidInputException);
});
// UC19/20: account-management service must independently enforce the Administrator boundary.
test('ADMIN-01 UserAccountController.listAccounts denies Product Manager', async () => {
  const { UserAccountController } = require('../dist/admin/user-account.controller');
  await assert.rejects(() => new UserAccountController({}, {}, {}).listAccounts({ userId: 1, roleName: 'PRODUCT_MANAGER' }), e => e instanceof AuthorizationException);
});
// UC19: account DTO and query must never expose a password hash.
test('ADMIN-02 UserAccountController.listAccounts selects public account fields only', async () => {
  const { UserAccountController } = require('../dist/admin/user-account.controller'); let sqlText;
  const db = { query: async sql => { sqlText = sql; return { rows: [] }; } };
  await new UserAccountController(db, {}, {}).listAccounts({ userId: 1, roleName: 'ADMIN' });
  assert.ok(!sqlText.includes('passwordHash')); assert.ok(!sqlText.includes('u.*'));
});
