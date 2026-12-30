const { test } = require('node:test');
const assert = require('node:assert/strict');
/*
 * Testing strategy (black-box: EP + Decision Table) - GatewayRecordPolicy, PayPal error mapping, ApplicationErrorFilter.
 * policy: VietQR | PayPal | unsupported gateway.   evidence: matching | wrong content / order id / capture id.
 * provider error: PayPal issue code | HTTP status only | 401 with an issue code.
 * exception reaching the HTTP boundary: AIMS exception | payment exception | brand-new subclass | unknown error.
 */
const { recordPolicyFor } = require('../dist/payments/gateway-record.policy');
const { mapPayPalIssue } = require('../dist/payments/paypal/paypal.clients');
const { mapProviderError, PaymentDeclinedException, PaymentOutcomeUnknownException, PaymentException, InvalidProviderResponseException } = require('../dist/payments/payment.exceptions');
const { ApplicationErrorFilter } = require('../dist/exceptions/application-error.filter');
const { AIMSException, InsufficientStockException, ResourceNotFoundException } = require('../dist/exceptions/aims.exceptions');

// UC09: nội dung chuyển khoản phải khớp; chuyển khoản muộn vẫn được nhận.
test('POL-01 VietQRRecordPolicy matches transfer content and accepts late transfers', () => {
  const sut = recordPolicyFor('VIETQR');
  assert.equal(sut.matches({ content: 'VQR A1' }, { content: 'VQR A1' }), true); assert.equal(sut.matches({ content: 'VQR A1' }, { content: 'VQR A2' }), false);
  assert.equal(sut.acceptsLateTransfer, true);
});
// UC10: phải đúng đơn PayPal và mã giao dịch chính là captureId.
test('POL-02 PayPalRecordPolicy matches provider order and capture identifiers', () => {
  const sut = recordPolicyFor('PAYPAL'), attempt = { providerOrderId: 'P1' }, ok = { providerOrderId: 'P1', captureId: 'C1', providerTransactionId: 'C1' };
  assert.equal(sut.matches(attempt, ok), true);
  assert.equal(sut.matches(attempt, { ...ok, providerOrderId: 'P2' }), false); assert.equal(sut.matches(attempt, { ...ok, providerTransactionId: 'C2' }), false);
  assert.equal(sut.acceptsLateTransfer, false);
});
test('POL-03 recordPolicyFor rejects an unsupported gateway', () => {
  for (const gateway of ['DOMESTIC_CARD', 'toString']) assert.throws(() => recordPolicyFor(gateway), e => e.code === 'PAYMENT_CONFIG');
});
// UC10/UC18: mã lỗi riêng của PayPal nằm trong subsystem PayPal; phần chung chỉ dựa vào HTTP status.
test('POL-04 mapPayPalIssue and mapProviderError separate provider codes from HTTP rules', () => {
  const body = issue => ({ details: [{ issue }] });
  assert.ok(mapPayPalIssue(body('INSTRUMENT_DECLINED')) instanceof PaymentDeclinedException);
  assert.ok(mapPayPalIssue(body('ORDER_ALREADY_CAPTURED')) instanceof PaymentOutcomeUnknownException);
  for (const unknown of [body('OTHER'), {}, null, undefined]) assert.equal(mapPayPalIssue(unknown), undefined);
  assert.equal(mapProviderError(500).uncertain, true); assert.equal(mapProviderError(422).uncertain, false);
});
// Lab 12 OCP-06/LSP-01: filter đọc thuộc tính của exception nên lớp mới không cần sửa filter.
test('POL-05 ApplicationErrorFilter answers from the exception contract', () => {
  class CouponExpiredException extends AIMSException { httpStatus = 410; }
  const answer = error => { const seen = {}; const response = { status: s => { seen.status = s; return response; }, json: b => { seen.body = b; return response; } };
    new ApplicationErrorFilter().catch(error, { switchToHttp: () => ({ getResponse: () => response, getRequest: () => ({}) }) }); return seen; };
  assert.equal(answer(new InsufficientStockException('Hết hàng')).status, 409); assert.equal(answer(new ResourceNotFoundException('Không thấy')).status, 404);
  assert.equal(answer(new PaymentException('X', 'Lỗi cổng')).status, 503); assert.equal(answer(new InvalidProviderResponseException()).status, 502);
  const custom = answer(new CouponExpiredException('Mã đã hết hạn')); assert.equal(custom.status, 410); assert.equal(custom.body.message, 'Mã đã hết hạn');
  assert.ok(answer(new PaymentOutcomeUnknownException()).body.uncertain);
});
