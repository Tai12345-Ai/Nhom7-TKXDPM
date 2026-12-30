import { Inject, Injectable } from '@nestjs/common';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { Database, Queryable } from '../infrastructure/database';
import { money } from '../entities/money';
import { InsufficientStockException, InvalidOrderStateException, ResourceNotFoundException } from '../exceptions/aims.exceptions';
import { enqueueOutboxEvent } from '../notifications/outbox-events';
import { InvalidPaymentException, PaymentException, PaymentOutcomeUnknownException } from './payment.exceptions';
import { IOrderFinalizer, ORDER_FINALIZER } from './payment.ports';
import { CardPaymentSession, Gateway, IPaymentRecordPort, PAID_AMOUNT_CASE_REASONS, PAYMENT_ENVIRONMENT, PendingPayment, QRCode, RecordResult, VerifiedPayment } from './payment.types';

export const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const sameHash = (value: string, expected: string) => typeof value === 'string' && typeof expected === 'string' && expected.length === 64 && timingSafeEqual(Buffer.from(digest(value), 'hex'), Buffer.from(expected, 'hex'));
const numericAmount = (value: string, currency: string) => currency === 'USD' ? /^\d+\.\d{2}$/.test(value) ? BigInt(value.replace('.', '')) : -1n : /^\d+$/.test(value) ? BigInt(value) * 100n : -1n;
const CAPTURE_LEASE_MS = 60_000;
/** Gọi cổng lâu nhất khoảng một phút; INITIATING lâu hơn nghĩa là tiến trình đã dừng giữa chừng. */
const INITIATING_LIMIT_MS = 120_000;

/** Provider amount and the disclosed conversion persisted with the attempt before any provider call. */
export interface ProviderQuote { providerAmount: string; vndPerUnit: string; source: string; quotedAt: string; expiresAt: string | null }
export interface PendingPaymentRequest {
  sessionId: string; invoiceId: number; gateway: Gateway; merchantAccount: string;
  currency: 'VND' | 'USD'; quote: (amountVnd: number) => ProviderQuote; returnStateHash: string | null;
}
export type CaptureAction = 'NONE' | 'CAPTURE' | 'READ';

/** Customer-visible projection of a PaymentAttempt row (no hashes, request ids or merchant data). */
export function toPublicAttempt(row: any) {
  return { state: row.state, paymentReference: row.paymentReference, gateway: row.gateway,
    providerOrderId: row.providerOrderId, approvalUrl: row.approvalUrl, qrCode: row.qrCode,
    qrReference: row.qrReference, content: row.content, bankAccount: row.bankAccount, holdExpiresAt: row.holdExpiresAt,
    holdSecondsLeft: row.holdExpiresAt ? Math.max(0, Math.ceil((new Date(row.holdExpiresAt).getTime() - Date.now()) / 1000)) : null,
    amountVnd: money(row.amountVnd), providerAmount: row.currency === 'USD' ? Number(row.providerAmount).toFixed(2) : String(money(row.providerAmount)),
    currency: row.currency, quoteSource: row.quoteSource, vndPerUnit: row.vndPerUnit, quotedAt: row.quotedAt };
}

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. registerPending nhận PendingPaymentRequest (mọi trường đều dùng); markPending/markFailed
 *   nhận id và kết quả cổng; recordSuccessIfNew nhận VerifiedPayment. Phép quy đổi tiền được truyền
 *   vào dưới dạng hàm quote (strategy) nên lớp này không rẽ nhánh theo cổng để tính tiền.
 * - DI. Phụ thuộc interface IOrderFinalizer (không phụ thuộc PlaceOrderController). Không còn phụ
 *   thuộc PAYMENT_PROVIDERS: việc gọi VietQR/PayPal đã chuyển sang PayOrderController.
 * - Common. Bảng PaymentAttempt/PaymentTransaction/StockReservation/ReconciliationCase theo schema.
 * - External. Database, node:crypto.
 *
 * Cohesion - Communicational. Mọi operation đọc/ghi cùng bản ghi PaymentAttempt và bằng chứng thanh
 * toán của một hóa đơn (IPaymentRecordPort trong thiết kế: registerPending, findPending, markState,
 * recordSuccessIfNew, readStatus). Trước đây lớp còn điều phối gọi cổng (sequential + logical).
 */
