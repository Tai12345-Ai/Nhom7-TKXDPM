const { test } = require('node:test');
const assert = require('node:assert/strict');
const { calculateTotals, money } = require('../dist/money');
const line = (price, weight = 1, quantity = 1) => ({ unitPriceExVAT: price, weight, quantity });
test('review example: 205,000 + VAT, Hanoi shipping support = 225,500 VND', () => {
  assert.deepEqual(calculateTotals([line(120000, .7), line(85000, .7)], 'Hà Nội'), { subtotalExVAT:205000, vatAmount:20500, subtotalIncVAT:225500, weight:1.4, baseDeliveryFee:22500, shippingPromotion:22500, deliveryFee:0, totalAmount:225500 });
});
test('metropolitan and provincial weight boundaries charge each started half kilogram', () => {
  assert.equal(calculateTotals([line(100000,3)], 'TP. Hồ Chí Minh').baseDeliveryFee,22500);
  assert.equal(calculateTotals([line(100000,3.01)], 'Hà Nội').baseDeliveryFee,26000);
  assert.equal(calculateTotals([line(100000,3.5)], 'Hà Nội').baseDeliveryFee,26000);
  assert.equal(calculateTotals([line(100000,1.5)], 'Đà Nẵng').baseDeliveryFee,40000);
  assert.equal(calculateTotals([line(100000,1.51)], 'Đà Nẵng').baseDeliveryFee,43500);
});
test('free shipping support requires strictly over 200,000 and caps at 25,000', () => {
  assert.equal(calculateTotals([line(200000)], 'Hà Nội').shippingPromotion,0);
  assert.equal(calculateTotals([line(200001)], 'Đà Nẵng').shippingPromotion,25000);
  assert.equal(calculateTotals([line(105)], 'Hà Nội').vatAmount,11);
});
test('reject invalid and unsafe financial inputs', () => {
  for (const lines of [[],[line(-1)],[line(1,0)],[line(1,NaN)],[line(1,1,0)],[line(1.5)],[line(Number.MAX_SAFE_INTEGER,1,99)]]) assert.throws(() => calculateTotals(lines,'Hà Nội'));
  assert.throws(() => money('9007199254740992'));
  assert.equal(money('225500'),225500);
});
