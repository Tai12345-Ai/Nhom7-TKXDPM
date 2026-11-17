const { test } = require('node:test');
const assert = require('node:assert/strict');
const { BadRequestException } = require('@nestjs/common');
/*
 * Testing strategy (black-box: EP + BVA) - Cart.set / Cart.lines
 * Partition quantity: valid 1..99 | below range (0, -1) | non-integer (1.5) | not-a-number (NaN) | above 99.
 * Partition stock view: available quantity >= requested | reservation leaves less than requested.
 * Each test comment below names the partition it covers; invalid input must fail with BadRequestException
 * before any repository access.
 */
const { Cart } = require('../dist/cart');
// UC05/07: BVA quantity=0 and -1; direct unit calls enforce the same invariant as HTTP DTOs.
for (const quantity of [0, -1, 1.5, NaN]) {
  // Each method covers one invalid quantity partition; no repository call is permitted.
  test(`CART-${String(quantity)} Cart.set rejects invalid quantity before database access`, async () => {
    let calls = 0;
    const sut = new Cart({ transaction: async () => { calls++; } });
    await assert.rejects(() => sut.set('session', 1, quantity, true), e => e instanceof BadRequestException); assert.equal(calls, 0);
  });
}
// UC06: stock already reserved by another payment cannot be offered as available.
test('CART-HELD Cart.lines reports reservation-adjusted available stock', async () => {
  const sut = new Cart({});
  const rows = await sut.lines({ query: async () => ({ rows: [{ productId: 1, currentPrice: '100000', originalValue: '100000', status: 'AVAILABLE', stockQuantity: 5, availableStockQuantity: 1, quantity: 2 }] }) }, 'session');
  assert.equal(rows[0].available, false);
});
