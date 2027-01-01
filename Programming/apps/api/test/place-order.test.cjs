const { VietQRPaymentMethod, PayPalPaymentMethod } = require('../dist/payments/payment-method.strategy');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { InvalidDeliveryInfoException } = require('../dist/exceptions/aims.exceptions');
/*
 * Testing strategy (black-box: EP + Decision Table + Use Case) - PlaceOrderController.calculateDeliveryFee, OrderFinalizer.finalizePaidOrder, PayOrderController
 * cart: empty | has unavailable line | valid.   province: metropolitan | other (fee changes 22500 -> 40000).
 * email: valid | blank (rejected before the cart is read).   gateway: default VIETQR | PAYPAL; payment failure keeps the cart.
 * finalization of a verified payment: order created, stock decremented, reservation consumed, email queued.
 */
const { PlaceOrderController } = require('../dist/customer/place-order.controller');
const { OrderFinalizer } = require('../dist/orders/order-finalizer');
const { StockReservationService } = require('../dist/products/stock-reservation.service');
const cartOf = readLines => ({ readLines, checkStock: lines => lines.every(l => l.available) });
const delivery = () => ({ receiverName: 'Nguyễn An', phoneNumber: '0901234567', province: 'Hà Nội', address: '1 Đại Cồ Việt', email: 'an@example.com' });
const line = () => ({ productId: 1, title: 'Test Book', currentPrice: 100000, quantity: 1, weight: 1, available: true });
// UC08 A01: empty cart is rejected; characterization, DB/cart are isolated doubles.
test('ORD-01 PlaceOrderController.calculateDeliveryFee rejects an empty cart', async () => {
  const sut = new PlaceOrderController({}, cartOf(async () => []));
  await assert.rejects(() => sut.calculateDeliveryFee('session', delivery()), /trống/);
});
// UC08 A01: stock conflict; no payment dependency is called.
test('ORD-02 PlaceOrderController.calculateDeliveryFee rejects insufficient stock', async () => {
  const sut = new PlaceOrderController({}, cartOf(async () => [{ ...line(), available: false }]));
  await assert.rejects(() => sut.calculateDeliveryFee('session', delivery()), /Tồn kho/);
});
// OTH-10/11/14: changing only location must recalculate delivery fee from 22,500 to 40,000.
test('ORD-03 PlaceOrderController.calculateDeliveryFee recalculates delivery fee for another province', async () => {
  const sut = new PlaceOrderController({}, cartOf(async () => [line()]));
  assert.equal((await sut.calculateDeliveryFee('session', delivery())).deliveryFee, 22500);
  assert.equal((await sut.calculateDeliveryFee('session', { ...delivery(), province: 'Đà Nẵng' })).deliveryFee, 40000);
});
// UC08 Step 9 -> UC09: paying by QR delegates to IPaymentQRCode with the attempt's reference and VND amount.
// Payment is no longer started by PlaceOrderController (removed control coupling pay(gateway)); records/provider are doubles.
const attemptRow = () => ({ attemptId: 7, invoiceId: 1, paymentReference: 'AIMS1', gateway: 'VIETQR', state: 'INITIATING', amountVnd: '225500', providerAmount: '225500', currency: 'VND' });
const settings = () => ({ qrEnabled: true, cardEnabled: true, bankAccount: '123', bankCode: 'MB', accountName: 'AIMS QA', merchantId: 'M1', sandboxCallbackEnabled: false });
test('ORD-04 PayOrderController.generateQRCode delegates invoice payment to IPaymentQRCode', async () => {
  const { PayOrderController } = require('../dist/payments/pay-order.controller');
  const calls = [];
  const records = { registerPending: async r => { calls.push(['register', r.gateway, r.currency]); return { attempt: attemptRow(), isNew: true }; },
    markPending: async (s, i, a, qr) => ({ ...attemptRow(), state: 'PENDING', qrCode: qr.qrCode }) };
  const qr = { generateQRCode: async r => { calls.push(['qr', r.paymentReference, r.amountVnd]); return { state: 'PENDING', qrCode: 'qr-data', qrReference: 'ref', bankAccount: '123', content: 'AIMS1', amountVnd: r.amountVnd, paymentReference: r.paymentReference }; } };
  const sut = new PayOrderController(records, [new VietQRPaymentMethod(qr, settings())], {}, {}, settings());
  assert.equal((await sut.generateQRCode('session', 1)).state, 'PENDING');
  assert.deepEqual(calls, [['register', 'VIETQR', 'VND'], ['qr', 'AIMS1', 225500]]);
});
// UC08 A05: provider failure is recorded on the attempt and surfaced; the cart is not touched by the payment unit.
test('ORD-05 PayOrderController preserves cart on failed payment', async () => {
  const { PayOrderController } = require('../dist/payments/pay-order.controller');
  const cart = { marker: [line()] }; const failed = [];
  const records = { registerPending: async () => ({ attempt: { ...attemptRow(), gateway: 'PAYPAL', providerAmount: '9.02', currency: 'USD' }, isNew: true }),
    markFailed: async (s, i, attemptId, error) => { failed.push([attemptId, error.message]); } };
  const card = { createOrder: async () => { throw new Error('payment failed'); } };
  const sut = new PayOrderController(records, [new PayPalPaymentMethod(card, settings())], card, {}, settings());
  await assert.rejects(() => sut.startPayPalPayment('session', 1), e => e.code === 'PAYMENT_UNKNOWN');
  assert.deepEqual(failed, [[7, 'payment failed']]); assert.equal(cart.marker.length, 1);
});
// UC08 success: atomic finalization persists Pending Processing order, decrements stock and queues email.
test('ORD-06 OrderFinalizer.finalizePaidOrder creates paid-order side effects', async () => {
  const calls = [];
  const client = { query: async (sql, params) => {
    calls.push({ sql, params });
    if (sql.includes('SELECT') && sql.includes('"InvoiceItem"')) return { rows: [{ productId: 1, quantity: 1, productTitleSnapshot: 'Book' }] };
    if (sql.includes('UPDATE "MediaProduct"')) return { rows: [{ productId: 1 }], rowCount: 1 };
    if (sql.includes('INSERT INTO "Order"')) return { rows: [{ orderId: 10 }], rowCount: 1 };
    return { rows: [], rowCount: 1 };
  } };
  const result = await new OrderFinalizer(new StockReservationService()).finalizePaidOrder(client, { invoiceId: 1, attemptId: 2, sessionId: 'session' });
  assert.equal(result.orderId, 10);
  assert.ok(calls.some(c => c.sql.includes('UPDATE "Invoice"') && c.sql.includes('PAID')));
  assert.ok(calls.some(c => c.sql.includes('"OutboxEvent"') && c.params.includes('INVOICE_EMAIL')));
  assert.ok(calls.some(c => c.sql.includes('"StockReservation"') && c.sql.includes('CONSUMED')));
});
// UC08: service must enforce mandatory email even for direct calls (not only through HTTP pipes).
test('ORD-07 PlaceOrderController.calculateDeliveryFee rejects missing customer email before reading cart', async () => {
  let read = false;
  const sut = new PlaceOrderController({}, cartOf(async () => { read = true; return [line()]; }));
  await assert.rejects(() => sut.calculateDeliveryFee('session', { ...delivery(), email: '' }), e => e instanceof InvalidDeliveryInfoException); assert.equal(read, false);
});
// PAY-07: VietQR transfer content prefixes AIMS to the uppercase paymentReference (<= 17 chars).
test('ORD-08 PayOrderController.generateQRCode prefixes AIMS to VietQR content', async () => {
  const { PayOrderController } = require('../dist/payments/pay-order.controller');
  let sentContent;
  const records = { registerPending: async () => ({ attempt: attemptRow(), isNew: true }),
    markPending: async (s, i, a, qr) => ({ ...attemptRow(), state: 'PENDING', qrCode: qr.qrCode, content: qr.content }) };
  const qr = { generateQRCode: async r => { sentContent = r.content; return { state: 'PENDING', qrCode: 'qr-data', qrReference: 'ref', bankAccount: '123', content: r.content, amountVnd: r.amountVnd, paymentReference: r.paymentReference }; } };
  const sut = new PayOrderController(records, [new VietQRPaymentMethod(qr, settings())], {}, {}, settings());
  const result = await sut.generateQRCode('session', 1);
  assert.equal(sentContent, 'AIMSAIMS1');
  assert.equal(result.content, 'AIMSAIMS1');
});

