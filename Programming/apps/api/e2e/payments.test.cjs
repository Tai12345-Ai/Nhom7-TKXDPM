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
const detailsReader = () => new (require('../dist/products/product-details.reader').ProductDetailsReader)(db, require('../dist/products/media-details.loader').defaultMediaDetailsLoaders());
function services(card = {}) {
  const { StockReservationService } = require('../dist/products/stock-reservation.service'), { ReconciliationRecorder } = require('../dist/payments/reconciliation-recorder');
  const { OrderFinalizer } = require('../dist/orders/order-finalizer'), { RefundService } = require('../dist/manager/refund.service');
  const { OrderReviewService } = require('../dist/manager/order-review.service'), { ReconciliationService } = require('../dist/manager/reconciliation.service');
  const stock = new StockReservationService(), cases = new ReconciliationRecorder(), finalizer = new OrderFinalizer(stock), refunds = new RefundService(db, card, cases);
  return { stock, cases, finalizer, refunds, reviews: new OrderReviewService(db, refunds, cases), reconciliation: new ReconciliationService(db, finalizer, refunds, stock) };
}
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
  const { stock, cases, finalizer } = services();
  const checkout = new PlaceOrderController(db, cart, stock);
  const records = new AIMSPaymentService(db, finalizer, stock, cases);
  const payOrder = new PayOrderController(records, [new VietQRPaymentMethod(providers.qr, settings), new PayPalPaymentMethod(providers.card, settings)], providers.card, {}, settings);
  // Facade keeps each test focused on the flow: records for evidence/status, PayOrderController for gateways.
  const sut = { initiate: (s, i, gateway) => gateway === 'PAYPAL' ? payOrder.startPayPalPayment(s, i) : payOrder.generateQRCode(s, i),
    capture: (s, i, orderId, state) => payOrder.confirmPayPalPayment(s, i, orderId, state),
    recordSuccessIfNew: p => records.recordSuccessIfNew(p), readStatus: (i, s) => records.readStatus(i, s) };
  const invoice = await checkout.prepareInvoice(session, { receiverName: 'Test', phoneNumber: '0901234567', province: 'Hà Nội', address: 'Test address', email: 'test@example.com' }, randomUUID());
  return { records, payOrder, checkout, sut, cart, session, invoice, product, providers, counts: () => ({ qrCalls, captureCalls }), state: () => state };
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
  const actor = { ...user, roleName: 'PRODUCT_MANAGER' }; let refundCalls = 0;
  const card = { refundCapture: async (id, amount) => { refundCalls++; assert.ok(id.startsWith('C')); assert.notEqual(id, attempt.providerOrderId); assert.equal(amount.currency, 'USD'); return { state: 'SUCCESS', providerRefundId: 'R' + attempt.paymentReference }; } };
  const { reviews, refunds } = services(card);
  await reviews.reject(actor, order.orderId, 'Unable to deliver');
  await reviews.reject(actor, order.orderId, 'Unable to deliver');
  const event = (await pool.query('SELECT * FROM "OutboxEvent" WHERE "eventType"=\'PAYPAL_REFUND\' AND "aggregateId"=(SELECT "paymentTransactionId" FROM "PaymentTransaction" WHERE "invoiceId"=$1)', [f.invoice.invoiceId])).rows[0];
  const { OutboxDispatcher } = require('../dist/notifications/outbox');
  const dispatcher = new OutboxDispatcher(db); dispatcher.register('PAYPAL_REFUND', e => refunds.retryRefund(Number(e.aggregateId)));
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
const held = async f => (await pool.query('SELECT 1 FROM "StockReservation" WHERE "productId"=$1 AND "state"=\'HELD\'', [f.product.productId])).rowCount;
const attemptOf = async ref => (await pool.query('SELECT * FROM "PaymentAttempt" WHERE "paymentReference"=$1', [ref])).rows[0];
const deliveryInfo = { receiverName: 'Test', phoneNumber: '0901234567', province: 'Hà Nội', address: 'Test address', email: 'test@example.com' };
async function manager() {
  const role = (await pool.query('SELECT "roleId" FROM "Role" WHERE "roleName"=\'PRODUCT_MANAGER\'')).rows[0];
  return { ...(await pool.query('INSERT INTO "UserAccount" ("roleId","email","passwordHash") VALUES ($1,$2,\'test-only\') RETURNING "userId"', [role.roleId, randomUUID() + '@example.com'])).rows[0], roleName: 'PRODUCT_MANAGER' };
}
function reconciliation(f, card = {}) {
  const { reviews, refunds, reconciliation: cases } = services(card); return { reviews, refunds, cases };
}
const caseOf = async (cases, pm, f) => (await cases.listCases(pm)).items.find(c => c.invoiceId === f.invoice.invoiceId);
test('PAY-10 leaving an unpaid QR frees stock and never blocks the next invoice', async () => {
  const f = await fixture(); await f.sut.initiate(f.session, f.invoice.invoiceId, 'VIETQR'); assert.equal(await held(f), 1);
  assert.deepEqual(await f.payOrder.cancelQRCode(f.session, f.invoice.invoiceId), { cancelled: true }); assert.equal(await held(f), 0);
  await f.sut.initiate(f.session, f.invoice.invoiceId, 'VIETQR'); assert.equal(await held(f), 1);
  const next = await f.checkout.prepareInvoice(f.session, deliveryInfo, randomUUID()); assert.notEqual(next.invoiceId, f.invoice.invoiceId); assert.equal(await held(f), 0);
});
test('PAY-11 a gateway failure before any code is delivered can be retried at once', async () => {
  const f = await fixture(), generate = f.providers.qr.generateQRCode; f.providers.qr.generateQRCode = async () => { throw new Error('ECONNRESET'); };
  await assert.rejects(() => f.sut.initiate(f.session, f.invoice.invoiceId, 'VIETQR'), /chưa bị trừ tiền/); assert.equal(await held(f), 0);
  f.providers.qr.generateQRCode = generate; assert.equal((await f.sut.initiate(f.session, f.invoice.invoiceId, 'VIETQR')).state, 'PENDING');
});
test('PAY-12 the job expires only attempts that are not being captured and rotates uncertain ones', async () => {
  const { PaymentReconciliationJob } = require('../dist/payments/payment-reconciliation.service'), { PaymentPendingException } = require('../dist/payments/payment.exceptions');
  const idle = await fixture(), busy = await fixture(), later = await fixture();
  const qr = await idle.sut.initiate(idle.session, idle.invoice.invoiceId, 'VIETQR'), paying = await busy.sut.initiate(busy.session, busy.invoice.invoiceId, 'PAYPAL'), other = await later.sut.initiate(later.session, later.invoice.invoiceId, 'PAYPAL');
  const refs = [qr, paying, other].map(a => a.paymentReference);
  await pool.query('UPDATE "PaymentAttempt" SET "holdExpiresAt"=NOW()-INTERVAL \'1 second\' WHERE "paymentReference"=ANY($1)', [refs]);
  await pool.query('UPDATE "PaymentAttempt" SET "captureState"=\'IN_PROGRESS\',"captureStartedAt"=NOW()-INTERVAL \'2 minutes\' WHERE "paymentReference"=ANY($1)', [refs.slice(1)]);
  const asked = [], card = { reconcileOrder: async id => { asked.push(id); if (id === paying.providerOrderId) throw new PaymentPendingException(); return busy.providers.card.captureOrder(id, { paymentReference: other.paymentReference, amount: { value: Number((await attemptOf(other.paymentReference)).providerAmount).toFixed(2) } }); } };
  const job = new PaymentReconciliationJob(db, later.records, card, services().stock); await job.expireStaleAttempts();
  assert.equal((await attemptOf(qr.paymentReference)).state, 'EXPIRED'); assert.equal(await held(idle), 0);
  assert.equal((await attemptOf(paying.paymentReference)).state, 'PENDING'); assert.equal(await held(busy), 1);
  await job.reconcileUnknownPayPalAttempts(1); await job.reconcileUnknownPayPalAttempts(1);
  assert.deepEqual(asked, [paying.providerOrderId, other.providerOrderId]);
  assert.equal((await later.sut.readStatus(later.invoice.invoiceId, later.session)).invoiceStatus, 'PAID');
});
test('PAY-13 a transfer made just after the QR expired still becomes an order when stock remains', async () => {
  const f = await fixture(), attempt = await f.sut.initiate(f.session, f.invoice.invoiceId, 'VIETQR'); await f.payOrder.cancelQRCode(f.session, f.invoice.invoiceId);
  assert.equal((await f.sut.recordSuccessIfNew(callback(attempt, f.invoice))).outcome, 'RECORDED');
  const status = await f.sut.readStatus(f.invoice.invoiceId, f.session); assert.equal(status.finalizationState, 'COMPLETED'); assert.equal(await held(f), 0);
});
test('PAY-14 a paid invoice without an order can be completed by the manager once stock is back', async () => {
  const f = await fixture(), pm = await manager(), { cases } = reconciliation(f), attempt = await f.sut.initiate(f.session, f.invoice.invoiceId, 'VIETQR');
  await pool.query('UPDATE "MediaProduct" SET "stockQuantity"=0 WHERE "productId"=$1', [f.product.productId]); await f.sut.recordSuccessIfNew(callback(attempt, f.invoice));
  assert.equal((await f.sut.readStatus(f.invoice.invoiceId, f.session)).emailState, 'PENDING');
  const found = await caseOf(cases, pm, f); assert.deepEqual(found.actions, ['CREATE_ORDER', 'MANUAL_REFUND', 'NO_ACTION']);
  await assert.rejects(() => cases.resolve(pm, found.caseId, 'CREATE_ORDER', '')); assert.equal((await caseOf(cases, pm, f)).status, 'OPEN');
  await pool.query('UPDATE "MediaProduct" SET "stockQuantity"=3 WHERE "productId"=$1', [f.product.productId]);
  const done = await cases.resolve(pm, found.caseId, 'CREATE_ORDER', ''); assert.ok(done.orderId); assert.equal(await held(f), 0);
  await assert.rejects(() => cases.resolve(pm, found.caseId, 'NO_ACTION', 'x'), /đã được xử lý/);
});
test('PAY-15 a paid invoice without an order can be refunded through PayPal exactly once', async () => {
  const f = await fixture(), pm = await manager(); let refunds = 0; const { cases } = reconciliation(f, { refundCapture: async () => { refunds++; return { state: 'SUCCESS', providerRefundId: 'RF' + f.invoice.invoiceId }; } });
  const attempt = await f.sut.initiate(f.session, f.invoice.invoiceId, 'PAYPAL'); await pool.query('UPDATE "MediaProduct" SET "stockQuantity"=0 WHERE "productId"=$1', [f.product.productId]);
  await f.sut.capture(f.session, f.invoice.invoiceId, attempt.providerOrderId, f.state());
  const found = await caseOf(cases, pm, f); assert.ok(found.actions.includes('REFUND_PAYPAL'));
  assert.equal((await cases.resolve(pm, found.caseId, 'REFUND_PAYPAL', '')).status, 'RESOLVED'); assert.equal(refunds, 1); assert.equal(await held(f), 0);
  assert.equal((await f.sut.readStatus(f.invoice.invoiceId, f.session)).refundState, 'SUCCESS');
  const row = (await pool.query('SELECT "resolution","resolvedByUserId" FROM "ReconciliationCase" WHERE "caseId"=$1', [found.caseId])).rows[0]; assert.deepEqual(row, { resolution: 'PAYPAL_REFUNDED', resolvedByUserId: pm.userId });
});
test('PAY-16 rejecting a bank-transfer order opens a refund case that needs a written reference', async () => {
  const f = await fixture(), pm = await manager(), { cases, reviews } = reconciliation(f), attempt = await f.sut.initiate(f.session, f.invoice.invoiceId, 'VIETQR');
  await f.sut.recordSuccessIfNew(callback(attempt, f.invoice)); await reviews.reject(pm, (await f.sut.readStatus(f.invoice.invoiceId, f.session)).order.orderId, 'Hết hàng thực tế');
  const found = await caseOf(cases, pm, f); assert.equal(found.reason, 'BANK_REFUND_REQUIRED'); assert.deepEqual(found.actions, ['MANUAL_REFUND', 'NO_ACTION']);
  await assert.rejects(() => cases.resolve(pm, found.caseId, 'MANUAL_REFUND', ' '), /mã chuyển khoản/); await cases.resolve(pm, found.caseId, 'MANUAL_REFUND', 'FT2612300001');
  const mail = (await pool.query('SELECT "payload" FROM "OutboxEvent" WHERE "eventType"=\'PAYMENT_REVIEW_REFUNDED\' AND "aggregateId"=$1', [f.invoice.invoiceId])).rows[0]; assert.equal(mail.payload.amountVnd, f.invoice.totals.totalAmount);
});
test('PAY-17 a pending PayPal refund is reported as pending, not as an error', async () => {
  const f = await fixture(), pm = await manager(), { reviews, refunds } = reconciliation(f, { refundCapture: async () => ({ state: 'PENDING', providerRefundId: 'RP1' }), getRefundStatus: async () => ({ state: 'PENDING', providerRefundId: 'RP1' }) });
  const attempt = await f.sut.initiate(f.session, f.invoice.invoiceId, 'PAYPAL'); await f.sut.capture(f.session, f.invoice.invoiceId, attempt.providerOrderId, f.state());
  const { orderId } = (await f.sut.readStatus(f.invoice.invoiceId, f.session)).order; assert.equal((await reviews.reject(pm, orderId, 'x')).status, 'REJECTED');
  assert.deepEqual(await refunds.retryRefundForOrder(pm, orderId), { orderId, status: 'PENDING' });
});
test('PAY-18 stock held by the same customer does not make their own cart unavailable', async () => {
  const f = await fixture(); await f.cart.updateQuantity(f.session, f.product.productId, 20); const invoice = await f.checkout.prepareInvoice(f.session, deliveryInfo, randomUUID());
  await f.sut.initiate(f.session, invoice.invoiceId, 'VIETQR'); const cart = await f.cart.getCart(f.session); assert.equal(cart.items[0].availableStockQuantity, 20); assert.equal(cart.hasStockIssue, false);
  const { ProductCatalogController } = require('../dist/customer/product-catalog.controller'); assert.equal((await new ProductCatalogController(db, detailsReader()).getProductDetails(f.product.productId)).availableStockQuantity, 0);
});
// UC18: một khoản PayPal chỉ được trả lại một lần, dù qua PayPal hay do Product Manager tự chuyển.
async function rejectedPayPalOrder(card) {
  const f = await fixture(), pm = await manager(), { cases, reviews, refunds } = reconciliation(f, card);
  const attempt = await f.sut.initiate(f.session, f.invoice.invoiceId, 'PAYPAL'); await f.sut.capture(f.session, f.invoice.invoiceId, attempt.providerOrderId, f.state());
  const { orderId } = (await f.sut.readStatus(f.invoice.invoiceId, f.session)).order; await reviews.reject(pm, orderId, 'Hết hàng thực tế');
  const paymentTransactionId = (await pool.query('SELECT "paymentTransactionId" FROM "PaymentTransaction" WHERE "invoiceId"=$1', [f.invoice.invoiceId])).rows[0].paymentTransactionId;
  const open = async () => (await cases.listCases(pm)).items.filter(c => c.invoiceId === f.invoice.invoiceId);
  const refund = async () => (await pool.query('SELECT "status" FROM "RefundTransaction" WHERE "paymentTransactionId"=$1', [paymentTransactionId])).rows[0].status;
  return { f, pm, cases, reviews, refunds, orderId, paymentTransactionId, open, refund };
}
const { InvalidPaymentException, ProviderAuthenticationException, PaymentOutcomeUnknownException } = require('../dist/payments/payment.exceptions');
test('PAY-19 a refund recorded as paid by hand is never sent to PayPal again', async () => {
  let calls = 0, paypalUp = false; const card = { refundCapture: async () => { calls++; if (!paypalUp) throw new ProviderAuthenticationException(); return { state: 'SUCCESS', providerRefundId: 'RF19' }; } };
  const s = await rejectedPayPalOrder(card); assert.equal(await s.refund(), 'FAILED'); assert.equal(calls, 1);
  const [found] = await s.open(); assert.ok(found.actions.includes('MANUAL_REFUND'));
  await s.cases.resolve(s.pm, found.caseId, 'MANUAL_REFUND', 'FT19'); paypalUp = true;
  const { OutboxDispatcher } = require('../dist/notifications/outbox'); const outbox = new OutboxDispatcher(db); outbox.register('PAYPAL_REFUND', e => s.refunds.retryRefund(Number(e.aggregateId)));
  await pool.query('UPDATE "OutboxEvent" SET "availableAt"=NOW() WHERE "eventType"=\'PAYPAL_REFUND\''); while (await outbox.runOnce(['PAYPAL_REFUND']));
  assert.equal(calls, 1, 'tác vụ nền đã hoàn tiền thêm lần nữa');
  assert.equal((await pool.query('SELECT "state" FROM "OutboxEvent" WHERE "dedupKey"=$1', ['refund:' + s.paymentTransactionId])).rows[0].state, 'SENT');
  await assert.rejects(() => s.refunds.retryRefundForOrder(s.pm, s.orderId), /đã được hoàn thủ công/); assert.equal(calls, 1);
  assert.equal((await s.f.sut.readStatus(s.f.invoice.invoiceId, s.f.session)).refundState, 'SUCCESS');
});
test('PAY-20 a refund with an unclear PayPal result cannot be recorded as paid by hand', async () => {
  let clear = false, error = new PaymentOutcomeUnknownException(); const card = { refundCapture: async () => { if (!clear) throw error; return { state: 'SUCCESS', providerRefundId: 'RF20' }; } };
  const s = await rejectedPayPalOrder(card); assert.equal(await s.refund(), 'UNKNOWN');
  const [found] = await s.open(); assert.deepEqual(found.actions, ['REFUND_PAYPAL', 'NO_ACTION']);
  await assert.rejects(() => s.cases.resolve(s.pm, found.caseId, 'MANUAL_REFUND', 'FT20'), /không còn phù hợp/);
  // Lần thử sau hỏng vì xác thực không có nghĩa là lệnh gửi trước đó đã thất bại.
  error = new ProviderAuthenticationException(); await assert.rejects(() => s.refunds.retryRefund(s.paymentTransactionId)); assert.equal(await s.refund(), 'UNKNOWN');
  clear = true; assert.equal((await s.cases.resolve(s.pm, found.caseId, 'REFUND_PAYPAL', '')).status, 'RESOLVED'); assert.equal(await s.refund(), 'SUCCESS');
});
test('PAY-21 recording a refund by hand closes every open case of the same payment', async () => {
  let error = new PaymentOutcomeUnknownException(); const s = await rejectedPayPalOrder({ refundCapture: async () => { throw error; } });
  error = new InvalidPaymentException(); await assert.rejects(() => s.refunds.retryRefund(s.paymentTransactionId)); assert.equal(await s.refund(), 'FAILED');
  const cases = await s.open(); assert.deepEqual(cases.map(c => c.reason).sort(), ['REFUND_FAILED', 'REFUND_UNKNOWN']);
  await s.cases.resolve(s.pm, cases[0].caseId, 'MANUAL_REFUND', 'FT21'); assert.equal((await s.open()).length, 0);
  await assert.rejects(() => s.cases.resolve(s.pm, cases[1].caseId, 'MANUAL_REFUND', 'FT21-2'), /đã được xử lý/);
});
test('PAY-22 a manager cannot record a manual refund while PayPal is processing the same refund', async () => {
  let mode = 'fail', release, started; const running = new Promise(r => { started = r; });
  const s = await rejectedPayPalOrder({ refundCapture: async () => { if (mode === 'fail') throw new ProviderAuthenticationException(); started(); await new Promise(r => { release = r; }); return { state: 'SUCCESS', providerRefundId: 'RF22' }; } });
  const [found] = await s.open(); mode = 'slow'; const retry = s.refunds.retryRefund(s.paymentTransactionId); await running;
  await assert.rejects(() => s.cases.resolve(s.pm, found.caseId, 'MANUAL_REFUND', 'FT22'), /không còn phù hợp/);
  release(); await retry; assert.equal(await s.refund(), 'SUCCESS'); assert.equal((await s.open()).length, 0);
});
test('PAY-23 failing to read an existing PayPal refund leaves its result unclear, not failed', async () => {
  const s = await rejectedPayPalOrder({ refundCapture: async () => ({ state: 'PENDING', providerRefundId: 'RF23' }), getRefundStatus: async () => { throw new ProviderAuthenticationException(); } });
  assert.equal(await s.refund(), 'PENDING'); await assert.rejects(() => s.refunds.retryRefund(s.paymentTransactionId)); assert.equal(await s.refund(), 'UNKNOWN');
  assert.ok((await s.open()).every(c => !c.actions.includes('MANUAL_REFUND')));
});
test('PAY-24 recording by hand and retrying through PayPal at the same moment never both succeed', async () => {
  for (let i = 0; i < 8; i++) {
    let paid = 0, up = false; const s = await rejectedPayPalOrder({ refundCapture: async () => { if (!up) throw new ProviderAuthenticationException(); paid++; return { state: 'SUCCESS', providerRefundId: 'RF24-' + i }; } });
    const [found] = await s.open(); up = true;
    const [manual] = await Promise.allSettled([s.cases.resolve(s.pm, found.caseId, 'MANUAL_REFUND', 'FT24'), s.refunds.retryRefund(s.paymentTransactionId)]);
    assert.equal(paid + (manual.status === 'fulfilled' ? 1 : 0), 1);
  }
});
