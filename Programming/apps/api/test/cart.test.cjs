const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Cart } = require('../dist/cart');
// UC05/07: BVA quantity=0 and -1; direct unit calls enforce the same invariant as HTTP DTOs.
for (const quantity of [0, -1, 1.5, NaN]) {
  // Each method covers one invalid quantity partition; no repository call is permitted.
  test(`CART-${String(quantity)} Cart.set rejects invalid quantity before database access`, async () => {
    let calls = 0;
    const sut = new Cart({ transaction: async () => { calls++; } });
    await assert.rejects(() => sut.set('session', 1, quantity, true)); assert.equal(calls, 0);
  });
}
// UC06: stock already reserved by another payment cannot be offered as available.
test('CART-HELD Cart.lines reports reservation-adjusted available stock', async () => {
  const sut = new Cart({});
  const rows = await sut.lines({ query: async () => ({ rows: [{ productId: 1, currentPrice: '100000', originalValue: '100000', status: 'AVAILABLE', stockQuantity: 5, availableStockQuantity: 1, quantity: 2 }] }) }, 'session');
  assert.equal(rows[0].available, false);
});
