const { test } = require('node:test');
const assert = require('node:assert/strict');
/*
 * Testing strategy (black-box: Use Case + EP) - OutboxDispatcher.deliver
 * eventType: INVOICE_EMAIL | PASSWORD_RESET | PAYPAL_REFUND. Email transport and refund provider are stubs.
 * Ordering rule for refunds: the uncertain state is persisted BEFORE the provider is called.
 */
// UC08/REL-04: SMTP errors propagate for retry; paid state is not rolled back by the notification unit.
test('EMAIL-01 OutboxDispatcher.deliver sends recorded invoice and transaction information', async () => {
  const { OutboxDispatcher } = require('../dist/notifications/outbox'); const sent = [];
  const db = { pool: { query: async () => ({ rows: [{ invoiceId: 1, orderId: 2, email: 'test@example.com', receiverName: 'Test', totalAmount: '132000', providerTransactionId: 'TX1', content: 'Invoice 1', transactionDateTime: new Date('2026-11-16T12:00:00Z') }] }) } };
  await new OutboxDispatcher(db, { send: async message => sent.push(message) }, {}).deliver({ eventId: 1, eventType: 'INVOICE_EMAIL', aggregateId: 1, payload: {} });
  assert.equal(sent[0].to, 'test@example.com'); assert.match(sent[0].text, /TX1/); assert.match(sent[0].text, /132000/);
});
// UC21: reset tokens go only to the affected user's email; test email transport is a stub.
test('EMAIL-02 OutboxDispatcher.deliver routes a password reset notification', async () => {
  const { OutboxDispatcher } = require('../dist/notifications/outbox'); const sent = [];
  await new OutboxDispatcher({}, { send: async message => sent.push(message) }, {}).deliver({ eventId: 2, eventType: 'PASSWORD_RESET', payload: { email: 'user@example.com', resetUrl: 'http://localhost/reset?token=synthetic-test-token' } });
  assert.equal(sent[0].to, 'user@example.com'); assert.match(sent[0].text, /synthetic-test-token/);
});
// UC18/REL-04: claim a durable uncertain refund command BEFORE the external call, so a process crash cannot blindly reissue it.
test('EMAIL-REFUND OutboxDispatcher.deliver records uncertainty before calling refund provider', async () => {
  const { OutboxDispatcher } = require('../dist/notifications/outbox'); const trace = [];
  const row = { refundTransactionId: 1, status: 'PENDING', gateway: 'PAYPAL', captureId: 'CAPTURE1', providerAmount: '9.02', refundRequestId: 'refund-request' };
  const db = { pool: { query: async sql => { if (sql.startsWith('SELECT')) return { rows: [row] }; trace.push(sql.includes("'UNKNOWN'") ? 'mark-unknown' : 'saved'); return { rows: [row], rowCount: 1 }; } } };
  const providers = { card: { refundPayment: async () => { trace.push('provider'); return { providerRefundId: 'REFUND1', state: 'SUCCESS' }; } } };
  await new OutboxDispatcher(db, {}, providers).deliver({ eventType: 'PAYPAL_REFUND', aggregateId: 1 });
  assert.equal(trace[0], 'mark-unknown'); assert.equal(trace[1], 'provider');
});