/**
 * Lab 12 - Design Principles (SOLID) · PIC: Dương Thanh Minh, Trần Hoài Nam (UC09), Ngô Vũ Minh (UC10)
 *
 * [SRP-02] VI PHẠM. Ngoài vòng đời PaymentAttempt, lớp còn: giữ/nhả tồn kho (ensureStock, releaseReservation,
 *   INSERT StockReservation), ghi hồ sơ đối soát (reconciliation), so khớp bằng chứng theo từng cổng
 *   (isSameEvidence, matchesAttempt) và dựng màn hình trạng thái đọc cả Order, OutboxEvent (readStatus).
 *   Ảnh hưởng: khoảng 270 dòng, đổi chính sách giữ tồn hay hiển thị email cũng chạm vào lớp ghi nhận tiền.
 *   → Cải tiến: StockReservationService, ReconciliationRecorder, PaymentEvidenceVerifier, PaymentStatusQuery.
 * [OCP-01] VI PHẠM. Rẽ nhánh theo cổng: reopenLateTransfer (chỉ VIETQR), markPending
 *   ('qrCode' in session), matchesAttempt (VIETQR ? content : providerOrderId), numericAmount (USD).
 *   Thêm cổng mới (ví dụ MoMo) phải sửa các nhánh này. → Cải tiến: GatewayPolicy theo cổng
 *   {attemptColumns(session), matches(attempt, evidence), isExpired(attempt)} đăng ký trong registry.
 * [LSP] Không có kế thừa; hiện thực IPaymentRecordPort đúng hợp đồng idempotent.
 * [ISP-04] VI PHẠM. 9 operation public cho 4 nhóm client (PayOrderController, VietQRCallbackService,
 *   VietQRPaymentService, PaymentReconciliationJob); các client phải dùng Pick<...> để tự thu hẹp.
 *   → Cải tiến: IPaymentAttemptLifecycle, IPendingPaymentLookup, IPaymentEvidenceRecorder, IPaymentStatusReader.
 * [DIP-01] VI PHẠM. Phụ thuộc Database và SQL trên 8 bảng. Điểm đạt: chốt đơn qua IOrderFinalizer.
 */
@Injectable()
export class AIMSPaymentService implements IPaymentRecordPort {
  constructor(private readonly db: Database, @Inject(ORDER_FINALIZER) private readonly finalizer: IOrderFinalizer) {}

  private async lockInvoice(client: Queryable, sessionId: string, invoiceId: number) {
    const shopping = (await client.query('SELECT * FROM "CheckoutSession" WHERE "sessionId"=$1 FOR UPDATE', [sessionId])).rows[0];
    if (!shopping) throw new ResourceNotFoundException('Không tìm thấy phiên mua hàng.');
    const invoice = (await client.query(`SELECT i.*,a."cartVersion",a."sessionId" FROM "Invoice" i
      JOIN "InvoiceAccess" a USING ("invoiceId") WHERE i."invoiceId"=$1 AND a."sessionId"=$2 FOR UPDATE OF i`, [invoiceId, sessionId])).rows[0];
    if (!invoice) throw new ResourceNotFoundException('Không tìm thấy hóa đơn trong phiên mua hàng.');
    return { invoice, shopping };
  }

