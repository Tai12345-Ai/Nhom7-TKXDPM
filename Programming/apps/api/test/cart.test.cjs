const { test } = require('node:test');
const assert = require('node:assert/strict');
const { InvalidInputException } = require('../dist/exceptions/aims.exceptions');
/*
 * Testing strategy (black-box: EP + BVA) - CartController.addItem / CartController.readLines
 * Partition quantity: valid 1..99 | below range (0, -1) | non-integer (1.5) | not-a-number (NaN) | above 99.
 * Partition stock view: available quantity >= requested | reservation leaves less than requested.
 * Each test comment below names the partition it covers; invalid input must fail with InvalidInputException
 * before any repository access.
 */
const { CartController } = require('../dist/customer/cart.controller');
// UC05/07: BVA quantity=0, -1 and 100 (just above the maximum 99); direct unit calls enforce the same invariant as HTTP DTOs.
for (const quantity of [0, -1, 1.5, NaN, 100]) {
  // Each method covers one invalid quantity partition; no repository call is permitted.
  test(`CART-${String(quantity)} CartController.addItem rejects invalid quantity before database access`, async () => {
    let calls = 0;
    const sut = new CartController({ transaction: async () => { calls++; } });
    await assert.rejects(() => sut.addItem('session', 1, quantity), e => e instanceof InvalidInputException); assert.equal(calls, 0);
  });
}
// UC06: stock already reserved by another payment cannot be offered as available.
test('CART-HELD CartController.readLines reports reservation-adjusted available stock', async () => {
  const sut = new CartController({});
  const rows = await sut.readLines({ query: async () => ({ rows: [{ productId: 1, currentPrice: '100000', originalValue: '100000', status: 'AVAILABLE', stockQuantity: 5, availableStockQuantity: 1, quantity: 2 }] }) }, 'session');
  assert.equal(rows[0].available, false);
});
