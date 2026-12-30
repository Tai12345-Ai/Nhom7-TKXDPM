const { test } = require('node:test');
const assert = require('node:assert/strict');
/*
 * Testing strategy (black-box: EP + BVA + Decision Table) - VietQRPaymentService
 * request: amount 0 | 1.5 | positive integer; paymentReference length <=13 | 14; content <=23 ASCII chars | 24 | non-ASCII.
 * provider response decision table: all correlation fields match | amount | orderId | transactionRefId | bankAccount mismatching.
 * errors: transport failure (PAYMENT_UNKNOWN) | HTTP 401 (PAYMENT_AUTH, no secret in message). Status check reads local records only.
 */
const config = () => ({ username: 'test-user', password: 'test-secret', bankCode: 'MB', bankAccount: '123456789', userBankName: 'AIMS TEST' });
const request = () => ({ paymentReference: 'AIMS123', amountVnd: 225500, content: 'AIMS123' });
const qr = () => ({ bankAccount: '123456789', amount: '225500', content: 'VQR AIMS123', orderId: 'AIMS123', qrCode: 'qr-wire-payload', qrLink: 'https://pro.vietqr.vn/qr-generated?token=test', transactionRefId: 'qr-ref', transactionId: '' });
function fixture(responses, cfg = config()) {
  const { VietQRPaymentService } = require('../dist/payments/vietqr/vietqr-payment.service');
  const calls = [];
  const transport = { send: async (url, init) => { calls.push({ url, ...init }); const next = responses.shift(); if (next instanceof Error) throw next; assert.ok(next, 'unexpected transport request'); return next; } };
  return { sut: new VietQRPaymentService(cfg, transport, { readStatus: async () => ({ state: 'PENDING' }) }), calls };
}
const token = () => ({ status: 200, body: { access_token: 'test-token', token_type: 'Bearer', expires_in: 300 } });
// UC09: valid dynamic QR; provider transaction ID may be empty before successful payment.
test('VQR-01 VietQRPaymentService.generateQRCode uses Basic token and canonical QR response', async () => {
  const { sut, calls } = fixture([token(), { status: 200, body: qr() }]);
  const result = await sut.generateQRCode(request());
  assert.equal(result.content, 'VQR AIMS123'); assert.equal(result.qrReference, 'qr-ref');
  assert.equal(result.state, 'PENDING'); assert.equal(result.providerTransactionId, undefined);
  assert.match(calls[0].headers.Authorization, /^Basic /);
  assert.equal(calls[1].headers.Authorization, 'Bearer test-token');
  assert.equal(JSON.parse(calls[1].body).qrType, 0); assert.equal(JSON.parse(calls[1].body).orderId, 'AIMS123');
});
for (const [id, patch] of [['02', { amountVnd: 0 }], ['03', { amountVnd: 1.5 }], ['04', { paymentReference: 'x'.repeat(14) }], ['05', { content: 'x'.repeat(24) }], ['06', { content: 'Nội dung!' }]]) {
  // BVA amount positive integer, reference length <=13, content <=23 ASCII alphanumeric/spaces.
  test(`VQR-${id} VietQRPaymentService.generateQRCode rejects invalid request ${JSON.stringify(patch)}`, async () => {
    const { sut, calls } = fixture([]);
    await assert.rejects(() => sut.generateQRCode({ ...request(), ...patch }), e => e.code === 'INVALID_PAYMENT');
    assert.equal(calls.length, 0);
  });
}
for (const [id, patch] of [['07', { amount: '225501' }], ['08', { orderId: 'OTHER' }], ['09', { transactionRefId: '' }], ['10', { bankAccount: 'other-account' }]]) {
  // Decision table: one conflicting/missing correlation field invalidates the provider response.
  test(`VQR-${id} VietQRPaymentService.generateQRCode rejects mismatching response ${JSON.stringify(patch)}`, async () => {
    const { sut } = fixture([token(), { status: 200, body: { ...qr(), ...patch } }]);
    await assert.rejects(() => sut.generateQRCode(request()), e => e.code === 'PROVIDER_RESPONSE_INVALID');
  });
}
// UC09: timeout has an uncertain outcome; never convert a network error into success/failure evidence.
test('VQR-11 VietQRPaymentService.generateQRCode maps transport failure', async () => {
  const { sut } = fixture([new Error('network')]);
  await assert.rejects(() => sut.generateQRCode(request()), e => e.code === 'PAYMENT_UNKNOWN');
});
// EP pending without callback; status comes from the AIMS record port, no provider polling.
test('VQR-12 VietQRPaymentService.checkPaymentStatus reads local status', async () => {
  const { sut, calls } = fixture([]);
  assert.deepEqual(await sut.checkPaymentStatus(1, 'session'), { state: 'PENDING' }); assert.equal(calls.length, 0);
});
// Provider authentication errors are mapped into the shared exception hierarchy.
test('VQR-13 VietQRPaymentService.generateQRCode maps invalid credentials', async () => {
  const { sut } = fixture([{ status: 401, body: { message: 'must not leak test-secret' } }]);
  await assert.rejects(() => sut.generateQRCode(request()), e => e.code === 'PAYMENT_AUTH' && !e.message.includes('test-secret'));
});
// PAY-07: VietQR orderId allows uppercase letters and digits only (lowercase rejected before HTTP).
test('VQR-14 VietQRPaymentService.generateQRCode rejects lowercase paymentReference with InvalidPaymentRequestException', async () => {
  const { InvalidPaymentRequestException } = require('../dist/payments/payment.exceptions');
  const { sut, calls } = fixture([]);
  await assert.rejects(() => sut.generateQRCode({ ...request(), paymentReference: 'aims123' }),
    e => e instanceof InvalidPaymentRequestException && e.code === 'INVALID_PAYMENT');
  assert.equal(calls.length, 0);
});
// Decision table: response correlation mismatch throws InvalidProviderResponseException.
test('VQR-15 VietQRPaymentService.generateQRCode throws InvalidProviderResponseException on mismatch', async () => {
  const { InvalidProviderResponseException } = require('../dist/payments/payment.exceptions');
  const { sut } = fixture([token(), { status: 200, body: { ...qr(), orderId: 'OTHER' } }]);
  await assert.rejects(() => sut.generateQRCode(request()),
    e => e instanceof InvalidProviderResponseException && e.code === 'PROVIDER_RESPONSE_INVALID' && e.httpStatus === 502);
});
// Real sandbox compatibility: PaymentHttpClient accepts string expires_in ("300") from token_generate.
test('VQR-16 VietQRPaymentService.generateQRCode accepts string expires_in in token response', async () => {
  const { sut } = fixture([
    { status: 200, body: { access_token: 'test-token', token_type: 'Bearer', expires_in: '300' } },
    { status: 200, body: qr() },
  ]);
  const result = await sut.generateQRCode(request());
  assert.equal(result.state, 'PENDING');
  assert.equal(result.qrReference, 'qr-ref');
});
