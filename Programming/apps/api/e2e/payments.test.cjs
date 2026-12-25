const { VietQRPaymentMethod, PayPalPaymentMethod } = require('../dist/payments/payment-method.strategy');
// INTEGRATION: PostgreSQL + application services. Payment providers are doubles; no payment API is called.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');
const { migrate, seed } = require('../../../scripts/database.cjs');
const schema = 'aims_payment_' + randomUUID().replaceAll('-', '');
let admin, pool, db;
before(async () => {
  admin = new Pool({ connectionString: process.env.DATABASE_URL }); await admin.query(`CREATE SCHEMA "${schema}"`);
  pool = new Pool({ connectionString: process.env.DATABASE_URL, options: '-c search_path=' + schema }); await migrate(pool); await seed(pool);
  db = { query: (sql, params) => pool.query(sql, params), transaction: async work => { const c = await pool.connect(); try { await c.query('BEGIN'); const value = await work(c); await c.query('COMMIT'); return value; } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); } } };
});
after(async () => { if (pool) await pool.end(); if (admin) { assert.match(schema, /^aims_payment_[a-f0-9]{32}$/); await admin.query(`DROP SCHEMA "${schema}" CASCADE`); await admin.end(); } });
async function fixture() {
  const { AIMSPaymentService } = require('../dist/payments/aims-payment.service');
  const { PayOrderController } = require('../dist/payments/pay-order.controller');
  const { CartController } = require('../dist/customer/cart.controller'); const { PlaceOrderController } = require('../dist/customer/place-order.controller');
  const session = (await pool.query('INSERT INTO "CheckoutSession" ("tokenHash") VALUES ($1) RETURNING "sessionId"', [randomUUID()])).rows[0].sessionId;
  const product = (await pool.query(`INSERT INTO "MediaProduct" (title,category,description,height,width,length,weight,barcode,"originalValue","currentPrice","stockQuantity",status)
    SELECT title,category,description,height,width,length,weight,$1,"originalValue","currentPrice",20,status FROM "MediaProduct" WHERE "barcode"='AIMS-DEMO-001' RETURNING *`, [randomUUID()])).rows[0];
  await pool.query('INSERT INTO "Book" ("productId","coverType","publisher","publicationDate") VALUES ($1,\'paperback\',\'P\',\'2026-01-01\')', [product.productId]);
  const author = (await pool.query('INSERT INTO "Author" ("name") VALUES (\'Fixture author\') RETURNING "authorId"')).rows[0];
  await pool.query('INSERT INTO "BookAuthor" VALUES ($1,$2)', [product.productId, author.authorId]);
  const cart = new CartController(db); await cart.addItem(session, product.productId, 1);
  let qrCalls = 0, captureCalls = 0, state;
  const settings = { qrEnabled: true, cardEnabled: true, bankAccount: '123', merchantId: 'MERCHANT1', sandboxCallbackEnabled: false, quote: { vndPerUsd: '25000', source: 'SYNTHETIC_TEST_FIXTURE', quotedAt: Date.now() - 1000, expiresAt: Date.now() + 3600000 } };
  const providers = {
    qr: { generateQRCode: async r => { qrCalls++; return { state: 'PENDING', qrCode: 'qr-data', qrReference: 'qr-' + r.paymentReference, content: 'VQR ' + r.paymentReference, bankAccount: '123', amountVnd: r.amountVnd, paymentReference: r.paymentReference }; } },
    card: { createOrder: async r => { state = r.returnState; return { state: 'PENDING', providerOrderId: 'P' + r.paymentReference, approvalUrl: 'https://www.sandbox.paypal.com/checkoutnow?state=' + r.returnState }; }, captureOrder: async (id, r) => { captureCalls++; return { gateway: 'PAYPAL', providerOrderId: id, captureId: 'C' + r.paymentReference, providerTransactionId: 'C' + r.paymentReference, paymentReference: r.paymentReference, amount: r.amount.value, currency: 'USD', content: r.paymentReference, transactionDateTime: new Date().toISOString() }; } } };
  const checkout = new PlaceOrderController(db, cart);
  const records = new AIMSPaymentService(db, checkout);
  const payOrder = new PayOrderController(records, [new VietQRPaymentMethod(providers.qr, settings), new PayPalPaymentMethod(providers.card, settings)], providers.card, {}, settings);
  // Facade keeps each test focused on the flow: records for evidence/status, PayOrderController for gateways.
  const sut = { initiate: (s, i, gateway) => gateway === 'PAYPAL' ? payOrder.startPayPalPayment(s, i) : payOrder.generateQRCode(s, i),
    capture: (s, i, orderId, state) => payOrder.confirmPayPalPayment(s, i, orderId, state),
    recordSuccessIfNew: p => records.recordSuccessIfNew(p), readStatus: (i, s) => records.readStatus(i, s) };
  const invoice = await checkout.prepareInvoice(session, { receiverName: 'Test', phoneNumber: '0901234567', province: 'Hà Nội', address: 'Test address', email: 'test@example.com' }, randomUUID());
  return { sut, cart, session, invoice, product, providers, counts: () => ({ qrCalls, captureCalls }), state: () => state };
}
function callback(attempt, invoice) { return { gateway: 'VIETQR', paymentReference: attempt.paymentReference, providerTransactionId: 'TX' + attempt.paymentReference, amount: String(invoice.totals.totalAmount), currency: 'VND', content: 'VQR ' + attempt.paymentReference, transactionDateTime: '2026-11-16T12:00:00.000Z', referenceNumber: 'REF' + attempt.paymentReference }; }
test('PAY-01 concurrent initiation reuses one pending VietQR attempt without a transaction ID', async () => {
  const f = await fixture();
  const results = await Promise.all([f.sut.initiate(f.session, f.invoice.invoiceId, 'VIETQR'), f.sut.initiate(f.session, f.invoice.invoiceId, 'VIETQR')]);
  assert.equal(results[0].paymentReference, results[1].paymentReference); assert.equal(f.counts().qrCalls, 1);
  assert.equal((await pool.query('SELECT 1 FROM "PaymentTransaction" WHERE "invoiceId"=$1', [f.invoice.invoiceId])).rowCount, 0);
  assert.equal((await pool.query('SELECT 1 FROM "StockReservation" r JOIN "PaymentAttempt" a USING ("attemptId") WHERE a."invoiceId"=$1 AND r."state"=\'HELD\'', [f.invoice.invoiceId])).rowCount, 1);
});
test('PAY-02 repeated successful callback records one transaction, order, stock decrement and email', async () => {
  const f = await fixture(), beforeStock = Number(f.product.stockQuantity);
  const attempt = await f.sut.initiate(f.session, f.invoice.invoiceId, 'VIETQR');
  const results = await Promise.all([f.sut.recordSuccessIfNew(callback(attempt, f.invoice)), f.sut.recordSuccessIfNew(callback(attempt, f.invoice))]);
  assert.deepEqual(results.map(r => r.outcome).sort(), ['ALREADY_RECORDED', 'RECORDED']);
  assert.equal((await pool.query('SELECT "status" FROM "Invoice" WHERE "invoiceId"=$1', [f.invoice.invoiceId])).rows[0].status, 'PAID');
  assert.equal((await pool.query('SELECT "status" FROM "Order" WHERE "invoiceId"=$1', [f.invoice.invoiceId])).rows[0].status, 'PENDING');
  assert.equal((await f.cart.getCart(f.session)).items.length, 0);
  assert.equal((await pool.query('SELECT "stockQuantity" FROM "MediaProduct" WHERE "productId"=$1', [f.product.productId])).rows[0].stockQuantity, beforeStock - 1);
  assert.equal((await pool.query('SELECT 1 FROM "OutboxEvent" WHERE "dedupKey"=$1', ['invoice-email:' + f.invoice.invoiceId])).rowCount, 1);
});
test('PAY-03 conflicting callback is retained for reconciliation and cannot change the paid receipt', async () => {
  const f = await fixture(); const attempt = await f.sut.initiate(f.session, f.invoice.invoiceId, 'VIETQR'); const evidence = callback(attempt, f.invoice);
  await f.sut.recordSuccessIfNew(evidence);
  assert.equal((await f.sut.recordSuccessIfNew({ ...evidence, amount: String(Number(evidence.amount) + 1) })).outcome, 'REJECTED');
  assert.equal((await pool.query('SELECT 1 FROM "PaymentTransaction" WHERE "invoiceId"=$1', [f.invoice.invoiceId])).rowCount, 1);
  assert.ok((await pool.query('SELECT 1 FROM "ReconciliationCase" WHERE "attemptId"=(SELECT "attemptId" FROM "PaymentAttempt" WHERE "invoiceId"=$1)', [f.invoice.invoiceId])).rowCount > 0);
});
test('PAY-04 PayPal capture stores order and capture IDs separately and repeated return does not recapture', async () => {
  const f = await fixture(); const attempt = await f.sut.initiate(f.session, f.invoice.invoiceId, 'PAYPAL');
  await f.sut.capture(f.session, f.invoice.invoiceId, attempt.providerOrderId, f.state());
  await f.sut.capture(f.session, f.invoice.invoiceId, attempt.providerOrderId, f.state());
  assert.equal(f.counts().captureCalls, 1);
  const row = (await pool.query('SELECT * FROM "PaymentTransaction" WHERE "invoiceId"=$1', [f.invoice.invoiceId])).rows[0];
  assert.equal(row.providerOrderId, attempt.providerOrderId); assert.notEqual(row.captureId, row.providerOrderId); assert.equal(row.providerTransactionId, row.captureId);
});
test('PAY-05 wrong PayPal return state cannot call capture', async () => {
  const f = await fixture(), attempt = await f.sut.initiate(f.session, f.invoice.invoiceId, 'PAYPAL');
  await assert.rejects(() => f.sut.capture(f.session, f.invoice.invoiceId, attempt.providerOrderId, 'forged-state'));
  assert.equal(f.counts().captureCalls, 0);
});
test('PAY-06 finalization failure retains successful payment and a reconciliation case', async () => {
  const f = await fixture(), attempt = await f.sut.initiate(f.session, f.invoice.invoiceId, 'VIETQR');
  // Deliberate corruption outside the protected application simulates an external stock inconsistency.
  await pool.query('UPDATE "MediaProduct" SET "stockQuantity"=0,"status"=\'OUT_OF_STOCK\' WHERE "productId"=$1', [f.product.productId]);
  await f.sut.recordSuccessIfNew(callback(attempt, f.invoice));
  const status = await f.sut.readStatus(f.invoice.invoiceId, f.session);
  assert.equal(status.invoiceStatus, 'PAID'); assert.equal(status.finalizationState, 'NEEDS_REVIEW'); assert.equal(status.state, 'SUCCESS');
  assert.equal((await pool.query('SELECT 1 FROM "PaymentTransaction" WHERE "invoiceId"=$1', [f.invoice.invoiceId])).rowCount, 1);
});
test('PAY-07 late superseded QR payment is retained and cannot finalize the replacement attempt', async () => {
  const f = await fixture(), old = await f.sut.initiate(f.session, f.invoice.invoiceId, 'VIETQR');
  await f.sut.initiate(f.session, f.invoice.invoiceId, 'PAYPAL');
  assert.equal((await f.sut.recordSuccessIfNew(callback(old, f.invoice))).outcome, 'REJECTED');
  assert.equal((await pool.query('SELECT 1 FROM "PaymentTransaction" WHERE "invoiceId"=$1', [f.invoice.invoiceId])).rowCount, 0);
  assert.ok((await pool.query('SELECT 1 FROM "ReconciliationCase" WHERE "attemptId"=(SELECT "attemptId" FROM "PaymentAttempt" WHERE "paymentReference"=$1)', [old.paymentReference])).rowCount);
});
test('PAY-08 rejecting a PayPal-paid order queues and executes exactly one full refund using capture ID', async () => {
  const f = await fixture(), attempt = await f.sut.initiate(f.session, f.invoice.invoiceId, 'PAYPAL');
  await f.sut.capture(f.session, f.invoice.invoiceId, attempt.providerOrderId, f.state());
  const order = (await f.sut.readStatus(f.invoice.invoiceId, f.session)).order;
  const role = (await pool.query('SELECT "roleId" FROM "Role" WHERE "roleName"=\'PRODUCT_MANAGER\'')).rows[0];
  const user = (await pool.query('INSERT INTO "UserAccount" ("roleId","email","passwordHash") VALUES ($1,$2,\'test-only\') RETURNING "userId"', [role.roleId, randomUUID() + '@example.com'])).rows[0];
  const { OrderReviewService } = require('../dist/manager/order-review.service'), actor = { ...user, roleName: 'PRODUCT_MANAGER' }; let refundCalls = 0;
  const card = { refundCapture: async (id, amount) => { refundCalls++; assert.ok(id.startsWith('C')); assert.notEqual(id, attempt.providerOrderId); assert.equal(amount.currency, 'USD'); return { state: 'SUCCESS', providerRefundId: 'R' + attempt.paymentReference }; } };
  const reviews = new OrderReviewService(db, card);
  await reviews.reject(actor, order.orderId, 'Unable to deliver');
  await reviews.reject(actor, order.orderId, 'Unable to deliver');
  const event = (await pool.query('SELECT * FROM "OutboxEvent" WHERE "eventType"=\'PAYPAL_REFUND\' AND "aggregateId"=(SELECT "paymentTransactionId" FROM "PaymentTransaction" WHERE "invoiceId"=$1)', [f.invoice.invoiceId])).rows[0];
  const { OutboxDispatcher } = require('../dist/notifications/outbox');
  const dispatcher = new OutboxDispatcher(db); dispatcher.register('PAYPAL_REFUND', e => reviews.retryRefund(Number(e.aggregateId)));
  await dispatcher.deliver(event); await dispatcher.deliver(event);
  assert.equal(refundCalls, 1);
  assert.equal((await pool.query('SELECT "status" FROM "RefundTransaction" WHERE "paymentTransactionId"=$1', [event.aggregateId])).rows[0].status, 'SUCCESS');
});
test('PAY-09 a crashed in-progress capture is reconciled by read-only lookup after its local lease', async () => {
  const f = await fixture(), attempt = await f.sut.initiate(f.session, f.invoice.invoiceId, 'PAYPAL'); let reads = 0;
  await pool.query('UPDATE "PaymentAttempt" SET "captureState"=\'IN_PROGRESS\',"captureStartedAt"=NOW()-INTERVAL \'2 minutes\' WHERE "paymentReference"=$1', [attempt.paymentReference]);
  f.providers.card.reconcileOrder = async (id, r) => { reads++; return { gateway: 'PAYPAL', providerOrderId: id, captureId: 'C' + r.paymentReference, providerTransactionId: 'C' + r.paymentReference, paymentReference: r.paymentReference, amount: r.amount.value, currency: 'USD', content: r.paymentReference, transactionDateTime: new Date().toISOString() }; };
  await f.sut.capture(f.session, f.invoice.invoiceId, attempt.providerOrderId, f.state());
  assert.equal(reads, 1); assert.equal(f.counts().captureCalls, 0); assert.equal((await f.sut.readStatus(f.invoice.invoiceId, f.session)).invoiceStatus, 'PAID');
});
