const { test } = require('node:test');
const assert = require('node:assert/strict');
/*
 * Testing strategy (black-box: EP + Decision Table + Use Case) - PayPalPaymentService
 * createOrder: USD valid | VND (unsupported, rejected before any request).
 * captureOrder decision table: capture COMPLETED and all fields match | capture PENDING | wrong amount | wrong merchant |
 *   wrong order id | provider decline | already captured | timeout. Anything unverified is PAYMENT_UNKNOWN, never success.
 * refund: full refund of original capture | read refund by id (reconciliation).
 */
const config = () => ({ clientId: 'test-client', clientSecret: 'test-secret', merchantId: 'MERCHANT1', returnUrl: 'http://localhost:4200/payment-return', cancelUrl: 'http://localhost:4200/cart' });
const request = () => ({ paymentReference: 'AIMS123', amount: { value: '9.02', currency: 'USD' }, requestId: 'create-request', returnState: 'random-state' });
const capture = () => ({ id: 'ORDER1', status: 'COMPLETED', purchase_units: [{ reference_id: 'AIMS123', payee: { merchant_id: 'MERCHANT1' }, payments: { captures: [{ id: 'CAPTURE1', status: 'COMPLETED', amount: { value: '9.02', currency_code: 'USD' }, final_capture: true, create_time: '2026-11-16T12:00:00Z' }] } }] });
const token = () => ({ status: 200, body: { access_token: 'test-token', token_type: 'Bearer', expires_in: 300 } });
function fixture(responses) {
  const { PayPalPaymentService } = require('../dist/payments/paypal/paypal-payment.service');
  const calls = [];
  const transport = { send: async (url, init) => { calls.push({ url, ...init }); const next = responses.shift(); if (next instanceof Error) throw next; assert.ok(next, 'unexpected transport request'); return next; } };
  return { sut: new PayPalPaymentService(config(), transport), calls };
}
// UC10: OAuth client_credentials + Orders v2 approval; creation is pending, not payment success.
test('PP-01 PayPalPaymentService.createOrder creates a sandbox order and approval link', async () => {
  const { sut, calls } = fixture([token(), { status: 201, body: { id: 'ORDER1', status: 'CREATED', links: [{ rel: 'approve', href: 'https://www.sandbox.paypal.com/checkoutnow?token=ORDER1' }] } }]);
  const result = await sut.createOrder(request());
  assert.equal(result.providerOrderId, 'ORDER1'); assert.equal(result.state, 'PENDING');
  assert.ok(calls.every(c => c.url.startsWith('https://api-m.sandbox.paypal.com/')));
  assert.equal(calls[0].body, 'grant_type=client_credentials');
  assert.equal(calls[1].headers['PayPal-Request-Id'], 'create-request');
});
// UC10: EP unsupported VND; reject before OAuth, no exchange rate is invented.
test('PP-02 PayPalPaymentService.createOrder rejects VND', async () => {
  const { sut, calls } = fixture([]);
  await assert.rejects(() => sut.createOrder({ ...request(), amount: { value: '225500', currency: 'VND' } }), e => e.code === 'UNSUPPORTED_CURRENCY');
  assert.equal(calls.length, 0);
});
// UC10: verified completed capture; PayPal order ID differs from capture ID.
test('PP-03 PayPalPaymentService.captureOrder returns the capture ID as transaction ID', async () => {
  const { sut, calls } = fixture([token(), { status: 201, body: capture() }]);
  const result = await sut.captureOrder('ORDER1', request(), 'capture-request');
  assert.equal(result.captureId, 'CAPTURE1'); assert.equal(result.providerTransactionId, 'CAPTURE1');
  assert.equal(result.providerOrderId, 'ORDER1'); assert.match(calls[1].url, /orders\/ORDER1\/capture$/);
});
for (const [id, mutate] of [['04', p => p.purchase_units[0].payments.captures[0].status = 'PENDING'], ['05', p => p.purchase_units[0].payments.captures[0].amount.value = '9.03'], ['06', p => p.purchase_units[0].payee.merchant_id = 'ATTACKER'], ['07', p => p.id = 'OTHER']]) {
  // Decision table: pending capture, wrong amount, wrong merchant, wrong order cannot produce success.
  test(`PP-${id} PayPalPaymentService.captureOrder rejects unverified evidence`, async () => {
    const payload = capture(); mutate(payload);
    const { sut } = fixture([token(), { status: 201, body: payload }]);
    await assert.rejects(() => sut.captureOrder('ORDER1', request(), 'capture-request'), e => ['PAYMENT_UNKNOWN', 'PAYMENT_PENDING'].includes(e.code));
  });
}
// UC18: full refund uses original capture endpoint and omits amount, preserving original provider currency.
test('PP-08 PayPalPaymentService.refundCapture refunds original capture in full', async () => {
  const { sut, calls } = fixture([token(), { status: 201, body: { id: 'REFUND1', status: 'COMPLETED', amount: { value: '9.02', currency_code: 'USD' } } }]);
  const result = await sut.refundCapture('CAPTURE1', { value: '9.02', currency: 'USD' }, 'refund-request');
  assert.equal(result.providerRefundId, 'REFUND1'); assert.match(calls[1].url, /captures\/CAPTURE1\/refund$/);
  assert.deepEqual(JSON.parse(calls[1].body), {}); assert.equal(calls[1].headers['PayPal-Request-Id'], 'refund-request');
});
// Provider errors: actual documented decline issue; raw provider descriptions are not exposed.
test('PP-09 PayPalPaymentService.captureOrder maps INSTRUMENT_DECLINED', async () => {
  const { sut } = fixture([token(), { status: 422, body: { details: [{ issue: 'INSTRUMENT_DECLINED' }] } }]);
  await assert.rejects(() => sut.captureOrder('ORDER1', request(), 'capture-request'), e => e.code === 'PAYMENT_DECLINED');
});
// Timeout while capturing is uncertain; the caller must retain the same idempotency key for reconciliation.
test('PP-10 PayPalPaymentService.captureOrder maps timeout to unknown', async () => {
  const { sut } = fixture([token(), new Error('timeout')]);
  await assert.rejects(() => sut.captureOrder('ORDER1', request(), 'capture-request'), e => e.code === 'PAYMENT_UNKNOWN');
});
// UC18: pending refunds are reconciled by GET on the refund ID, without issuing another refund.
test('PP-11 PayPalPaymentService.getRefundStatus verifies the original refund', async () => {
  const { sut, calls } = fixture([token(), { status: 200, body: { id: 'REFUND1', status: 'COMPLETED', amount: { value: '9.02', currency_code: 'USD' } } }]);
  assert.equal((await sut.getRefundStatus('REFUND1', { value: '9.02', currency: 'USD' })).state, 'SUCCESS');
  assert.equal(calls[1].method, 'GET'); assert.match(calls[1].url, /refunds\/REFUND1$/);
});
// UC18: a refund PayPal has ended without paying is a known failure; any other unexpected state stays unclear.
test('PP-11B PayPalPaymentService.getRefundStatus separates a failed refund from an unclear one', async () => {
  for (const [status, code] of [['FAILED', 'REFUND_FAILED'], ['CANCELLED', 'REFUND_FAILED'], ['SOMETHING_NEW', 'PAYMENT_UNKNOWN']]) {
    const { sut } = fixture([token(), { status: 200, body: { id: 'REFUND1', status, amount: { value: '9.02', currency_code: 'USD' } } }]);
    await assert.rejects(() => sut.getRefundStatus('REFUND1', { value: '9.02', currency: 'USD' }), e => e.code === code);
  }
});
// UC10: ORDER_ALREADY_CAPTURED means the prior capture must be reconciled, never recorded as a known failure.
test('PP-12 PayPalPaymentService.captureOrder treats ORDER_ALREADY_CAPTURED as unknown', async () => {
  const { sut } = fixture([token(), { status: 422, body: { details: [{ issue: 'ORDER_ALREADY_CAPTURED' }] } }]);
  await assert.rejects(() => sut.captureOrder('ORDER1', request(), 'capture-request'), e => e.code === 'PAYMENT_UNKNOWN');
});
// SD ReconcilePayPalOrder: APPROVED order is captured idempotently using the same captureRequestId.
test('PP-13 PayPalPaymentService.reconcileOrder captures an APPROVED order with the same requestId', async () => {
  const { sut, calls } = fixture([token(), { status: 200, body: { id: 'ORDER1', status: 'APPROVED' } }, { status: 201, body: capture() }]);
  const result = await sut.reconcileOrder('ORDER1', request(), 'capture-request');
  assert.equal(result.captureId, 'CAPTURE1');
  assert.equal(calls[1].method, 'GET');
  assert.equal(calls[2].method, 'POST');
  assert.equal(calls[2].headers['PayPal-Request-Id'], 'capture-request');
});
// SD ReconcilePayPalOrder: already COMPLETED order verifies read-only without calling capture again.
test('PP-14 PayPalPaymentService.reconcileOrder verifies COMPLETED order read-only', async () => {
  const { sut, calls } = fixture([token(), { status: 200, body: capture() }]);
  const result = await sut.reconcileOrder('ORDER1', request(), 'capture-request');
  assert.equal(result.captureId, 'CAPTURE1');
  assert.equal(calls.length, 2);
});
// PaymentAttemptStateMachine: VOIDED order fails terminally without capturing.
test('PP-15 PayPalPaymentService.reconcileOrder rejects VOIDED order as PaymentDeclinedException', async () => {
  const { PaymentDeclinedException } = require('../dist/payments/payment.exceptions');
  const { sut, calls } = fixture([token(), { status: 200, body: { id: 'ORDER1', status: 'VOIDED' } }]);
  await assert.rejects(() => sut.reconcileOrder('ORDER1', request(), 'capture-request'), e => e instanceof PaymentDeclinedException);
  assert.equal(calls.length, 2);
});
// Capture DECLINED/FAILED is terminal, not uncertain.
test('PP-16 PayPalPaymentService.captureOrder classifies DECLINED capture as PaymentDeclinedException', async () => {
  const { PaymentDeclinedException } = require('../dist/payments/payment.exceptions');
  const payload = capture();
  payload.purchase_units[0].payments.captures[0].status = 'DECLINED';
  const { sut } = fixture([token(), { status: 201, body: payload }]);
  await assert.rejects(() => sut.captureOrder('ORDER1', request(), 'capture-request'), e => e instanceof PaymentDeclinedException);
});
// Unapproved order during reconciliation is still pending, not corrupted evidence.
test('PP-17 PayPalPaymentService.reconcileOrder classifies PAYER_ACTION_REQUIRED as PaymentPendingException', async () => {
  const { PaymentPendingException } = require('../dist/payments/payment.exceptions');
  const { sut } = fixture([token(), { status: 200, body: { id: 'ORDER1', status: 'PAYER_ACTION_REQUIRED' } }]);
  await assert.rejects(() => sut.reconcileOrder('ORDER1', request(), 'capture-request'), e => e instanceof PaymentPendingException);
});
// CAPTURE_FULLY_REFUNDED must be treated as uncertain for reconciliation, not FAILED.
test('PP-18 PayPalPaymentService.refundCapture maps CAPTURE_FULLY_REFUNDED to PAYMENT_UNKNOWN', async () => {
  const { sut } = fixture([token(), { status: 422, body: { details: [{ issue: 'CAPTURE_FULLY_REFUNDED' }] } }]);
  await assert.rejects(() => sut.refundCapture('CAPTURE1', { value: '9.02', currency: 'USD' }, 'refund-request'), e => e.code === 'PAYMENT_UNKNOWN');
});
// PaymentReconciliationJob: reconciles UNKNOWN attempts and records verified success or terminal decline.
test('PP-19 PaymentReconciliationJob reconciles UNKNOWN PayPal attempts', async () => {
  const { PaymentReconciliationJob } = require('../dist/payments/payment-reconciliation.service');
  const { PaymentDeclinedException } = require('../dist/payments/payment.exceptions');
  const recorded = [], failed = [];
  const rows = [
    { attemptId: 1, invoiceId: 10, sessionId: 's1', paymentReference: 'REF1', providerOrderId: 'ORD1', providerAmount: '9.02', createRequestId: 'cr1', captureRequestId: 'cap1' },
    { attemptId: 2, invoiceId: 11, sessionId: 's2', paymentReference: 'REF2', providerOrderId: 'ORD2', providerAmount: '5.00', createRequestId: 'cr2', captureRequestId: 'cap2' },
  ];
  const db = { query: async () => ({ rows }) };
  const records = {
    recordSuccessIfNew: async v => { recorded.push(v.captureId); },
    markFailed: async (s, i, a) => { failed.push(a); },
  };
  const card = {
    reconcileOrder: async orderId => {
      if (orderId === 'ORD1') return { captureId: 'CAP1' };
      throw new PaymentDeclinedException();
    },
  };
  const processed = await new PaymentReconciliationJob(db, records, card).reconcileUnknownPayPalAttempts(10);
  assert.equal(processed, 2);
  assert.deepEqual(recorded, ['CAP1']);
  assert.deepEqual(failed, [2]);
});
