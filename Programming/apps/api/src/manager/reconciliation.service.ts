import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PlaceOrderController } from '../customer/place-order.controller';
import { InvalidInputException, InvalidOrderStateException, ResourceNotFoundException } from '../exceptions/aims.exceptions';
import { Database, Queryable } from '../infrastructure/database';
import { enqueueOutboxEvent } from '../notifications/outbox-events';
import { PaymentPendingException } from '../payments/payment.exceptions';
import { PAID_AMOUNT_CASE_REASONS, refundedManuallySql } from '../payments/payment.types';
import { requireActiveRole, requireRole, StaffUser } from '../staff/staff-authorization';
import { OrderReviewService } from './order-review.service';

const PAGE_SIZE = 20;
export const RECONCILIATION_ACTIONS = ['CREATE_ORDER', 'REFUND_PAYPAL', 'MANUAL_REFUND', 'NO_ACTION'] as const;
export type ReconciliationAction = typeof RECONCILIATION_ACTIONS[number];

const CASE_SQL = `SELECT c.*,a."invoiceId",a."paymentReference",a."gateway",a."state" AS "attemptState",a."amountVnd",a."providerAmount",a."currency",
    i."status" AS "invoiceStatus",i."finalizationState",x."sessionId",o."orderId",d."receiverName",d."email",d."phoneNumber",
    t."paymentTransactionId",r."status" AS "refundStatus",u."email" AS "resolvedBy",
    ${refundedManuallySql('c."attemptId"')} AS "refundedManually"
  FROM "ReconciliationCase" c LEFT JOIN "PaymentAttempt" a USING ("attemptId") LEFT JOIN "Invoice" i ON i."invoiceId"=a."invoiceId"
  LEFT JOIN "InvoiceAccess" x ON x."invoiceId"=a."invoiceId" LEFT JOIN "Order" o ON o."invoiceId"=a."invoiceId"
  LEFT JOIN "DeliveryInfo" d ON d."deliveryInfoId"=i."deliveryInfoId" LEFT JOIN "PaymentTransaction" t ON t."attemptId"=a."attemptId"
  LEFT JOIN "RefundTransaction" r ON r."paymentTransactionId"=t."paymentTransactionId" LEFT JOIN "UserAccount" u ON u."userId"=c."resolvedByUserId"`;

const isPaidAmountCase = (row: { reason: string }) => (PAID_AMOUNT_CASE_REASONS as readonly string[]).includes(row.reason);

/** Which decisions make sense for a case; the screen only offers these and resolve() enforces them again. */
export function allowedActions(row: any): ReconciliationAction[] {
  if (row.status !== 'OPEN') return [];
  const actions: ReconciliationAction[] = [], needsOrder = row.finalizationState === 'NEEDS_REVIEW' && !row.orderId;
  const paidAmount = isPaidAmountCase(row);
  if (paidAmount && row.refundedManually) return ['NO_ACTION'];
  if (row.reason === 'FINALIZATION_FAILED' && needsOrder && !row.refundStatus) actions.push('CREATE_ORDER');
  if (['FINALIZATION_FAILED', 'REFUND_FAILED', 'REFUND_UNKNOWN'].includes(row.reason) && row.gateway === 'PAYPAL' && row.paymentTransactionId && row.refundStatus !== 'SUCCESS') actions.push('REFUND_PAYPAL');
  // UNKNOWN: PayPal có thể đã trả tiền, tự chuyển thêm là hoàn hai lần. Khoản tiền khác (về muộn, trả trùng) không liên quan lệnh hoàn này.
  if (row.refundStatus !== 'PENDING' && row.refundStatus !== 'SUCCESS' && !(paidAmount && row.refundStatus === 'UNKNOWN')) actions.push('MANUAL_REFUND');
  actions.push('NO_ACTION');
  return actions;
}

/**
 * Hồ sơ đối soát: tiền đã nhận nhưng chưa có đơn, tiền về muộn/sai, kết quả cổng không rõ, hoàn tiền lỗi (Q9).
 *
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. Nhận actor, caseId, cách xử lý và ghi chú; cách xử lý là dữ liệu do Product Manager chọn.
 * - DI. Chốt đơn giao cho PlaceOrderController.finalizePaidOrder, hoàn tiền PayPal giao cho OrderReviewService.
 * - Common. ReconciliationCase, PaymentAttempt, StockReservation, RefundTransaction, AuditLog theo schema.
 *
 * Cohesion - Communicational. Đọc và khép lại cùng một hồ sơ đối soát.
 */
