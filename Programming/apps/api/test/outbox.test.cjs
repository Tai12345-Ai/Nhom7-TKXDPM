const { test } = require('node:test');
const assert = require('node:assert/strict');
/*
 * Testing strategy (black-box: Use Case + EP) - NotificationService (INotificationService), OutboxDispatcher, RefundService.retryRefund
 * notification: order confirmation (INVOICE_EMAIL) | security notice PASSWORD_RESET.  refund: PAYPAL_REFUND outbox job.
 * Email transport and refund provider (IPaymentCard) are stubs.
 * Ordering rule for refunds: the uncertain state is persisted BEFORE the provider is called.
 */
// UC08/REL-04: SMTP errors propagate for retry; paid state is not rolled back by the notification unit.
test('EMAIL-01 NotificationService.sendOrderConfirmation sends recorded invoice and transaction information', async () => {
  const { NotificationService } = require('../dist/notifications/notification.service'); const sent = [];
  const db = { query: async () => ({ rows: [{ invoiceId: 1, orderId: 2, email: 'test@example.com', receiverName: 'Test', subtotalExVAT: '110000', vatAmount: '11000', deliveryFee: '11000', totalAmount: '132000', productTitleSnapshot: 'Clean Code', quantity: 1, unitPriceExVAT: '110000', lineAmount: '110000', providerTransactionId: 'TX1', content: 'Invoice 1', transactionDateTime: new Date('2026-11-16T12:00:00Z') }] }) };
  await new NotificationService(db, { send: async message => sent.push(message) }).sendOrderConfirmation(1, '<aims-event-1@aims.local>');
  assert.equal(sent[0].to, 'test@example.com'); assert.match(sent[0].text, /TX1/); assert.match(sent[0].text, /132,000 VND/);
  assert.match(sent[0].text, /đang chờ xử lý/); assert.doesNotMatch(sent[0].text, /Pending|T12:00:00|NaN|undefined/);
});
// UC21: security notices go only to the affected user's email; the outbox routes the event to INotificationService.
// The reset link itself is created at delivery by AdminModule (see STAFF-03), so it never sits in OutboxEvent.
test('EMAIL-02 OutboxDispatcher.deliver routes a password changed notification', async () => {
  const { OutboxDispatcher } = require('../dist/notifications/outbox');
  const { NotificationService } = require('../dist/notifications/notification.service');
  const { registerNotificationHandlers } = require('../dist/notifications/notifications.module'); const sent = [];
  const dispatcher = new OutboxDispatcher({});
  registerNotificationHandlers(dispatcher, new NotificationService({}, { send: async message => sent.push(message) }));
  await dispatcher.deliver({ eventId: 2, eventType: 'PASSWORD_CHANGED', payload: { email: 'user@example.com' } });
  assert.equal(sent[0].to, 'user@example.com'); assert.match(sent[0].subject, /Mật khẩu đã thay đổi/);
  await assert.rejects(() => dispatcher.deliver({ eventId: 3, eventType: 'PASSWORD_RESET', payload: {} }), /OUTBOX_EVENT_UNSUPPORTED/);
});
// UC18/REL-04: claim a durable uncertain refund command BEFORE the external call, so a process crash cannot blindly reissue it.
test('EMAIL-REFUND RefundService.retryRefund records uncertainty before calling refund provider', async () => {
  const { RefundService } = require('../dist/manager/refund.service');
  const { ReconciliationRecorder } = require('../dist/payments/reconciliation-recorder'); const trace = [];
  const row = { refundTransactionId: 1, orderId: 10, attemptId: 2, reviewerUserId: 5, status: 'PENDING', gateway: 'PAYPAL', captureId: 'CAPTURE1', providerAmount: '9.02', refundRequestId: 'refund-request' };
  const db = { query: async (sql, params) => {
    if (sql.startsWith('SELECT')) return { rows: [row] };
    if (sql.includes('"OutboxEvent"')) { trace.push(['outbox', params[1]]); return { rows: [], rowCount: 1 }; }
    trace.push(sql.includes("'UNKNOWN'") ? 'mark-unknown' : 'saved');
    return { rows: [row], rowCount: 1 };
  }, transaction: async work => work(db) };
  const card = { refundCapture: async () => { trace.push('provider'); return { providerRefundId: 'REFUND1', state: 'SUCCESS' }; } };
  await new RefundService(db, card, new ReconciliationRecorder()).retryRefund(1);
  assert.equal(trace[0], 'mark-unknown'); assert.equal(trace[1], 'provider');
  assert.deepEqual(trace[3], ['outbox', 'REFUND_COMPLETED']);
});
// OrderStateMachine: failed PayPal refund records a reconciliation case and queues an alert for Product Manager.
test('EMAIL-REFUND-FAIL RefundService.retryRefund records ReconciliationCase and queues REFUND_FAILED_ALERT', async () => {
  const { RefundService } = require('../dist/manager/refund.service');
  const { ReconciliationRecorder } = require('../dist/payments/reconciliation-recorder');
  const { PaymentDeclinedException } = require('../dist/payments/payment.exceptions');
  const writes = [];
  const row = { refundTransactionId: 1, orderId: 10, attemptId: 2, reviewerUserId: 5, status: 'PENDING', gateway: 'PAYPAL', captureId: 'CAPTURE1', providerAmount: '9.02', refundRequestId: 'refund-request' };
  const db = { query: async (sql, params) => {
    if (sql.startsWith('SELECT')) return { rows: [row] };
    writes.push({ sql, params });
    return { rows: [row], rowCount: 1 };
  }, transaction: async work => work(db) };
  const card = { refundCapture: async () => { throw new PaymentDeclinedException(); } };
  await assert.rejects(() => new RefundService(db, card, new ReconciliationRecorder()).retryRefund(1), e => e instanceof PaymentDeclinedException);
  assert.ok(writes.some(w => w.sql.includes('"ReconciliationCase"')));
  assert.ok(writes.some(w => w.sql.includes('"OutboxEvent"') && w.params[1] === 'REFUND_FAILED_ALERT'));
});
// OrderStateMachine / INotificationService: refund completed and refund alert emails target customer and Product Manager.
test('EMAIL-03 NotificationService sends refund confirmation and PM failure alert', async () => {
  const { NotificationService } = require('../dist/notifications/notification.service');
  const sent = [];
  const db = { query: async sql => {
    if (sql.includes('FROM "RefundTransaction"')) {
      return { rows: [{ providerRefundId: 'REF1', providerAmount: '9.02', currency: 'USD', amount: '225500', refundDateTime: new Date('2026-11-16T12:00:00Z'), orderId: 10, email: 'customer@example.com', receiverName: 'An' }] };
    }
    return { rows: [{ email: 'pm@example.com' }] };
  } };
  const sut = new NotificationService(db, { send: async m => sent.push(m) });
  await sut.sendRefundCompleted(1, '<msg-1@aims.local>');
  await sut.sendRefundFailureAlert(10, 1, 'FAILED', 5, '<msg-2@aims.local>');
  assert.equal(sent[0].to, 'customer@example.com'); assert.match(sent[0].text, /REF1/);
  assert.equal(sent[1].to, 'pm@example.com'); assert.match(sent[1].text, /#10/);
});
// UC18: PENDING refund persists providerRefundId + PENDING without overwriting to UNKNOWN or alerting PM.
test('EMAIL-REFUND-PENDING RefundService.retryRefund preserves PENDING state without false alert', async () => {
  const { RefundService } = require('../dist/manager/refund.service');
  const { ReconciliationRecorder } = require('../dist/payments/reconciliation-recorder');
  const { PaymentPendingException } = require('../dist/payments/payment.exceptions');
  const writes = [];
  const row = { refundTransactionId: 1, orderId: 10, attemptId: 2, reviewerUserId: 5, status: 'PENDING', gateway: 'PAYPAL', captureId: 'CAPTURE1', providerAmount: '9.02', refundRequestId: 'refund-request' };
  const db = { query: async (sql, params) => {
    if (sql.startsWith('SELECT')) return { rows: [row] };
    writes.push({ sql, params });
    return { rows: [row], rowCount: 1 };
  }, transaction: async work => work(db) };
  const card = { refundCapture: async () => ({ providerRefundId: 'REFUND_PEND', state: 'PENDING' }) };
  await assert.rejects(() => new RefundService(db, card, new ReconciliationRecorder()).retryRefund(1), e => e instanceof PaymentPendingException);
  assert.ok(writes.some(w => w.sql.includes("SET \"providerRefundId\"=$2,\"status\"='PENDING'") && w.params[1] === 'REFUND_PEND'));
  assert.ok(!writes.some(w => w.sql.includes('"OutboxEvent"') && w.params[1] === 'REFUND_FAILED_ALERT'));
});
// UC18: UNKNOWN refund without providerRefundId recovers idempotently using the same refundRequestId and commits SUCCESS atomically.
test('EMAIL-REFUND-RECOVERY RefundService.retryRefund recovers UNKNOWN refund idempotently inside transaction', async () => {
  const { RefundService } = require('../dist/manager/refund.service');
  const { ReconciliationRecorder } = require('../dist/payments/reconciliation-recorder');
  let txUsed = false, usedRequestId = null;
  const row = { refundTransactionId: 1, orderId: 10, attemptId: 2, reviewerUserId: 5, status: 'UNKNOWN', providerRefundId: null, gateway: 'PAYPAL', captureId: 'CAPTURE1', providerAmount: '9.02', refundRequestId: 'same-idemp-key' };
  const query = async sql => (sql.startsWith('SELECT') ? { rows: [row] } : { rows: [row], rowCount: 1 });
  const db = { query, transaction: async fn => { txUsed = true; return fn({ query }); } };
  const card = { refundCapture: async (_cap, _amt, reqId) => { usedRequestId = reqId; return { providerRefundId: 'REFUND2', state: 'SUCCESS' }; } };
  await new RefundService(db, card, new ReconciliationRecorder()).retryRefund(1);
  assert.equal(usedRequestId, 'same-idemp-key');
  assert.equal(txUsed, true);
});
// Lab 11/REL-04: giãn cách thử lại tăng dần và dừng sau MAX_ATTEMPTS, trừ hoàn tiền còn chờ PayPal.
test('OUTBOX-RETRY OutboxDispatcher.runOnce backs off, abandons dead mail and keeps uncertain refunds', async () => {
  const { OutboxDispatcher, retryDelayMinutes } = require('../dist/notifications/outbox');
  const { PaymentPendingException } = require('../dist/payments/payment.exceptions');
  assert.deepEqual([1, 2, 3, 20].map(retryDelayMinutes), [1, 2, 4, 360]);
  const run = async (attempts, error) => {
    let saved; const query = async (sql, params) => { if (sql.startsWith('SELECT')) return { rows: [{ eventId: 1, eventType: 'X', attempts }] }; if (sql.includes('"lastError"=$3')) saved = params; return { rows: [], rowCount: 1 }; };
    const sut = new OutboxDispatcher({ query, transaction: async work => work({ query }) }); sut.register('X', async () => { throw error; }); await sut.runOnce(); return saved[3];
  };
  assert.equal(await run(0, new Error('smtp')), 'FAILED');
  assert.equal(await run(11, new Error('smtp')), 'ABANDONED');
  assert.equal(await run(11, new PaymentPendingException()), 'FAILED');
});
