const { test } = require('node:test');
const assert = require('node:assert/strict');

const baseConfig = () => ({
  clientId: 'local-client', clientSecret: 'local-secret', merchantId: 'MERCHANT1',
  returnUrl: 'http://localhost:4200/payment-return', cancelUrl: 'http://localhost:4200/cart',
  apiBaseUrl: 'http://localhost:4102', approvalHost: 'localhost', allowInsecureLocalApproval: true,
});
const request = () => ({
  paymentReference: 'AIMS123', amount: { value: '9.02', currency: 'USD' },
  requestId: 'create-req-1', returnState: 'state-xyz', invoiceId: 42,
});

test('PP-SB-01 PayPalMapper.toSession enforces local HTTP opt-in and host validation', () => {
  const { PayPalMapper } = require('../dist/payments/paypal/paypal.mapper');
  const localPayload = { id: 'ORDER1', links: [{ rel: 'approve', href: 'http://localhost:4102/checkoutnow?token=ORDER1' }] };
  const evilPayload = { id: 'ORDER1', links: [{ rel: 'approve', href: 'http://evil.example.com/checkoutnow?token=ORDER1' }] };

  const strictMapper = new PayPalMapper({ ...baseConfig(), allowInsecureLocalApproval: false });
  assert.throws(() => strictMapper.toSession(localPayload), e => e.code === 'INVALID_PAYMENT');

  const localMapper = new PayPalMapper(baseConfig());
  const session = localMapper.toSession(localPayload);
  assert.equal(session.providerOrderId, 'ORDER1');
  assert.equal(session.approvalUrl, 'http://localhost:4102/checkoutnow?token=ORDER1');
  assert.throws(() => localMapper.toSession(evilPayload), e => e.code === 'INVALID_PAYMENT');

  const evilHostMapper = new PayPalMapper({ ...baseConfig(), approvalHost: 'evil.example.com', allowInsecureLocalApproval: true });
  assert.throws(() => evilHostMapper.toSession(evilPayload), e => e.code === 'INVALID_PAYMENT');
});

test('PP-SB-02 PayPalPaymentService uses injected orders, payments, and mapper without invoking transport', async () => {
  const { PayPalPaymentService } = require('../dist/payments/paypal/paypal-payment.service');
  const called = [];
  const transport = { send: async () => { assert.fail('transport should not be invoked'); } };
  const orders = {
    createOrder: async (_b, reqId) => { called.push(['orders.createOrder', reqId]); return { id: 'ORD1' }; },
    captureOrder: async (id, reqId) => { called.push(['orders.captureOrder', id, reqId]); return { id }; },
    getOrder: async id => { called.push(['orders.getOrder', id]); return { id, status: 'COMPLETED' }; },
  };
  const payments = {
    refundCapture: async (id, reqId) => { called.push(['payments.refundCapture', id, reqId]); return { id: 'REF1' }; },
    getRefund: async id => { called.push(['payments.getRefund', id]); return { id }; },
  };
  const mapper = {
    validateAmount: () => called.push(['mapper.validateAmount']),
    toOrderRequest: req => { called.push(['mapper.toOrderRequest', req.paymentReference]); return {}; },
    toSession: data => ({ state: 'PENDING', providerOrderId: data.id, approvalUrl: 'http://localhost:4102/checkoutnow?token=ORD1' }),
    verifyCapture: data => ({ gateway: 'PAYPAL', paymentReference: 'AIMS123', providerOrderId: data.id, providerTransactionId: 'CAP1', captureId: 'CAP1', amount: '9.02', currency: 'USD', content: 'AIMS123', transactionDateTime: '2026-11-16T12:00:00Z' }),
    toRefundResult: data => ({ providerRefundId: data.id, state: 'SUCCESS' }),
  };

  const sut = new PayPalPaymentService(baseConfig(), transport, { orders, payments, mapper });
  assert.equal((await sut.createOrder(request())).providerOrderId, 'ORD1');
  assert.equal((await sut.captureOrder('ORD1', request(), 'cap-1')).captureId, 'CAP1');
  assert.equal((await sut.refundCapture('CAP1', request().amount, 'ref-1')).providerRefundId, 'REF1');
  assert.ok(called.some(c => c[0] === 'orders.createOrder'));
  assert.ok(called.some(c => c[0] === 'payments.refundCapture'));
});