@Injectable()
export class ReconciliationService {
  constructor(private readonly db: Database, private readonly orders: PlaceOrderController, private readonly reviews: OrderReviewService) {}

  async listCases(actor: StaffUser, status = 'OPEN', page = 1) {
    requireRole(actor, 'PRODUCT_MANAGER');
    if (!['OPEN', 'RESOLVED'].includes(status)) throw new InvalidInputException('Trạng thái hồ sơ không hợp lệ.');
    if (!Number.isInteger(page) || page < 1 || page > 100000) throw new InvalidInputException('Trang không hợp lệ.');
    const total = (await this.db.query('SELECT COUNT(*)::int AS "total" FROM "ReconciliationCase" WHERE "status"=$1', [status])).rows[0].total;
    const rows = (await this.db.query(`${CASE_SQL} WHERE c."status"=$1 ORDER BY c."caseId" DESC LIMIT ${PAGE_SIZE} OFFSET $2`, [status, (page - 1) * PAGE_SIZE])).rows;
    return { page, pageSize: PAGE_SIZE, total, items: rows.map(({ sessionId, evidenceKey, ...row }) => ({ ...row, caseId: Number(row.caseId), actions: allowedActions(row) })) };
  }

  async resolve(actor: StaffUser, caseId: number, action: ReconciliationAction, note: string): Promise<{ caseId: number; status: 'RESOLVED' | 'PENDING'; orderId?: number }> {
    requireRole(actor, 'PRODUCT_MANAGER');
    const text = typeof note === 'string' ? note.trim() : '';
    if (text.length > 500) throw new InvalidInputException('Ghi chú tối đa 500 ký tự.');
    if (['MANUAL_REFUND', 'NO_ACTION'].includes(action) && !text) throw new InvalidInputException('Hãy ghi rõ mã chuyển khoản hoàn tiền hoặc lý do khép hồ sơ.');
    const outcome = await this.db.transaction(async client => {
      await requireActiveRole(client, actor.userId, 'PRODUCT_MANAGER');
      const row = await this.lockCase(client, caseId);
      if (!allowedActions(row).includes(action)) throw new InvalidOrderStateException('Hồ sơ đã được xử lý hoặc không còn phù hợp với cách xử lý này. Hãy tải lại danh sách.');
      await client.query('INSERT INTO "AuditLog" ("userId","action","target","details") VALUES ($1,\'PAYMENT_CASE_\'||$2,$3,$4)', [actor.userId, action, String(caseId), text]);
      if (action === 'REFUND_PAYPAL') { await this.queueRefund(client, row); return { paymentTransactionId: Number(row.paymentTransactionId) }; }
      const orderId = action === 'CREATE_ORDER' ? await this.createOrder(client, row) : undefined;
      if (action !== 'CREATE_ORDER') await this.closeAttempt(client, row);
      if (action === 'MANUAL_REFUND' && row.invoiceId) await enqueueOutboxEvent(client, 'payment-review-refunded:' + caseId, 'PAYMENT_REVIEW_REFUNDED', row.invoiceId, { invoiceId: row.invoiceId, amountVnd: receivedVnd(row) });
      await this.close(client, caseId, actor.userId, action === 'CREATE_ORDER' ? 'ORDER_CREATED' : action, text);
      if (action === 'MANUAL_REFUND' && isPaidAmountCase(row)) await this.closeSamePayment(client, row.attemptId, actor.userId, caseId);
      return { orderId };
    });
    if (outcome.paymentTransactionId === undefined) return { caseId, status: 'RESOLVED', ...(outcome.orderId ? { orderId: outcome.orderId } : {}) };
    try { await this.reviews.retryRefund(outcome.paymentTransactionId); }
    catch (error) { if (error instanceof PaymentPendingException) return { caseId, status: 'PENDING' }; throw error; }
    await this.db.query('UPDATE "ReconciliationCase" SET "resolvedByUserId"=$2,"resolutionNote"=COALESCE(NULLIF($3,\'\'),"resolutionNote") WHERE "caseId"=$1', [caseId, actor.userId, text]);
    return { caseId, status: 'RESOLVED' };
  }