  /**
   * Reuses the active attempt of the same gateway, or supersedes a READY attempt of the other gateway,
   * then reserves stock and creates a new INITIATING attempt. isNew=false means no provider call is needed.
   */
  async registerPending(request: PendingPaymentRequest): Promise<{ attempt: any; isNew: boolean }> {
    const { sessionId, invoiceId, gateway } = request;
    return this.db.transaction(async client => {
      const { invoice, shopping } = await this.lockInvoice(client, sessionId, invoiceId);
      if (invoice.status !== 'PENDING') throw new InvalidOrderStateException('Hóa đơn không còn chờ thanh toán.');
      const previous = (await client.query('SELECT * FROM "PaymentAttempt" WHERE "invoiceId"=$1 AND "state" IN (\'INITIATING\',\'PENDING\',\'UNKNOWN\') ORDER BY "attemptId" DESC LIMIT 1 FOR UPDATE', [invoiceId])).rows[0];
      if (previous) {
        if (this.isExpired(previous)) {
          await client.query('UPDATE "PaymentAttempt" SET "state"=\'EXPIRED\' WHERE "attemptId"=$1', [previous.attemptId]);
          await this.releaseReservation(client, previous.attemptId);
        } else {
          if (previous.gateway === gateway) return { attempt: previous, isNew: false };
          if (previous.state !== 'PENDING' || previous.captureState !== 'READY') throw new InvalidOrderStateException('Kết quả thanh toán chưa xác định; cần xác nhận trước khi đổi phương thức.');
          await client.query('UPDATE "PaymentAttempt" SET "state"=\'SUPERSEDED\' WHERE "attemptId"=$1', [previous.attemptId]);
          await this.releaseReservation(client, previous.attemptId);
        }
      }
      if (invoice.cartVersion === null || invoice.cartVersion !== shopping.cartVersion) throw new InvalidOrderStateException('Giỏ hàng đã thay đổi; vui lòng tạo lại hóa đơn.');
      const items = (await client.query('SELECT * FROM "InvoiceItem" WHERE "invoiceId"=$1 ORDER BY "productId"', [invoiceId])).rows;
      if (!items.length || items.some(i => i.productId === null)) throw new InvalidPaymentException();
      await this.ensureStock(client, items);
      const amountVnd = money(invoice.totalAmount), quote = request.quote(amountVnd);
      const attempt = (await client.query(`INSERT INTO "PaymentAttempt" ("invoiceId","paymentReference","gateway","environment","merchantAccount","amountVnd","providerAmount","currency","vndPerUnit","quoteSource","quotedAt","quoteExpiresAt","createRequestId","captureRequestId","returnStateHash")
        VALUES ($1,$2,$3,$15,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
      [invoiceId, randomBytes(6).toString('hex').toUpperCase(), gateway, request.merchantAccount, amountVnd, quote.providerAmount, request.currency, quote.vndPerUnit, quote.source, quote.quotedAt, quote.expiresAt, randomUUID(), randomUUID(), request.returnStateHash, PAYMENT_ENVIRONMENT])).rows[0];
      for (const item of items) await client.query('INSERT INTO "StockReservation" ("attemptId","productId","productIdSnapshot","quantity") VALUES ($1,$2,$2,$3)', [attempt.attemptId, item.productId, item.quantity]);
      return { attempt, isNew: true };
    });
  }

  /**
   * Chỉ lượt chưa thu tiền (READY) mới hết hạn: quá hạn giữ hàng, quá hạn tỷ giá (cổng có tỷ giá), hoặc tạo dở dang.
   * Lab 12 [OCP-01]: hạn tỷ giá là dữ liệu của lượt thanh toán nên không còn rẽ nhánh theo cổng ở đây.
   */
  private isExpired(attempt: any): boolean {
    if (attempt.captureState !== 'READY' || !['INITIATING', 'PENDING'].includes(attempt.state)) return false;
    const past = (value: unknown, after = 0) => Boolean(value) && new Date(value as string).getTime() + after <= Date.now();
    return past(attempt.holdExpiresAt) || past(attempt.quoteExpiresAt) || (attempt.state === 'INITIATING' && past(attempt.createdAt, INITIATING_LIMIT_MS));
  }

  // Lab 12 [SRP-02]: kiểm tra/giữ tồn kho không thuộc trách nhiệm ghi nhận thanh toán → StockReservationService.
  private async ensureStock(client: Queryable, items: { productId: number; quantity: number }[]) {
    const ids = items.map(i => i.productId);
    const products = (await client.query('SELECT * FROM "MediaProduct" WHERE "productId"=ANY($1::int[]) ORDER BY "productId" FOR UPDATE', [ids])).rows;
    const reserved = (await client.query('SELECT "productId",SUM("quantity")::int AS "held" FROM "StockReservation" WHERE "productId"=ANY($1::int[]) AND "state"=\'HELD\' GROUP BY "productId"', [ids])).rows;
    for (const item of items) {
      const product = products.find(p => p.productId === item.productId), held = reserved.find(r => r.productId === item.productId)?.held ?? 0;
      if (!product || product.status !== 'AVAILABLE' || product.stockQuantity - held < item.quantity) throw new InsufficientStockException('Tồn kho không đủ để giữ chỗ thanh toán.');
    }
  }

  private releaseReservation(client: Queryable, attemptId: number) {
    return client.query('UPDATE "StockReservation" SET "state"=\'RELEASED\' WHERE "attemptId"=$1 AND "state"=\'HELD\'', [attemptId]);
  }

  /** markState(PENDING): stores the provider session (QR data or PayPal approval link). Returns null if the attempt moved on. */
  async markPending(sessionId: string, invoiceId: number, attemptId: number, session: QRCode | CardPaymentSession) {
    return this.db.transaction(async client => {
      await this.lockInvoice(client, sessionId, invoiceId);
      // Lab 12 [OCP-01]: phân biệt cổng bằng kiểu phiên; cổng mới phải thêm nhánh.
      if ('qrCode' in session) return (await client.query('UPDATE "PaymentAttempt" SET "state"=\'PENDING\',"qrCode"=$2,"qrReference"=$3,"bankAccount"=$4,"content"=$5 WHERE "attemptId"=$1 AND "state"=\'INITIATING\' RETURNING *', [attemptId, session.qrCode, session.qrReference, session.bankAccount, session.content])).rows[0] ?? null;
      return (await client.query('UPDATE "PaymentAttempt" SET "state"=\'PENDING\',"providerOrderId"=$2,"approvalUrl"=$3 WHERE "attemptId"=$1 AND "state"=\'INITIATING\' RETURNING *', [attemptId, session.providerOrderId, session.approvalUrl])).rows[0] ?? null;
    });
  }

  /** markState(FAILED | UNKNOWN): a known failure releases held stock; an uncertain one keeps it for reconciliation. */
  async markFailed(sessionId: string, invoiceId: number, attemptId: number, error: unknown) {
    const uncertain = !(error instanceof PaymentException) || error.uncertain;
    // INITIATING: khách chưa nhận mã QR/đường dẫn duyệt nên không thể đã trả tiền → FAILED, kể cả khi cổng không trả lời.
    await this.db.transaction(async client => {
      await this.lockInvoice(client, sessionId, invoiceId);
      const row = (await client.query('UPDATE "PaymentAttempt" SET "state"=CASE WHEN "state"=\'INITIATING\' THEN \'FAILED\' ELSE $2 END,"captureState"=CASE WHEN "captureState"=\'IN_PROGRESS\' THEN \'UNKNOWN\' ELSE "captureState" END WHERE "attemptId"=$1 AND "state" IN (\'INITIATING\',\'PENDING\',\'UNKNOWN\') RETURNING *', [attemptId, uncertain ? 'UNKNOWN' : 'FAILED'])).rows[0];
      if (error instanceof PaymentOutcomeUnknownException && error.financialEvidence) await this.reconciliation(client, attemptId, error.financialEvidence, 'UNVERIFIED_PROVIDER_RESPONSE');
      if (row?.state === 'FAILED') { await this.releaseReservation(client, attemptId); await this.closeUnclearCases(client, attemptId); }
    });
  }

  /** Cancels an uncaptured PENDING attempt of the given gateway (captureState=READY) and releases its stock hold. */
  async cancelPendingAttempt(sessionId: string, invoiceId: number, gateway: Gateway = 'PAYPAL'): Promise<{ cancelled: boolean }> {
    return this.db.transaction(async client => {
      await this.lockInvoice(client, sessionId, invoiceId);
      const attempt = (await client.query(`UPDATE "PaymentAttempt"
        SET "state"='FAILED'
        WHERE "attemptId"=(
          SELECT "attemptId" FROM "PaymentAttempt"
          WHERE "invoiceId"=$1 AND "gateway"=$2 AND "state"='PENDING' AND "captureState"='READY'
          ORDER BY "attemptId" DESC LIMIT 1 FOR UPDATE
        )
        RETURNING "attemptId"`, [invoiceId, gateway])).rows[0];
      if (!attempt) return { cancelled: false };
      await this.releaseReservation(client, attempt.attemptId);
      return { cancelled: true };
    });
  }

  /**
   * Verifies the PayPal return (order id + one-time state) and takes a short capture lease. READ means a
   * previous capture may have happened, so only a reconciliation (idempotent by capture request id) is allowed.
   */
  async beginCapture(sessionId: string, invoiceId: number, providerOrderId: string, returnState: string): Promise<{ attempt: any; action: CaptureAction }> {
    return this.db.transaction(async client => {
      await this.lockInvoice(client, sessionId, invoiceId);
      const attempt = (await client.query('SELECT * FROM "PaymentAttempt" WHERE "invoiceId"=$1 AND "gateway"=\'PAYPAL\' ORDER BY "attemptId" DESC LIMIT 1 FOR UPDATE', [invoiceId])).rows[0];
      if (!attempt || attempt.providerOrderId !== providerOrderId || !sameHash(returnState, attempt.returnStateHash)) throw new InvalidPaymentException();
      const inProgress = attempt.captureState === 'IN_PROGRESS';
      const leaseLive = inProgress && attempt.captureStartedAt && Date.now() - new Date(attempt.captureStartedAt).getTime() < CAPTURE_LEASE_MS;
      if (attempt.state === 'SUCCESS' || leaseLive) return { attempt, action: 'NONE' as const };
      if (!['PENDING', 'UNKNOWN'].includes(attempt.state)) throw new InvalidOrderStateException('Giao dịch PayPal này đã hết hạn giữ hàng hoặc đã được hủy. Bạn chưa bị trừ tiền; hãy thanh toán lại từ hóa đơn.');
      await client.query('UPDATE "PaymentAttempt" SET "captureState"=\'IN_PROGRESS\',"captureStartedAt"=NOW() WHERE "attemptId"=$1', [attempt.attemptId]);
      return { attempt, action: inProgress || attempt.captureState === 'UNKNOWN' ? 'READ' as const : 'CAPTURE' as const };
    });
  }

  async findPending(paymentReference: string): Promise<PendingPayment | null> {
    const row = (await this.db.query('SELECT * FROM "PaymentAttempt" WHERE "paymentReference"=$1 AND "environment"=$2', [paymentReference, PAYMENT_ENVIRONMENT])).rows[0];
    return row ? { ...row, amountVnd: money(row.amountVnd) } : null;
  }

  private async reconciliation(client: Queryable, attemptId: number | null, payment: unknown, reason: string) {
    const serialized = JSON.stringify(payment);
    await client.query(`INSERT INTO "ReconciliationCase" ("attemptId","evidenceKey","reason","financialEvidence") VALUES ($1,$2,$3,$4) ON CONFLICT ("evidenceKey") DO NOTHING`, [attemptId, reason + ':' + digest(serialized), reason, payment]);
  }

  /** Quá 24 giờ PayPal vẫn chưa cho kết quả rõ ràng: giao Product Manager, mỗi lượt thanh toán một hồ sơ. */
  async recordUnresolved(attemptId: number) {
    await this.db.transaction(client => this.reconciliation(client, attemptId, { attemptId }, 'UNRESOLVED_CAPTURE'));
  }

  /** Khi cổng đã trả lời rõ ràng thì hồ sơ "chưa rõ kết quả" của lượt đó tự khép lại. */
  private closeUnclearCases(client: Queryable, attemptId: number) {
    return client.query(`UPDATE "ReconciliationCase" SET "status"='RESOLVED',"resolution"='NO_ACTION',"resolutionNote"='Cổng thanh toán đã xác nhận kết quả.',"resolvedAt"=NOW()
      WHERE "attemptId"=$1 AND "status"='OPEN' AND "reason"='UNRESOLVED_CAPTURE'`, [attemptId]);
  }

  async recordRejected(payload: unknown, reason: string) {
    await this.db.transaction(client => this.reconciliation(client, null, payload, reason));
  }

  async recordSuccessIfNew(payment: VerifiedPayment): Promise<RecordResult> {
    const context = (await this.db.query('SELECT a.*,i."sessionId" FROM "PaymentAttempt" a JOIN "InvoiceAccess" i USING ("invoiceId") WHERE a."paymentReference"=$1', [payment.paymentReference])).rows[0];
    if (!context) { await this.recordRejected(payment, 'UNKNOWN_REFERENCE'); return { outcome: 'REJECTED', receipt: payment.providerTransactionId }; }
    return this.db.transaction(async client => {
      const { invoice } = await this.lockInvoice(client, context.sessionId, context.invoiceId);
      const attempt = (await client.query('SELECT * FROM "PaymentAttempt" WHERE "attemptId"=$1 FOR UPDATE', [context.attemptId])).rows[0];
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`payment:${payment.gateway}:${attempt.environment}:${attempt.merchantAccount}:${payment.providerTransactionId}`]);
      const previous = (await client.query('SELECT * FROM "PaymentTransaction" WHERE "invoiceId"=$1 OR ("gateway"=$2 AND "environment"=$3 AND "merchantAccount"=$4 AND "providerTransactionId"=$5)', [attempt.invoiceId, payment.gateway, attempt.environment, attempt.merchantAccount, payment.providerTransactionId])).rows[0];
      if (previous) {
        if (this.isSameEvidence(previous, attempt, payment)) return { outcome: 'ALREADY_RECORDED' as const, receipt: previous.providerTransactionId };
        await this.reconciliation(client, attempt.attemptId, payment, 'CONFLICTING_PAYMENT');
        return { outcome: 'REJECTED' as const, receipt: payment.providerTransactionId };
      }
      if (!this.matchesAttempt(attempt, payment) || invoice.status !== 'PENDING' || !(['PENDING', 'UNKNOWN'].includes(attempt.state) || await this.reopenLateTransfer(client, attempt))) {
        await this.reconciliation(client, attempt.attemptId, payment, 'INVALID_OR_LATE_PAYMENT');
        return { outcome: 'REJECTED' as const, receipt: payment.providerTransactionId };
      }
      await client.query(`INSERT INTO "PaymentTransaction" ("attemptId","invoiceId","gateway","environment","merchantAccount","providerTransactionId","providerOrderId","captureId","referenceNumber","content","amount","providerAmount","currency","transactionDateTime")
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`, [attempt.attemptId, attempt.invoiceId, attempt.gateway, attempt.environment, attempt.merchantAccount, payment.providerTransactionId, payment.providerOrderId ?? null, payment.captureId ?? null, payment.referenceNumber ?? null, payment.content, attempt.amountVnd, attempt.providerAmount, attempt.currency, payment.transactionDateTime]);
      await client.query('UPDATE "PaymentAttempt" SET "state"=\'SUCCESS\',"captureState"=\'COMPLETED\' WHERE "attemptId"=$1', [attempt.attemptId]);
      await this.closeUnclearCases(client, attempt.attemptId);
      await client.query('SAVEPOINT order_finalization');
      try {
        await this.finalizer.finalizePaidOrder(client, { invoiceId: attempt.invoiceId, attemptId: attempt.attemptId, sessionId: context.sessionId });
        await client.query('RELEASE SAVEPOINT order_finalization');
      } catch {
        // Q9: money was received; keep PAID and hand the order to a Product Manager.
        await client.query('ROLLBACK TO SAVEPOINT order_finalization');
        await client.query('UPDATE "Invoice" SET "status"=\'PAID\',"finalizationState"=\'NEEDS_REVIEW\' WHERE "invoiceId"=$1', [attempt.invoiceId]);
        await this.reconciliation(client, attempt.attemptId, payment, 'FINALIZATION_FAILED');
        await enqueueOutboxEvent(client, `payment-review:${attempt.invoiceId}`, 'PAYMENT_REVIEW', attempt.invoiceId, { invoiceId: attempt.invoiceId });
      }
      return { outcome: 'RECORDED' as const, receipt: payment.providerTransactionId };
    });
  }

  /**
   * Khách chuyển khoản sau khi mã QR đã hết hạn/bị hủy: nhận luôn nếu hóa đơn vẫn chờ, không có lượt thanh toán nào khác
   * đang chạy và hàng vẫn đủ (giữ lại hàng rồi chốt đơn như bình thường). Ngược lại trả false để ghi hồ sơ đối soát.
   */
  private async reopenLateTransfer(client: Queryable, attempt: any): Promise<boolean> {
    if (attempt.gateway !== 'VIETQR' || !['EXPIRED', 'FAILED', 'SUPERSEDED'].includes(attempt.state)) return false;
    if ((await client.query('SELECT 1 FROM "PaymentAttempt" WHERE "invoiceId"=$1 AND "attemptId"<>$2 AND "state" IN (\'INITIATING\',\'PENDING\',\'UNKNOWN\')', [attempt.invoiceId, attempt.attemptId])).rowCount) return false;
    const items = (await client.query('SELECT * FROM "InvoiceItem" WHERE "invoiceId"=$1 ORDER BY "productId"', [attempt.invoiceId])).rows;
    if (!items.length || items.some(i => i.productId === null)) return false;
    try { await this.ensureStock(client, items); }
    catch (error) { if (error instanceof InsufficientStockException) return false; throw error; }
    await client.query('UPDATE "StockReservation" SET "state"=\'HELD\' WHERE "attemptId"=$1 AND "state"=\'RELEASED\'', [attempt.attemptId]);
    return true;
  }

  private isSameEvidence(previous: any, attempt: any, payment: VerifiedPayment) {
    return previous.attemptId === attempt.attemptId && previous.providerTransactionId === payment.providerTransactionId && previous.gateway === payment.gateway && previous.currency === payment.currency
      && numericAmount(payment.amount, payment.currency) === numericAmount(Number(previous.providerAmount).toFixed(2), 'USD')
      && previous.content === payment.content && new Date(previous.transactionDateTime).getTime() === Date.parse(payment.transactionDateTime)
      && (previous.referenceNumber ?? undefined) === payment.referenceNumber && (previous.captureId ?? undefined) === payment.captureId && (previous.providerOrderId ?? undefined) === payment.providerOrderId;
  }

  private matchesAttempt(attempt: any, payment: VerifiedPayment) {
    return payment.gateway === attempt.gateway && payment.currency === attempt.currency
      && numericAmount(payment.amount, payment.currency) === numericAmount(Number(attempt.providerAmount).toFixed(2), 'USD')
      && typeof payment.providerTransactionId === 'string' && payment.providerTransactionId.length > 0 && payment.providerTransactionId.length <= 100
      && Number.isFinite(Date.parse(payment.transactionDateTime))
      // Lab 12 [OCP-01]: điều kiện khớp bằng chứng theo từng cổng → GatewayPolicy.matches().
      && (payment.gateway === 'VIETQR' ? payment.content === attempt.content : payment.providerOrderId === attempt.providerOrderId && payment.captureId === payment.providerTransactionId);
  }

  // Lab 12 [SRP-02]: truy vấn hiển thị (Order, OutboxEvent) → PaymentStatusQuery.
  async readStatus(invoiceId: number, sessionId: string) {
    const invoice = (await this.db.query('SELECT i.* FROM "Invoice" i JOIN "InvoiceAccess" a USING ("invoiceId") WHERE i."invoiceId"=$1 AND a."sessionId"=$2', [invoiceId, sessionId])).rows[0];
    if (!invoice) throw new ResourceNotFoundException('Không tìm thấy hóa đơn trong phiên mua hàng.');
    const attempt = (await this.db.query('SELECT * FROM "PaymentAttempt" WHERE "invoiceId"=$1 ORDER BY "attemptId" DESC LIMIT 1', [invoiceId])).rows[0];
    const transaction = (await this.db.query('SELECT "providerTransactionId","content","transactionDateTime" FROM "PaymentTransaction" WHERE "invoiceId"=$1', [invoiceId])).rows[0];
    const order = (await this.db.query('SELECT "orderId","status" FROM "Order" WHERE "invoiceId"=$1', [invoiceId])).rows[0];
    const email = (await this.db.query('SELECT "state" FROM "OutboxEvent" WHERE "dedupKey"=$1', [(invoice.finalizationState === 'NEEDS_REVIEW' ? 'payment-review:' : 'invoice-email:') + invoiceId])).rows[0];
    const refund = (await this.db.query('SELECT r."status" FROM "RefundTransaction" r JOIN "PaymentTransaction" t USING ("paymentTransactionId") WHERE t."invoiceId"=$1', [invoiceId])).rows[0];
    const manual = (await this.db.query(`SELECT c."reason" FROM "ReconciliationCase" c JOIN "PaymentAttempt" a USING ("attemptId") WHERE a."invoiceId"=$1 AND c."resolution"='MANUAL_REFUND'`, [invoiceId])).rows;
    // PayPal hoàn không được nhưng cửa hàng đã tự trả tiền thì với khách là đã hoàn xong.
    const refundState = !refund ? (manual.length ? 'SUCCESS' : null) : manual.some(c => (PAID_AMOUNT_CASE_REASONS as readonly string[]).includes(c.reason)) ? 'SUCCESS' : refund.status;
    return { state: attempt?.state ?? 'PENDING', invoiceStatus: invoice.status, finalizationState: invoice.finalizationState,
      attempt: attempt ? toPublicAttempt(attempt) : null, transaction: transaction ?? null, order: order ?? null, refundState, emailState: email?.state ?? 'NOT_QUEUED' };
  }
}
