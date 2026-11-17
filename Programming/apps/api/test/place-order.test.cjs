const { test } = require('node:test');
const assert = require('node:assert/strict');
const { BadRequestException } = require('@nestjs/common');
/*
 * Testing strategy (black-box: EP + Decision Table + Use Case) - Checkout.quote / Checkout.pay / OrderFinalizer.finalizePayment
 * cart: empty | has unavailable line | valid.   province: metropolitan | other (fee changes 22500 -> 40000).
 * email: valid | blank (rejected before the cart is read).   gateway: default VIETQR | PAYPAL; payment failure keeps the cart.
 * finalization of a verified payment: order created, stock decremented, reservation consumed, email queued.
 */
const { Checkout } = require('../dist/checkout');
const delivery = () => ({ receiverName: 'Nguyễn An', phoneNumber: '0901234567', province: 'Hà Nội', address: '1 Đại Cồ Việt', email: 'an@example.com' });
const line = () => ({ productId: 1, title: 'Test Book', currentPrice: 100000, quantity: 1, weight: 1, available: true });
// UC08 A01: empty cart is rejected; characterization, DB/cart are isolated doubles.
test('ORD-01 Checkout.quote rejects an empty cart', async () => {
  const sut = new Checkout({ pool: {} }, { lines: async () => [] });
  await assert.rejects(() => sut.quote('session', delivery()), /trống/);
});
// UC08 A01: stock conflict; no payment dependency is called.
test('ORD-02 Checkout.quote rejects insufficient stock', async () => {
  const sut = new Checkout({ pool: {} }, { lines: async () => [{ ...line(), available: false }] });
  await assert.rejects(() => sut.quote('session', delivery()), /Tồn kho/);
});
// OTH-10/11/14: changing only location must recalculate delivery fee from 22,500 to 40,000.
test('ORD-03 Checkout.quote recalculates delivery fee for another province', async () => {
  const sut = new Checkout({ pool: {} }, { lines: async () => [line()] });
  assert.equal((await sut.quote('session', delivery())).deliveryFee, 22500);
  assert.equal((await sut.quote('session', { ...delivery(), province: 'Đà Nẵng' })).deliveryFee, 40000);
});
// UC08 Step 9: default VietQR; mock the payment application, not a provider/network.
test('ORD-04 Checkout.pay delegates invoice payment with VietQR default', async () => {
  const calls = [];
  const payments = { initiate: async (...args) => { calls.push(args); return { state: 'PENDING', paymentReference: 'AIMS1' }; } };
  const sut = new Checkout({}, {}, payments);
  assert.equal((await sut.pay('session', 1)).state, 'PENDING'); assert.deepEqual(calls, [['session', 1, 'VIETQR']]);
});
// UC08 A05: provider/application failure must not clear cart or record a paid order in the calling unit.
test('ORD-05 Checkout.pay preserves cart on failed payment', async () => {
  const cart = { marker: [line()] };
  const sut = new Checkout({}, cart, { initiate: async () => { throw new Error('payment failed'); } });
  await assert.rejects(() => sut.pay('session', 1, 'PAYPAL'), /payment failed/); assert.equal(cart.marker.length, 1);
});
// UC08 success: atomic finalization persists Pending Processing order, decrements stock and queues email.
test('ORD-06 OrderFinalizer.finalizePayment creates paid-order side effects', async () => {
  const { OrderFinalizer } = require('../dist/orders/order-finalizer');
  const calls = [];
  const client = { query: async (sql, params) => {
    calls.push({ sql, params });
    if (sql.includes('SELECT') && sql.includes('"InvoiceItem"')) return { rows: [{ productId: 1, quantity: 1, productTitleSnapshot: 'Book' }] };
    if (sql.includes('UPDATE "MediaProduct"')) return { rows: [{ productId: 1 }], rowCount: 1 };
    if (sql.includes('INSERT INTO "Order"')) return { rows: [{ orderId: 10 }], rowCount: 1 };
    return { rows: [], rowCount: 1 };
  } };
  const result = await new OrderFinalizer().finalizePayment(client, { invoiceId: 1, attemptId: 2, sessionId: 'session' });
  assert.equal(result.orderId, 10);
  assert.ok(calls.some(c => c.sql.includes('UPDATE "Invoice"') && c.sql.includes('PAID')));
  assert.ok(calls.some(c => c.sql.includes('INVOICE_EMAIL')));
  assert.ok(calls.some(c => c.sql.includes('"StockReservation"') && c.sql.includes('CONSUMED')));
});
// UC08: service must enforce mandatory email even for direct calls (not only through HTTP pipes).
test('ORD-07 Checkout.quote rejects missing customer email before reading cart', async () => {
  let read = false;
  const sut = new Checkout({ pool: {} }, { lines: async () => { read = true; return [line()]; } });
  await assert.rejects(() => sut.quote('session', { ...delivery(), email: '' }), e => e instanceof BadRequestException); assert.equal(read, false);
});
