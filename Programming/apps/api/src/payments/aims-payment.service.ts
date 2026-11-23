import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { PoolClient } from 'pg';
import { Database } from '../database';
import { money } from '../money';
import { OrderFinalizer } from '../orders/order-finalizer';
import { PaymentApplication } from './payment-application';
import { usdQuote } from './currency';
import { InvalidPaymentException, PaymentConfigurationException, PaymentException, PaymentOutcomeUnknownException } from './payment.exceptions';
import { CardPaymentRequest, Gateway, PaymentRecordPort, VerifiedPayment } from './payment.types';
import { PAYMENT_PROVIDERS, PaymentProviders } from './providers';

const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const sameHash = (value: string, expected: string) => typeof value === 'string' && typeof expected === 'string' && expected.length === 64 && timingSafeEqual(Buffer.from(digest(value), 'hex'), Buffer.from(expected, 'hex'));
const numericAmount = (value: string, currency: string) => currency === 'USD' ? /^\d+\.\d{2}$/.test(value) ? BigInt(value.replace('.', '')) : -1n : /^\d+$/.test(value) ? BigInt(value) * 100n : -1n;

/** AIMS application service, outside both provider subsystems. Owns durable correlation, idempotency and state. */
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Common. Chia sẻ Invoice, InvoiceAccess, InvoiceItem, CheckoutSession, MediaProduct,
 *   StockReservation, PaymentAttempt, PaymentTransaction, Order và OutboxEvent với các luồng khác.
 * - Control. Gateway từ PaymentController/PaymentApplication chọn nhánh VietQR hoặc PayPal.
 *   PaymentException.uncertain ảnh hưởng giữ hay nhả reservation.
 * - Stamp. PaymentProviders gồm cả cấu hình và hai adapter. Một lần initiate chỉ dùng nhánh tương
 *   ứng. findPending trả cả PaymentAttempt dù VietQR chỉ đối chiếu một số trường.
 * - Data. Dùng request QR gồm reference, amount và content. CardPaymentRequest tạo đơn PayPal.
 *   VerifiedPayment cung cấp bằng chứng đối chiếu. Gọi OrderFinalizer với client và ba ID.
 *   money/usdQuote xử lý giá.
 * - External. Database.transaction và PoolClient thực thi khóa, savepoint và truy vấn PostgreSQL.
 *   Phân loại cấu hình, lỗi dữ liệu và kết quả không rõ bằng các lớp lỗi thanh toán.
 *
 * Cohesion - Sequential. Chuẩn bị attempt và giữ tồn, gọi adapter, ghi bằng chứng rồi chốt đơn. Các
 * bước dùng dữ liệu hoặc trạng thái đã được tạo từ bước trước.
 */
