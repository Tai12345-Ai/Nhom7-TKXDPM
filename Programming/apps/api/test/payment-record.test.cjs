const { test } = require('node:test');
const assert = require('node:assert/strict');
/*
 * Testing strategy (black-box: EP + Decision Table) - VietQRInboundAuth, VietQRCallbackService.process
 * Basic credentials: correct | wrong.  Bearer: issued by AIMS | foreign token.
 * Callback decision table: amount, bank account, transType, content, orderId each matching | one field mismatching
 *   (every mismatch rejects with INVALID_PAYMENT and never records success) | exact duplicate (stable receipt).
 */
function fixture() {
  const { VietQRInboundAuth } = require('../dist/payments/vietqr/inbound-auth');
  return new VietQRInboundAuth({ username: 'callback-user', password: 'callback-secret', signingKey: 'k'.repeat(64) });
}
// UC09: separate inbound credentials; token is issued by AIMS, not reused from outbound provider OAuth.
test('CALL-01 VietQRInboundAuth authenticates Basic and verifies its Bearer', () => {
  const sut = fixture(); const token = sut.issueToken('Basic ' + Buffer.from('callback-user:callback-secret').toString('base64'));
  assert.equal(token.token_type, 'Bearer'); assert.doesNotThrow(() => sut.verifyBearer('Bearer ' + token.access_token));
});
// UC09: invalid Basic credentials must not issue a token.
test('CALL-02 VietQRInboundAuth rejects invalid credentials', () => {
  const sut = fixture(); assert.throws(() => sut.issueToken('Basic ' + Buffer.from('callback-user:wrong').toString('base64')), e => e.code === 'PAYMENT_AUTH');
});
// UC09: forged/outbound token cannot authenticate a callback.
test('CALL-03 VietQRInboundAuth rejects an unrelated Bearer', () => {
  assert.throws(() => fixture().verifyBearer('Bearer provider-token'), e => e.code === 'PAYMENT_AUTH');
});
for (const [id, patch] of [['04', { amount: 1 }], ['05', { bankaccount: 'other' }], ['06', { transType: 'D' }], ['07', { content: 'wrong' }], ['08', { orderId: 'OTHER' }]]) {
  // UC09 decision table: each mismatching financial field must reject; no partial acceptance.
  test(`CALL-${id} VietQRCallbackService rejects mismatching callback ${JSON.stringify(patch)}`, async () => {
    const { VietQRCallbackService } = require('../dist/payments/vietqr/callback.service');
    let accepted = false;
    const record = { findPending: async () => ({ gateway: 'VIETQR', paymentReference: 'AIMS1', amountVnd: 100, bankAccount: '123', content: 'canonical' }), recordSuccessIfNew: async () => { accepted = true; }, recordRejected: async () => {} };
    const sut = new VietQRCallbackService(record);
    const body = { orderId: 'AIMS1', amount: 100, bankaccount: '123', transType: 'C', content: 'canonical', transactionid: 'TX1', referencenumber: 'REF1', transactiontime: 1794820000000, ...patch };
    await assert.rejects(() => sut.process(body), e => e.code === 'INVALID_PAYMENT'); assert.equal(accepted, false);
  });
}
// UC09: exact duplicate returns the stable original receipt, with no second finalization in this unit.
test('CALL-09 VietQRCallbackService returns the persisted duplicate receipt', async () => {
  const { VietQRCallbackService } = require('../dist/payments/vietqr/callback.service');
  const record = { findPending: async () => ({ gateway: 'VIETQR', paymentReference: 'AIMS1', amountVnd: 100, bankAccount: '123', content: 'canonical' }), recordSuccessIfNew: async () => ({ outcome: 'ALREADY_RECORDED', receipt: 'TX1' }), recordRejected: async () => {} };
  const result = await new VietQRCallbackService(record).process({ orderId: 'AIMS1', amount: 100, bankaccount: '123', transType: 'C', content: 'canonical', transactionid: 'TX1', referencenumber: 'REF1', transactiontime: 1794820000000 });
  assert.deepEqual(result.object, { reftransactionid: 'TX1' }); assert.equal(result.error, false);
});
