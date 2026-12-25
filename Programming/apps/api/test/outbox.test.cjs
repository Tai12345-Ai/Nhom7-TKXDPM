const { test } = require('node:test');
const assert = require('node:assert/strict');
/*
 * Testing strategy (black-box: Use Case + EP) - NotificationService (INotificationService), OutboxDispatcher, OrderReviewService.retryRefund
 * notification: order confirmation (INVOICE_EMAIL) | security notice PASSWORD_RESET.  refund: PAYPAL_REFUND outbox job.
 * Email transport and refund provider (IPaymentCard) are stubs.
 * Ordering rule for refunds: the uncertain state is persisted BEFORE the provider is called.
 */
// UC08/REL-04: SMTP errors propagate for retry; paid state is not rolled back by the notification unit.
test('EMAIL-01 NotificationService.sendOrderConfirmation sends recorded invoice and transaction information', async () => {
  const { NotificationService } = require('../dist/notifications/notification.service'); const sent = [];
  const db = { query: async () => ({ rows: [{ invoiceId: 1, orderId: 2, email: 'test@example.com', receiverName: 'Test', totalAmount: '132000', providerTransactionId: 'TX1', content: 'Invoice 1', transactionDateTime: new Date('2026-11-16T12:00:00Z') }] }) };
  await new NotificationService(db, { send: async message => sent.push(message) }).sendOrderConfirmation(1, '<aims-event-1@aims.local>');
  assert.equal(sent[0].to, 'test@example.com'); assert.match(sent[0].text, /TX1/); assert.match(sent[0].text, /132000/);
});
// UC21: reset tokens go only to the affected user's email; the outbox routes the event to INotificationService.
test('EMAIL-02 OutboxDispatcher.deliver routes a password reset notification', async () => {
  const { OutboxDispatcher } = require('../dist/notifications/outbox');
  const { NotificationService } = require('../dist/notifications/notification.service');
  const { registerNotificationHandlers } = require('../dist/notifications/notifications.module'); const sent = [];
  const dispatcher = new OutboxDispatcher({});
  registerNotificationHandlers(dispatcher, new NotificationService({}, { send: async message => sent.push(message) }));
  await dispatcher.deliver({ eventId: 2, eventType: 'PASSWORD_RESET', payload: { email: 'user@example.com', resetUrl: 'http://localhost/reset?token=synthetic-test-token' } });
  assert.equal(sent[0].to, 'user@example.com'); assert.match(sent[0].text, /synthetic-test-token/);
});
// UC18/REL-04: claim a durable uncertain refund command BEFORE the external call, so a process crash cannot blindly reissue it.
test('EMAIL-REFUND OrderReviewService.retryRefund records uncertainty before calling refund provider', async () => {
  const { OrderReviewService } = require('../dist/manager/order-review.service'); const trace = [];
  const row = { refundTransactionId: 1, orderId: 10, attemptId: 2, reviewerUserId: 5, status: 'PENDING', gateway: 'PAYPAL', captureId: 'CAPTURE1', providerAmount: '9.02', refundRequestId: 'refund-request' };
  const db = { query: async (sql, params) => {
    if (sql.startsWith('SELECT')) return { rows: [row] };
    if (sql.includes('"OutboxEvent"')) { trace.push(['outbox', params[1]]); return { rows: [], rowCount: 1 }; }
    trace.push(sql.includes("'UNKNOWN'") ? 'mark-unknown' : 'saved');
    return { rows: [row], rowCount: 1 };
  } };
  const card = { refundCapture: async () => { trace.push('provider'); return { providerRefundId: 'REFUND1', state: 'SUCCESS' }; } };
  await new OrderReviewService(db, card).retryRefund(1);
  assert.equal(trace[0], 'mark-unknown'); assert.equal(trace[1], 'provider');
  assert.deepEqual(trace[3], ['outbox', 'REFUND_COMPLETED']);
});
// OrderStateMachine: failed PayPal refund records a reconciliation case and queues an alert for Product Manager.
test('EMAIL-REFUND-FAIL OrderReviewService.retryRefund records ReconciliationCase and queues REFUND_FAILED_ALERT', async () => {
  const { OrderReviewService } = require('../dist/manager/order-review.service');
  const { PaymentDeclinedException } = require('../dist/payments/payment.exceptions');
  const writes = [];
  const row = { refundTransactionId: 1, orderId: 10, attemptId: 2, reviewerUserId: 5, status: 'PENDING', gateway: 'PAYPAL', captureId: 'CAPTURE1', providerAmount: '9.02', refundRequestId: 'refund-request' };
  const db = { query: async (sql, params) => {
    if (sql.startsWith('SELECT')) return { rows: [row] };
    writes.push({ sql, params });
    return { rows: [row], rowCount: 1 };
  } };
  const card = { refundCapture: async () => { throw new PaymentDeclinedException(); } };
  await assert.rejects(() => new OrderReviewService(db, card).retryRefund(1), e => e instanceof PaymentDeclinedException);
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
test('EMAIL-REFUND-PENDING OrderReviewService.retryRefund preserves PENDING state without false alert', async () => {
  const { OrderReviewService } = require('../dist/manager/order-review.service');
  const { PaymentPendingException } = require('../dist/payments/payment.exceptions');
  const writes = [];
  const row = { refundTransactionId: 1, orderId: 10, attemptId: 2, reviewerUserId: 5, status: 'PENDING', gateway: 'PAYPAL', captureId: 'CAPTURE1', providerAmount: '9.02', refundRequestId: 'refund-request' };
  const db = { query: async (sql, params) => {
    if (sql.startsWith('SELECT')) return { rows: [row] };
    writes.push({ sql, params });
    return { rows: [row], rowCount: 1 };
  } };
  const card = { refundCapture: async () => ({ providerRefundId: 'REFUND_PEND', state: 'PENDING' }) };
  await assert.rejects(() => new OrderReviewService(db, card).retryRefund(1), e => e instanceof PaymentPendingException);
  assert.ok(writes.some(w => w.sql.includes("SET \"providerRefundId\"=$2,\"status\"='PENDING'") && w.params[1] === 'REFUND_PEND'));
  assert.ok(!writes.some(w => w.sql.includes('"OutboxEvent"') && w.params[1] === 'REFUND_FAILED_ALERT'));
});
// UC18: UNKNOWN refund without providerRefundId recovers idempotently using the same refundRequestId and commits SUCCESS atomically.
test('EMAIL-REFUND-RECOVERY OrderReviewService.retryRefund recovers UNKNOWN refund idempotently inside transaction', async () => {
  const { OrderReviewService } = require('../dist/manager/order-review.service');
  let txUsed = false, usedRequestId = null;
  const row = { refundTransactionId: 1, orderId: 10, attemptId: 2, reviewerUserId: 5, status: 'UNKNOWN', providerRefundId: null, gateway: 'PAYPAL', captureId: 'CAPTURE1', providerAmount: '9.02', refundRequestId: 'same-idemp-key' };
  const query = async sql => (sql.startsWith('SELECT') ? { rows: [row] } : { rows: [row], rowCount: 1 });
  const db = { query, transaction: async fn => { txUsed = true; return fn({ query }); } };
  const card = { refundCapture: async (_cap, _amt, reqId) => { usedRequestId = reqId; return { providerRefundId: 'REFUND2', state: 'SUCCESS' }; } };
  await new OrderReviewService(db, card).retryRefund(1);
  assert.equal(usedRequestId, 'same-idemp-key');
  assert.equal(txUsed, true);
});