test('PP-SB-03 createPayPalLocalSandbox rejects invalid OAuth Basic and Bearer credentials with 401', async () => {
  const { createPayPalLocalSandbox } = require('../dist/payments/paypal/paypal-local-sandbox');
  const sandbox = createPayPalLocalSandbox({ clientId: 'local-client', clientSecret: 'local-secret', merchantId: 'MERCHANT1' });
  const badBasic = 'Basic ' + Buffer.from('local-client:wrong-secret').toString('base64');
  const okBasic = 'Basic ' + Buffer.from('local-client:local-secret').toString('base64');

  assert.equal((await sandbox.handle('POST', '/v1/oauth2/token', { Authorization: badBasic }, 'grant_type=client_credentials')).status, 401);
  assert.equal((await sandbox.handle('POST', '/v1/oauth2/token', { Authorization: okBasic }, 'grant_type=password')).status, 401);
  assert.equal((await sandbox.handle('GET', '/v2/checkout/orders/ORDER1', { Authorization: 'Bearer invalid-token' })).status, 401);
});

test('PP-SB-04 PayPalPaymentService completes offline create, approve, capture, idempotency, and refund via local sandbox', async () => {
  const { PayPalPaymentService } = require('../dist/payments/paypal/paypal-payment.service');
  const { createPayPalLocalSandbox } = require('../dist/payments/paypal/paypal-local-sandbox');
  const sandbox = createPayPalLocalSandbox({ clientId: 'local-client', clientSecret: 'local-secret', merchantId: 'MERCHANT1', publicBaseUrl: 'http://localhost:4102' });
  const sut = new PayPalPaymentService(baseConfig(), sandbox.asTransport());
  const req = request();

  const session = await sut.createOrder(req);
  assert.equal(session.state, 'PENDING');
  assert.ok(session.approvalUrl.startsWith('http://localhost:4102/checkoutnow?token='));

  const page = await sandbox.handle('GET', `/checkoutnow?token=${encodeURIComponent(session.providerOrderId)}`, {});
  assert.equal(page.status, 200);
  assert.match(page.body, /Approve &amp; Pay Now/);

  const { redirectUrl } = sandbox.approveOrder(session.providerOrderId);
  const parsedReturn = new URL(redirectUrl);
  assert.equal(parsedReturn.searchParams.get('token'), session.providerOrderId);
  assert.equal(parsedReturn.searchParams.get('state'), 'state-xyz');

  const verified = await sut.captureOrder(session.providerOrderId, req, 'cap-req-1');
  assert.equal(verified.gateway, 'PAYPAL');
  assert.equal(verified.providerOrderId, session.providerOrderId);
  assert.equal(verified.amount, '9.02');

  const duplicate = await sut.captureOrder(session.providerOrderId, req, 'cap-req-1');
  assert.equal(duplicate.captureId, verified.captureId);
  await assert.rejects(() => sut.captureOrder(session.providerOrderId, req, 'cap-req-2'), e => e.code === 'PAYMENT_UNKNOWN');

  const refund = await sut.refundCapture(verified.captureId, req.amount, 'ref-req-1');
  assert.equal(refund.state, 'SUCCESS');
  const status = await sut.getRefundStatus(refund.providerRefundId, req.amount);
  assert.equal(status.state, 'SUCCESS');
  assert.equal(status.providerRefundId, refund.providerRefundId);
});

test('PP-SB-05 cancelOrder transitions order to VOIDED and reconcileOrder throws PaymentDeclinedException', async () => {
  const { PayPalPaymentService } = require('../dist/payments/paypal/paypal-payment.service');
  const { PaymentDeclinedException } = require('../dist/payments/payment.exceptions');
  const { createPayPalLocalSandbox } = require('../dist/payments/paypal/paypal-local-sandbox');
  const sandbox = createPayPalLocalSandbox({ clientId: 'local-client', clientSecret: 'local-secret', merchantId: 'MERCHANT1', publicBaseUrl: 'http://localhost:4102' });
  const sut = new PayPalPaymentService(baseConfig(), sandbox.asTransport());
  const req = request();

  const session = await sut.createOrder(req);
  const { redirectUrl } = sandbox.cancelOrder(session.providerOrderId);
  assert.equal(new URL(redirectUrl).searchParams.get('cancelled'), '1');
  await assert.rejects(() => sut.reconcileOrder(session.providerOrderId, req, 'cap-req-void'), e => e instanceof PaymentDeclinedException);
});
