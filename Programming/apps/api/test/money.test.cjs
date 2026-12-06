const { test } = require('node:test');
const assert = require('node:assert/strict');
/*
 * Testing strategy (black-box: EP + BVA + Use Case) - calculateInvoiceTotals (delivery fee activity) / money
 * lines: empty | negative, fractional or unsafe price | zero/NaN weight | zero quantity | overflowing aggregates | valid.
 * province: metropolitan (Ha Noi, Ho Chi Minh) | other.  weight BVA: 3 / 3.01 / 3.5 kg (metro), 1.5 / 1.51 kg (other).
 * subtotal BVA: 200000 (no support) | 200001 (support capped at 25000).  stored money: digits | malformed text.
 * Rounding/ceil rules are inherited assumptions, so those tests are characterization.
 */
const { calculateInvoiceTotals: calculateTotals } = require('../dist/customer/delivery-fee');
const { money } = require('../dist/entities/money');
const line = (price, weight = 1, quantity = 1) => ({ unitPriceExVAT: price, weight, quantity });
// Characterization; UC08 valid invoice example, VAT on items only and metropolitan promotion.
test('MONEY-01 review example: 205,000 + VAT, Hanoi shipping support = 225,500 VND', () => {
  assert.deepEqual(calculateTotals([line(120000, .7), line(85000, .7)], 'Hà Nội'), { subtotalExVAT:205000, vatAmount:20500, subtotalIncVAT:225500, weight:1.4, baseDeliveryFee:22500, shippingPromotion:22500, deliveryFee:0, totalAmount:225500 });
});
// Characterization of inherited ceil policy; rounding a partial half-kg is not prescribed by the SRS.
test('MONEY-02 metropolitan and provincial weight boundaries charge each started half kilogram', () => {
  assert.equal(calculateTotals([line(100000,3)], 'TP. Hồ Chí Minh').baseDeliveryFee,22500);
  assert.equal(calculateTotals([line(100000,3.01)], 'Hà Nội').baseDeliveryFee,26000);
  assert.equal(calculateTotals([line(100000,3.5)], 'Hà Nội').baseDeliveryFee,26000);
  assert.equal(calculateTotals([line(100000,1.5)], 'Đà Nẵng').baseDeliveryFee,40000);
  assert.equal(calculateTotals([line(100000,1.51)], 'Đà Nẵng').baseDeliveryFee,43500);
});
// BVA at 200,000 and 200,001; inherited HALF_UP VAT-to-dong rounding assumption.
test('MONEY-03 free shipping support requires strictly over 200,000 and caps at 25,000', () => {
  assert.equal(calculateTotals([line(200000)], 'Hà Nội').shippingPromotion,0);
  assert.equal(calculateTotals([line(200001)], 'Đà Nẵng').shippingPromotion,25000);
  assert.equal(calculateTotals([line(105)], 'Hà Nội').vatAmount,11);
});
// EP empty, negative/fractional/NaN/unsafe amounts and nonpositive quantity/weight.
test('MONEY-04 reject invalid and unsafe financial inputs', () => {
  for (const lines of [[],[line(-1)],[line(1,0)],[line(1,NaN)],[line(1,1,0)],[line(1.5)],[line(Number.MAX_SAFE_INTEGER,1,99)]]) assert.throws(() => calculateTotals(lines,'Hà Nội'));
  assert.throws(() => money('9007199254740992'));
  assert.equal(money('225500'),225500);
});
// Numerical EP: finite individual weights can overflow when aggregated; never return Infinity/JSON null totals.
test('MONEY-OVERFLOW calculateInvoiceTotals rejects unsafe aggregated weight and fees', () => {
  assert.throws(() => calculateTotals([line(0, Number.MAX_VALUE, 2)], 'Hà Nội'));
  assert.throws(() => calculateTotals([line(0, 1, Number.MAX_SAFE_INTEGER + 1)], 'Hà Nội'));
});
// EP stored money must be decimal numeric data, not JS-coercible empty/hex/exponential strings.
test('MONEY-STORED money rejects malformed stored amounts', () => {
  for (const value of ['', ' ', '0x10', '1e3']) assert.throws(() => money(value));
});