@Injectable()
export class AIMSPaymentService implements PaymentApplication, PaymentRecordPort {
  constructor(private readonly db: Database, @Inject(PAYMENT_PROVIDERS) private readonly providers: PaymentProviders, private readonly finalizer: OrderFinalizer) {}
  capabilities() {
    let quoteValid = false;
    try { usdQuote(100000, this.providers.config.quote); quoteValid = true; } catch { /* unavailable until an explicit valid quote exists */ }
    return {
      vietqr: { enabled: this.providers.config.qrEnabled, state: this.providers.config.qrEnabled ? 'CONFIGURED_UNVERIFIED' : 'MISSING_CONFIGURATION' },
      paypal: { enabled: this.providers.config.cardEnabled && quoteValid, state: !this.providers.config.cardEnabled ? 'MISSING_CONFIGURATION' : quoteValid ? 'CONFIGURED_UNVERIFIED' : 'MISSING_CURRENCY_QUOTE' },
    };
  }
  private async lockInvoice(client: PoolClient, session: string, invoiceId: number) {
    const shopping = (await client.query('SELECT * FROM "CheckoutSession" WHERE "sessionId"=$1 FOR UPDATE', [session])).rows[0];
    if (!shopping) throw new NotFoundException('Không tìm thấy phiên mua hàng.');
    const invoice = (await client.query(`SELECT i.*,a."cartVersion",a."sessionId" FROM "Invoice" i
      JOIN "InvoiceAccess" a USING ("invoiceId") WHERE i."invoiceId"=$1 AND a."sessionId"=$2 FOR UPDATE OF i`, [invoiceId, session])).rows[0];
    if (!invoice) throw new NotFoundException('Không tìm thấy hóa đơn trong phiên mua hàng.');
    return { invoice, shopping };
  }
  private publicAttempt(row: any) {
    return { state: row.state, paymentReference: row.paymentReference, gateway: row.gateway,
      providerOrderId: row.providerOrderId, approvalUrl: row.approvalUrl, qrCode: row.qrCode,
      qrReference: row.qrReference, content: row.content, bankAccount: row.bankAccount,
      amountVnd: money(row.amountVnd), providerAmount: row.currency === 'USD' ? Number(row.providerAmount).toFixed(2) : String(money(row.providerAmount)),
      currency: row.currency, quoteSource: row.quoteSource, vndPerUnit: row.vndPerUnit, quotedAt: row.quotedAt };
  }
  async initiate(session: string, invoiceId: number, gateway: Gateway = 'VIETQR') {
    if (!['VIETQR', 'PAYPAL'].includes(gateway)) throw new InvalidPaymentException();
    const cfg = this.providers.config;
    if (gateway === 'VIETQR' ? !cfg.qrEnabled : !cfg.cardEnabled) throw new PaymentConfigurationException();
    const stateToken = randomBytes(32).toString('hex');
    const prepared = await this.db.transaction(async client => {
      const { invoice, shopping } = await this.lockInvoice(client, session, invoiceId);
      if (invoice.status !== 'PENDING') throw new ConflictException('Hóa đơn không còn chờ thanh toán.');
      const previous = (await client.query('SELECT * FROM "PaymentAttempt" WHERE "invoiceId"=$1 AND "state" IN (\'INITIATING\',\'PENDING\',\'UNKNOWN\') ORDER BY "attemptId" DESC LIMIT 1 FOR UPDATE', [invoiceId])).rows[0];
      if (previous) {
        if (previous.gateway === gateway) return { row: previous, initiate: false };
        if (previous.state !== 'PENDING' || previous.captureState !== 'READY') throw new ConflictException('Kết quả thanh toán chưa xác định; cần xác nhận trước khi đổi phương thức.');
        await client.query('UPDATE "PaymentAttempt" SET "state"=\'SUPERSEDED\' WHERE "attemptId"=$1', [previous.attemptId]);
        await client.query('UPDATE "StockReservation" SET "state"=\'RELEASED\' WHERE "attemptId"=$1 AND "state"=\'HELD\'', [previous.attemptId]);
      }
      if (invoice.cartVersion === null || invoice.cartVersion !== shopping.cartVersion) throw new ConflictException('Giỏ hàng đã thay đổi; vui lòng tạo lại hóa đơn.');
      const items = (await client.query('SELECT * FROM "InvoiceItem" WHERE "invoiceId"=$1 ORDER BY "productId"', [invoiceId])).rows;
      if (!items.length || items.some(i => i.productId === null)) throw new InvalidPaymentException();
      const products = (await client.query('SELECT * FROM "MediaProduct" WHERE "productId"=ANY($1::int[]) ORDER BY "productId" FOR UPDATE', [items.map(i => i.productId)])).rows;
      const reserved = (await client.query('SELECT "productId",SUM("quantity")::int AS "held" FROM "StockReservation" WHERE "productId"=ANY($1::int[]) AND "state"=\'HELD\' GROUP BY "productId"', [items.map(i => i.productId)])).rows;
      for (const item of items) {
        const product = products.find(p => p.productId === item.productId), held = reserved.find(r => r.productId === item.productId)?.held ?? 0;
        if (!product || product.status !== 'AVAILABLE' || product.stockQuantity - held < item.quantity) throw new ConflictException('Tồn kho không đủ để giữ chỗ thanh toán.');
      }
      const amount = money(invoice.totalAmount);
      const quote = gateway === 'PAYPAL' ? usdQuote(amount, cfg.quote) : { providerAmount: String(amount), vndPerUnit: '1', source: 'VND_IDENTITY', quotedAt: new Date().toISOString(), expiresAt: null };
      const row = (await client.query(`INSERT INTO "PaymentAttempt" ("invoiceId","paymentReference","gateway","environment","merchantAccount","amountVnd","providerAmount","currency","vndPerUnit","quoteSource","quotedAt","quoteExpiresAt","createRequestId","captureRequestId","returnStateHash")
        VALUES ($1,$2,$3,'SANDBOX',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
      [invoiceId, randomBytes(6).toString('hex'), gateway, gateway === 'VIETQR' ? cfg.bankAccount : cfg.merchantId, amount, quote.providerAmount, gateway === 'VIETQR' ? 'VND' : 'USD', quote.vndPerUnit, quote.source, quote.quotedAt, quote.expiresAt, randomUUID(), randomUUID(), gateway === 'PAYPAL' ? digest(stateToken) : null])).rows[0];
      for (const item of items) await client.query('INSERT INTO "StockReservation" ("attemptId","productId","productIdSnapshot","quantity") VALUES ($1,$2,$2,$3)', [row.attemptId, item.productId, item.quantity]);
      return { row, initiate: true };
    });
    if (!prepared.initiate) return this.publicAttempt(prepared.row);
    const attempt = prepared.row;
    try {
      const result = gateway === 'VIETQR'
        ? await this.providers.qr.generateQRCode({ paymentReference: attempt.paymentReference, amountVnd: money(attempt.amountVnd), content: attempt.paymentReference })
        : await this.providers.card.createPayment(this.cardRequest(attempt, stateToken));
      const saved = await this.db.transaction(async client => {
        await this.lockInvoice(client, session, invoiceId);
        if ('qrCode' in result) return (await client.query('UPDATE "PaymentAttempt" SET "state"=\'PENDING\',"qrCode"=$2,"qrReference"=$3,"bankAccount"=$4,"content"=$5 WHERE "attemptId"=$1 AND "state"=\'INITIATING\' RETURNING *', [attempt.attemptId, result.qrCode, result.qrReference, result.bankAccount, result.content])).rows[0];
        return (await client.query('UPDATE "PaymentAttempt" SET "state"=\'PENDING\',"providerOrderId"=$2,"approvalUrl"=$3 WHERE "attemptId"=$1 AND "state"=\'INITIATING\' RETURNING *', [attempt.attemptId, result.providerOrderId, result.approvalUrl])).rows[0];
      });
      if (!saved) throw new PaymentOutcomeUnknownException();
      return this.publicAttempt(saved);
    } catch (error) {
      await this.failAttempt(session, invoiceId, attempt.attemptId, error);
      throw error instanceof PaymentException ? error : new PaymentOutcomeUnknownException();
    }
  }
  private cardRequest(attempt: any, returnState = ''): CardPaymentRequest {
    return { paymentReference: attempt.paymentReference, amount: { value: Number(attempt.providerAmount).toFixed(2), currency: 'USD' }, requestId: attempt.createRequestId, returnState, invoiceId: attempt.invoiceId };
  }
  private async failAttempt(session: string, invoiceId: number, attemptId: number, error: unknown) {
    const uncertain = !(error instanceof PaymentException) || error.uncertain;
    await this.db.transaction(async client => {
      await this.lockInvoice(client, session, invoiceId);
      const row = (await client.query('UPDATE "PaymentAttempt" SET "state"=$2,"captureState"=CASE WHEN "captureState"=\'IN_PROGRESS\' THEN \'UNKNOWN\' ELSE "captureState" END WHERE "attemptId"=$1 AND "state"<>\'SUCCESS\' RETURNING *', [attemptId, uncertain ? 'UNKNOWN' : 'FAILED'])).rows[0];
      if (error instanceof PaymentOutcomeUnknownException && error.financialEvidence) await this.reconciliation(client, attemptId, error.financialEvidence, 'UNVERIFIED_PROVIDER_RESPONSE');
      if (row && !uncertain) await client.query('UPDATE "StockReservation" SET "state"=\'RELEASED\' WHERE "attemptId"=$1 AND "state"=\'HELD\'', [attemptId]);
    });
  }
  async capture(session: string, invoiceId: number, providerOrderId: string, returnState: string) {
    const prepared = await this.db.transaction(async client => {
      await this.lockInvoice(client, session, invoiceId);
      const attempt = (await client.query('SELECT * FROM "PaymentAttempt" WHERE "invoiceId"=$1 AND "gateway"=\'PAYPAL\' ORDER BY "attemptId" DESC LIMIT 1 FOR UPDATE', [invoiceId])).rows[0];
      if (!attempt || attempt.providerOrderId !== providerOrderId || !sameHash(returnState, attempt.returnStateHash)) throw new InvalidPaymentException();
      const inProgress = attempt.captureState === 'IN_PROGRESS';
      const leaseLive = inProgress && attempt.captureStartedAt && Date.now() - new Date(attempt.captureStartedAt).getTime() < 60_000;
      if (attempt.state === 'SUCCESS' || leaseLive) return { attempt, action: 'NONE' };
      if (!['PENDING', 'UNKNOWN'].includes(attempt.state)) throw new InvalidPaymentException();
      await client.query('UPDATE "PaymentAttempt" SET "captureState"=\'IN_PROGRESS\',"captureStartedAt"=NOW() WHERE "attemptId"=$1', [attempt.attemptId]);
      return { attempt, action: inProgress || attempt.captureState === 'UNKNOWN' ? 'READ' : 'CAPTURE' };
    });
    if (prepared.action === 'NONE') return this.readStatus(invoiceId, session);
    const attempt = prepared.attempt;
    try {
      const expected = this.cardRequest(attempt);
      const verified = prepared.action === 'READ'
        ? await (this.providers.card.readPayment?.(providerOrderId, expected) ?? Promise.reject(new PaymentOutcomeUnknownException()))
        : await this.providers.card.capturePayment(providerOrderId, expected, attempt.captureRequestId);
      await this.recordSuccessIfNew(verified);
      return this.readStatus(invoiceId, session);
    } catch (error) {
      const failure = prepared.action === 'READ' && !(error instanceof PaymentOutcomeUnknownException) ? new PaymentOutcomeUnknownException() : error;
      await this.failAttempt(session, invoiceId, attempt.attemptId, failure);
      throw failure instanceof PaymentException ? failure : new PaymentOutcomeUnknownException();
    }
  }
  async findPending(paymentReference: string) {
    const row = (await this.db.pool.query('SELECT * FROM "PaymentAttempt" WHERE "paymentReference"=$1 AND "environment"=\'SANDBOX\'', [paymentReference])).rows[0];
    return row ? { ...row, amountVnd: money(row.amountVnd) } : null;
  }
  private async reconciliation(client: PoolClient, attemptId: number | null, payment: unknown, reason: string) {
    const serialized = JSON.stringify(payment);
    await client.query(`INSERT INTO "ReconciliationCase" ("attemptId","evidenceKey","reason","financialEvidence") VALUES ($1,$2,$3,$4) ON CONFLICT ("evidenceKey") DO NOTHING`, [attemptId, reason + ':' + digest(serialized), reason, payment]);
  }
  async recordRejected(payload: unknown, reason: string) {
    await this.db.transaction(client => this.reconciliation(client, null, payload, reason));
  }
  async recordSuccessIfNew(payment: VerifiedPayment): Promise<{ outcome: 'RECORDED' | 'ALREADY_RECORDED' | 'REJECTED'; receipt: string }> {
    const context = (await this.db.pool.query('SELECT a.*,i."sessionId" FROM "PaymentAttempt" a JOIN "InvoiceAccess" i USING ("invoiceId") WHERE a."paymentReference"=$1', [payment.paymentReference])).rows[0];
    if (!context) { await this.recordRejected(payment, 'UNKNOWN_REFERENCE'); return { outcome: 'REJECTED', receipt: payment.providerTransactionId }; }
    return this.db.transaction(async client => {
      const { invoice } = await this.lockInvoice(client, context.sessionId, context.invoiceId);
      const attempt = (await client.query('SELECT * FROM "PaymentAttempt" WHERE "attemptId"=$1 FOR UPDATE', [context.attemptId])).rows[0];
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`payment:${payment.gateway}:${attempt.environment}:${attempt.merchantAccount}:${payment.providerTransactionId}`]);
      const previous = (await client.query('SELECT * FROM "PaymentTransaction" WHERE "invoiceId"=$1 OR ("gateway"=$2 AND "environment"=$3 AND "merchantAccount"=$4 AND "providerTransactionId"=$5)', [attempt.invoiceId, payment.gateway, attempt.environment, attempt.merchantAccount, payment.providerTransactionId])).rows[0];
      if (previous) {
        const duplicate = previous.attemptId === attempt.attemptId && previous.providerTransactionId === payment.providerTransactionId && previous.gateway === payment.gateway && previous.currency === payment.currency
          && numericAmount(payment.amount, payment.currency) === numericAmount(Number(previous.providerAmount).toFixed(2), 'USD')
          && previous.content === payment.content && new Date(previous.transactionDateTime).getTime() === Date.parse(payment.transactionDateTime)
          && (previous.referenceNumber ?? undefined) === payment.referenceNumber && (previous.captureId ?? undefined) === payment.captureId && (previous.providerOrderId ?? undefined) === payment.providerOrderId;
        if (duplicate) return { outcome: 'ALREADY_RECORDED', receipt: previous.providerTransactionId };
        await this.reconciliation(client, attempt.attemptId, payment, 'CONFLICTING_PAYMENT');
        return { outcome: 'REJECTED', receipt: payment.providerTransactionId };
      }
      const matching = payment.gateway === attempt.gateway && payment.currency === attempt.currency
        && numericAmount(payment.amount, payment.currency) === numericAmount(Number(attempt.providerAmount).toFixed(2), 'USD')
        && typeof payment.providerTransactionId === 'string' && payment.providerTransactionId.length > 0 && payment.providerTransactionId.length <= 100
        && Number.isFinite(Date.parse(payment.transactionDateTime))
        && (payment.gateway === 'VIETQR' ? payment.content === attempt.content : payment.providerOrderId === attempt.providerOrderId && payment.captureId === payment.providerTransactionId);
      if (!matching || invoice.status !== 'PENDING' || !['PENDING', 'UNKNOWN'].includes(attempt.state)) {
        await this.reconciliation(client, attempt.attemptId, payment, 'INVALID_OR_LATE_PAYMENT');
        return { outcome: 'REJECTED', receipt: payment.providerTransactionId };
      }
      await client.query(`INSERT INTO "PaymentTransaction" ("attemptId","invoiceId","gateway","environment","merchantAccount","providerTransactionId","providerOrderId","captureId","referenceNumber","content","amount","providerAmount","currency","transactionDateTime")
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`, [attempt.attemptId, attempt.invoiceId, attempt.gateway, attempt.environment, attempt.merchantAccount, payment.providerTransactionId, payment.providerOrderId ?? null, payment.captureId ?? null, payment.referenceNumber ?? null, payment.content, attempt.amountVnd, attempt.providerAmount, attempt.currency, payment.transactionDateTime]);
      await client.query('UPDATE "PaymentAttempt" SET "state"=\'SUCCESS\',"captureState"=\'COMPLETED\' WHERE "attemptId"=$1', [attempt.attemptId]);
      await client.query('SAVEPOINT order_finalization');
      try {
        await this.finalizer.finalizePayment(client, { invoiceId: attempt.invoiceId, attemptId: attempt.attemptId, sessionId: context.sessionId });
        await client.query('RELEASE SAVEPOINT order_finalization');
      } catch {
        await client.query('ROLLBACK TO SAVEPOINT order_finalization');
        await client.query('UPDATE "Invoice" SET "status"=\'PAID\',"finalizationState"=\'NEEDS_REVIEW\' WHERE "invoiceId"=$1', [attempt.invoiceId]);
        await this.reconciliation(client, attempt.attemptId, payment, 'FINALIZATION_FAILED');
      }
      return { outcome: 'RECORDED', receipt: payment.providerTransactionId };
    });
  }
  async readStatus(invoiceId: number, sessionId: string) {
    const invoice = (await this.db.pool.query('SELECT i.* FROM "Invoice" i JOIN "InvoiceAccess" a USING ("invoiceId") WHERE i."invoiceId"=$1 AND a."sessionId"=$2', [invoiceId, sessionId])).rows[0];
    if (!invoice) throw new NotFoundException('Không tìm thấy hóa đơn trong phiên mua hàng.');
    const attempt = (await this.db.pool.query('SELECT * FROM "PaymentAttempt" WHERE "invoiceId"=$1 ORDER BY "attemptId" DESC LIMIT 1', [invoiceId])).rows[0];
    const transaction = (await this.db.pool.query('SELECT "providerTransactionId","content","transactionDateTime" FROM "PaymentTransaction" WHERE "invoiceId"=$1', [invoiceId])).rows[0];
    const order = (await this.db.pool.query('SELECT "orderId","status" FROM "Order" WHERE "invoiceId"=$1', [invoiceId])).rows[0];
    const email = (await this.db.pool.query('SELECT "state" FROM "OutboxEvent" WHERE "dedupKey"=$1', ['invoice-email:' + invoiceId])).rows[0];
    return { state: attempt?.state ?? 'PENDING', invoiceStatus: invoice.status, finalizationState: invoice.finalizationState,
      attempt: attempt ? this.publicAttempt(attempt) : null, transaction: transaction ?? null, order: order ?? null, emailState: email?.state ?? 'NOT_QUEUED' };
  }
}