  /** Same lock order as AIMSPaymentService: session, invoice, refund (also locked by OrderReviewService.retryRefund), then the case itself. */
  private async lockCase(client: Queryable, caseId: number) {
    const found = (await client.query(`${CASE_SQL} WHERE c."caseId"=$1`, [caseId])).rows[0];
    if (!found) throw new ResourceNotFoundException('Không tìm thấy hồ sơ đối soát.');
    if (found.sessionId) await client.query('SELECT 1 FROM "CheckoutSession" WHERE "sessionId"=$1 FOR UPDATE', [found.sessionId]);
    if (found.invoiceId) await client.query('SELECT 1 FROM "Invoice" WHERE "invoiceId"=$1 FOR UPDATE', [found.invoiceId]);
    if (found.paymentTransactionId) await client.query('SELECT 1 FROM "RefundTransaction" WHERE "paymentTransactionId"=$1 FOR UPDATE', [found.paymentTransactionId]);
    await client.query('SELECT 1 FROM "ReconciliationCase" WHERE "caseId"=$1 FOR UPDATE', [caseId]);
    return (await client.query(`${CASE_SQL} WHERE c."caseId"=$1`, [caseId])).rows[0];
  }

  /** The savepoint is unnecessary here: a failure (e.g. still out of stock) must leave the case untouched. */
  private async createOrder(client: Queryable, row: any) {
    return (await this.orders.finalizePaidOrder(client, { invoiceId: row.invoiceId, attemptId: row.attemptId, sessionId: row.sessionId })).orderId;
  }

  private async queueRefund(client: Queryable, row: any) {
    await client.query(`INSERT INTO "RefundTransaction" ("paymentTransactionId","refundRequestId","amount","providerAmount","currency")
      SELECT "paymentTransactionId",$2,"amount","providerAmount","currency" FROM "PaymentTransaction" WHERE "paymentTransactionId"=$1
      ON CONFLICT ("paymentTransactionId") DO UPDATE SET "status"='PENDING' WHERE "RefundTransaction"."status"='FAILED'`, [row.paymentTransactionId, randomUUID()]);
    await enqueueOutboxEvent(client, 'refund:' + row.paymentTransactionId, 'PAYPAL_REFUND', row.paymentTransactionId, { paymentTransactionId: row.paymentTransactionId });
    await this.releaseStock(client, row.attemptId);
  }

  /** An uncertain attempt that the manager has checked with the gateway must stop blocking the customer and the stock. */
  private async closeAttempt(client: Queryable, row: any) {
    if (!row.attemptId) return;
    if (['UNRESOLVED_CAPTURE', 'UNVERIFIED_PROVIDER_RESPONSE'].includes(row.reason)) {
      await client.query('UPDATE "PaymentAttempt" SET "state"=\'FAILED\' WHERE "attemptId"=$1 AND "state"=\'UNKNOWN\'', [row.attemptId]);
    }
    const attempt = (await client.query('SELECT "state" FROM "PaymentAttempt" WHERE "attemptId"=$1', [row.attemptId])).rows[0];
    if (attempt?.state === 'FAILED' || row.reason === 'FINALIZATION_FAILED') await this.releaseStock(client, row.attemptId);
  }

  /** Khoản tiền đã trả tay thì các hồ sơ khác của cùng khoản đó cũng khép lại, để không ai hoàn thêm lần nữa. */
  private closeSamePayment(client: Queryable, attemptId: number, userId: number, caseId: number) {
    return client.query(`UPDATE "ReconciliationCase" SET "status"='RESOLVED',"resolution"='NO_ACTION',"resolutionNote"=$3,"resolvedAt"=NOW(),"resolvedByUserId"=$2
      WHERE "attemptId"=$1 AND "status"='OPEN' AND "reason"=ANY($4::text[])`, [attemptId, userId, `Đã hoàn tiền thủ công ở hồ sơ #${caseId}.`, [...PAID_AMOUNT_CASE_REASONS]]);
  }

  private releaseStock(client: Queryable, attemptId: number) {
    return client.query('UPDATE "StockReservation" SET "state"=\'RELEASED\' WHERE "attemptId"=$1 AND "state"=\'HELD\'', [attemptId]);
  }

  private close(client: Queryable, caseId: number, userId: number, resolution: string, note: string) {
    return client.query('UPDATE "ReconciliationCase" SET "status"=\'RESOLVED\',"resolution"=$2,"resolutionNote"=$3,"resolvedAt"=NOW(),"resolvedByUserId"=$4 WHERE "caseId"=$1', [caseId, resolution, note, userId]);
  }
}

/** The bank may have received an amount different from the invoice; the evidence is what must be returned. */
function receivedVnd(row: any): number {
  const amount = Number(row.financialEvidence?.amount);
  return row.gateway === 'VIETQR' && Number.isSafeInteger(amount) && amount > 0 ? amount : Number(row.amountVnd);
}