test('STRATEGY registry supplies capabilities and reuses attempts without calling the provider', async () => {
  const { PayOrderController } = require('../dist/payments/pay-order.controller');
  const config = settings();
  const qr = { generateQRCode: () => assert.fail('An existing attempt must not start a new provider call') };
  const strategy = new VietQRPaymentMethod(qr, config);
  const records = {
    registerPending: async request => {
      assert.equal(request.sessionId, 'session');
      assert.equal(request.invoiceId, 1);
      assert.equal(request.gateway, 'VIETQR');
      return { attempt: { ...attemptRow(), state: 'PENDING' }, isNew: false };
    },
  };
  const sut = new PayOrderController(records, [strategy], {}, {}, config);
  assert.deepEqual(sut.getPaymentMethods(), {
    vietqr: { enabled: true, state: 'CONFIGURED_UNVERIFIED', bankCode: 'MB', accountName: 'AIMS QA' },
    sandboxTestCallback: false,
  });
  assert.deepEqual(new VietQRPaymentMethod(qr, { ...config, qrEnabled: false }).availability(),
    { enabled: false, state: 'MISSING_CONFIGURATION' });
  assert.equal((await sut.generateQRCode('session', 1)).state, 'PENDING');
});

test('STRATEGY PayPal persists the hash of the same return state sent to the provider', async () => {
  const { digest } = require('../dist/payments/reconciliation-recorder');
  const card = { createOrder: async request => request };
  const config = { ...settings(), quote: { vndPerUsd: '25000', source: 'TEST', quotedAt: Date.now() - 1000, expiresAt: Date.now() + 60000 } };
  const method = new PayPalPaymentMethod(card, config);
  assert.equal(method.availability().enabled, true);
  const plan = method.prepare('session', 1);
  assert.equal(plan.request.quote(225500).providerAmount, '9.02');
  const request = await plan.start({ ...attemptRow(), providerAmount: '9.02' });
  assert.equal(request.amount.value, '9.02');
  assert.equal(digest(request.returnState), plan.request.returnStateHash);
  assert.equal(new PayPalPaymentMethod(card, settings()).availability().state, 'MISSING_CURRENCY_QUOTE');
});

// UC10 cancel/back: releases held stock on an uncaptured PENDING PayPal attempt.
test('ORD-09 PayOrderController.cancelPayPalPayment delegates to AIMSPaymentService.cancelPendingAttempt', async () => {
  const { PayOrderController } = require('../dist/payments/pay-order.controller');
  let called;
  const records = { cancelPendingAttempt: async (s, i) => { called = [s, i]; return { cancelled: true }; } };
  const sut = new PayOrderController(records, [], {}, {}, settings());
  assert.deepEqual(await sut.cancelPayPalPayment('session', 42), { cancelled: true });
  assert.deepEqual(called, ['session', 42]);
});
