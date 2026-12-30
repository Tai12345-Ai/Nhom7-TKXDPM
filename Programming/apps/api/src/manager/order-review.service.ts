import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Database, Queryable } from '../infrastructure/database';
import { InvalidInputException, InvalidOrderStateException, ResourceNotFoundException } from '../exceptions/aims.exceptions';
import { enqueueOutboxEvent } from '../notifications/outbox-events';
import { PaymentConfigurationException, PaymentException, PaymentPendingException, ProviderAuthenticationException, RefundFailedException } from '../payments/payment.exceptions';
import { PAYMENT_CARD } from '../payments/payment.ports';
import { IPaymentCard, refundedManuallySql } from '../payments/payment.types';
import { requireActiveRole, requireRole, StaffUser } from '../staff/staff-authorization';

type Decision = 'APPROVED' | 'REJECTED';

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. approve nhận actor và orderId; reject nhận thêm lý do; retryRefund nhận
 *   paymentTransactionId; retryRefundForOrder nhận actor và orderId. Đã bỏ decide(decision) —
 *   control coupling qua cờ APPROVED/REJECTED — bằng hai operation approve/reject như class design.
 * - DI. Hoàn tiền qua interface IPaymentCard (refundCapture/getRefundStatus); không biết PayPal.
 *   Trước đây hoàn tiền nằm trong OutboxDispatcher (module notifications phụ thuộc payments).
 * - Common. Order, InvoiceItem, MediaProduct, PaymentTransaction, RefundTransaction theo schema;
 *   sự kiện qua enqueueOutboxEvent.
 *
 * Cohesion - Functional. Ra quyết định cho đơn đang chờ (UC17/UC18) và hoàn tất hoàn tiền của đơn
 * bị từ chối.
 */
/**
 * Lab 12 - Design Principles (SOLID) · PIC: Ngô Vũ Minh (UC18 / refund), UC17
 *
 * [SRP-03] VI PHẠM. Lớp vừa ra quyết định đơn (approve/reject - UC17), vừa hoàn tồn kho (compensateRejected),
 *   vừa thực thi hoàn tiền PayPal cùng máy trạng thái RefundTransaction, ghi ReconciliationCase và cảnh báo
 *   (retryRefund - UC18). Đổi quy trình hoàn tiền hoặc tồn kho đều phải sửa lớp duyệt đơn.
 *   → Cải tiến: RefundService (retryRefund, retryRefundForOrder) và InventoryService.restoreStock;
 *   OrderReviewService chỉ đổi trạng thái Order và phát sự kiện.
 * [OCP-03] VI PHẠM. compensateRejected/retryRefundForOrder kiểm tra gateway === 'PAYPAL'. Hỗ trợ hoàn
 *   tiền VietQR (thủ công) hay cổng mới phải sửa lớp. → Cải tiến: RefundPolicy theo gateway trong registry.
 * [LSP-02] ĐÃ SỬA tại lớp này. Trước đây retryRefund gọi enqueueOutboxEvent(this.db, ...) ngoài transaction;
 *   nay cả nhánh thành công lẫn thất bại đều ghi RefundTransaction và OutboxEvent trong cùng db.transaction.
 *   → Còn lại: tách kiểu TransactionContext chỉ có được từ Database.transaction để trình biên dịch bắt lỗi này.
 * [ISP-01] VI PHẠM (phía dùng). Phụ thuộc IPaymentCard 5 operation nhưng chỉ dùng refundCapture và
 *   getRefundStatus. → Cải tiến: inject ICardRefund.
 * [DIP-01/05] VI PHẠM. Database cụ thể, SQL 6 bảng và hàm enqueueOutboxEvent. Điểm đạt: hoàn tiền qua
 *   token PAYMENT_CARD, không biết PayPalPaymentService.
 */
@Injectable()
export class OrderReviewService {
  constructor(private readonly db: Database, @Inject(PAYMENT_CARD) private readonly card: IPaymentCard) {}

  async approve(actor: StaffUser, orderId: number) { return this.decide(actor, orderId, 'APPROVED', null); }

  /** UC17: a reason is mandatory; restores logical stock once and queues a full PayPal refund when paid by card. */
  async reject(actor: StaffUser, orderId: number, reason: string) {
    requireRole(actor, 'PRODUCT_MANAGER');
    if (typeof reason !== 'string' || !reason.trim() || reason.length > 255) throw new InvalidInputException('Từ chối đơn hàng cần lý do hợp lệ.');
    const result = await this.decide(actor, orderId, 'REJECTED', reason.trim());
    await this.refundNow(orderId);
    return result;
  }

  /** Quyết định đã commit; hoàn tiền ngay, lỗi thì RefundTransaction/outbox vẫn còn để hệ thống tự thử lại. */
  private async refundNow(orderId: number) {
    try {
      const row = (await this.db.query(`SELECT r."paymentTransactionId" FROM "RefundTransaction" r JOIN "PaymentTransaction" t USING ("paymentTransactionId")
        JOIN "Order" o ON o."invoiceId"=t."invoiceId" WHERE o."orderId"=$1 AND r."status"<>'SUCCESS'`, [orderId])).rows[0];
      if (row) await this.retryRefund(row.paymentTransactionId);
    } catch { /* đã ghi trạng thái, hồ sơ đối soát và cảnh báo trong retryRefund */ }
  }

  private async decide(actor: StaffUser, orderId: number, decision: Decision, reason: string | null) {
    requireRole(actor, 'PRODUCT_MANAGER');
    return this.db.transaction(async client => {
      await requireActiveRole(client, actor.userId, 'PRODUCT_MANAGER');
      const order = (await client.query('SELECT * FROM "Order" WHERE "orderId"=$1 FOR UPDATE', [orderId])).rows[0];
      if (!order) throw new ResourceNotFoundException('Không tìm thấy đơn hàng.');
      if (order.status === decision) return { orderId, status: decision };
      if (order.status !== 'PENDING') throw new InvalidOrderStateException('Đơn hàng đã được xử lý.');
      await client.query('UPDATE "Order" SET "status"=$2,"userId"=$3,"reviewedAt"=CURRENT_TIMESTAMP,"rejectionReason"=$4 WHERE "orderId"=$1', [orderId, decision, actor.userId, reason]);
      if (decision === 'REJECTED') await this.compensateRejected(client, order.invoiceId);
      await enqueueOutboxEvent(client, 'order-decision:' + orderId, 'ORDER_DECISION', orderId, { decision, reason: reason ?? '' });
      return { orderId, status: decision };
    });
  }

  private async compensateRejected(client: Queryable, invoiceId: number) {
    const items = (await client.query('SELECT * FROM "InvoiceItem" WHERE "invoiceId"=$1 ORDER BY "productId"', [invoiceId])).rows;
    for (const item of items) {
      // A rejected, unfulfilled sale restores logical stock once. Missing/damaged physical stock uses UC12.
      if (item.productId !== null) await client.query('UPDATE "MediaProduct" SET "stockQuantity"="stockQuantity"+$2,"status"=CASE WHEN "status"=\'OUT_OF_STOCK\' THEN \'AVAILABLE\' ELSE "status" END WHERE "productId"=$1', [item.productId, item.quantity]);
    }
    const paid = (await client.query('SELECT * FROM "PaymentTransaction" WHERE "invoiceId"=$1', [invoiceId])).rows[0];
    // Lab 12 [OCP-03]: hoàn tiền chỉ cho PAYPAL bằng if; cổng mới phải sửa → RefundPolicy theo gateway.
    if (paid?.gateway === 'PAYPAL') {
      await client.query(`INSERT INTO "RefundTransaction" ("paymentTransactionId","refundRequestId","amount","providerAmount","currency") VALUES ($1,$2,$3,$4,$5) ON CONFLICT ("paymentTransactionId") DO NOTHING`, [paid.paymentTransactionId, randomUUID(), paid.amount, paid.providerAmount, paid.currency]);
      await enqueueOutboxEvent(client, 'refund:' + paid.paymentTransactionId, 'PAYPAL_REFUND', paid.paymentTransactionId, { paymentTransactionId: paid.paymentTransactionId });
    } else if (paid) {
      // Chuyển khoản VietQR không có API hoàn tiền: mở hồ sơ để Product Manager chuyển trả và ghi mã giao dịch.
      await client.query(`INSERT INTO "ReconciliationCase" ("attemptId","evidenceKey","reason","financialEvidence") VALUES ($1,$2,'BANK_REFUND_REQUIRED',$3) ON CONFLICT ("evidenceKey") DO NOTHING`,
        [paid.attemptId, 'bank-refund:' + paid.paymentTransactionId, { amount: Number(paid.amount), currency: paid.currency, providerTransactionId: paid.providerTransactionId, content: paid.content }]);
    }
  }

  /**
   * Manual retry by Product Manager from OrderDetailScreen (OrderStateMachine RefundFailed -> RefundPending).
   */
  async retryRefundForOrder(actor: StaffUser, orderId: number) {
    requireRole(actor, 'PRODUCT_MANAGER');
    const row = await this.db.transaction(async client => {
      await requireActiveRole(client, actor.userId, 'PRODUCT_MANAGER');
      return (await client.query(`SELECT o."orderId",o."status" AS "orderStatus",t."paymentTransactionId",t."gateway",r."status" AS "refundStatus",${refundedManuallySql('t."attemptId"')} AS "refundedManually"
        FROM "Order" o
        LEFT JOIN "PaymentTransaction" t USING ("invoiceId")
        LEFT JOIN "RefundTransaction" r USING ("paymentTransactionId")
        WHERE o."orderId"=$1`, [orderId])).rows[0];
    });
    if (!row) throw new ResourceNotFoundException('Không tìm thấy đơn hàng.');
    if (row.orderStatus !== 'REJECTED' || row.gateway !== 'PAYPAL' || !row.paymentTransactionId) {
      throw new InvalidOrderStateException('Đơn hàng không có giao dịch hoàn tiền PayPal.');
    }
    if (row.refundStatus === 'SUCCESS') return { orderId, status: 'SUCCESS' };
    if (row.refundedManually) throw new InvalidOrderStateException('Đơn hàng đã được hoàn thủ công, không hoàn lại qua PayPal.');
    try { await this.retryRefund(row.paymentTransactionId); }
    catch (error) { if (error instanceof PaymentPendingException) return { orderId, status: 'PENDING' }; throw error; }
    return { orderId, status: 'SUCCESS' };
  }

  /**
   * SD RefundPayPalCapture. Runs from the outbox or manual PM retry until SUCCESS.
   * The uncertain state is persisted BEFORE the provider call, so a crash can never blindly issue a
   * second refund; known refund ids are only read.
   */
  // Lab 12 [SRP-03]: thực thi hoàn tiền + đối soát + cảnh báo → nên chuyển sang RefundService.
  async retryRefund(paymentTransactionId: number) {
    const row = await this.claimRefund(paymentTransactionId);
    if (!row) return;
    let result;
    try {
      const amount = { value: Number(row.providerAmount).toFixed(2), currency: 'USD' as const };
      result = row.providerRefundId ? await this.card.getRefundStatus(row.providerRefundId, amount)
        : await this.card.refundCapture(row.captureId, amount, row.refundRequestId);
    } catch (error) {
      const nextStatus = this.refundStatusAfter(error, row);
      await this.inTransaction(async client => {
      await client.query('UPDATE "RefundTransaction" SET "status"=$2 WHERE "refundTransactionId"=$1 AND "status"<>\'SUCCESS\'', [row.refundTransactionId, nextStatus]);
      await client.query(
        `INSERT INTO "ReconciliationCase" ("attemptId","evidenceKey","reason","financialEvidence") VALUES ($1,$2,$3,$4) ON CONFLICT ("evidenceKey") DO NOTHING`,
        [row.attemptId ?? null, `refund-failed:${paymentTransactionId}:${nextStatus}`, `REFUND_${nextStatus}`, { paymentTransactionId, orderId: row.orderId ?? null, refundTransactionId: row.refundTransactionId, status: nextStatus }],
      );
      await enqueueOutboxEvent(
        client,
        `refund-alert:${paymentTransactionId}:${nextStatus}`,
        'REFUND_FAILED_ALERT',
        row.orderId ?? paymentTransactionId,
        { orderId: row.orderId ?? null, paymentTransactionId, reviewerUserId: row.reviewerUserId ?? null, status: nextStatus },
      );
      });
      throw error;
    }
    const amount = { value: Number(row.providerAmount).toFixed(2), currency: 'USD' as const };
    if (result.state === 'PENDING') {
      await this.db.query('UPDATE "RefundTransaction" SET "providerRefundId"=$2,"status"=\'PENDING\' WHERE "refundTransactionId"=$1 AND "status"<>\'SUCCESS\'', [row.refundTransactionId, result.providerRefundId]);
      throw new PaymentPendingException();
    }
    await this.inTransaction(async client => {
      await client.query('UPDATE "RefundTransaction" SET "providerRefundId"=$2,"status"=\'SUCCESS\',"refundDateTime"=NOW() WHERE "refundTransactionId"=$1', [row.refundTransactionId, result.providerRefundId]);
      await enqueueOutboxEvent(
        client,
        `refund-completed:${paymentTransactionId}`,
        'REFUND_COMPLETED',
        row.orderId ?? paymentTransactionId,
        { paymentTransactionId, orderId: row.orderId ?? null, providerRefundId: result.providerRefundId, providerAmount: amount.value, currency: amount.currency },
      );
      await client.query(`UPDATE "ReconciliationCase" SET "status"='RESOLVED',"resolution"='PAYPAL_REFUNDED',"resolutionNote"=$2,"resolvedAt"=NOW()
        WHERE "attemptId"=$1 AND "status"='OPEN' AND "reason" IN ('REFUND_FAILED','REFUND_UNKNOWN','FINALIZATION_FAILED')`, [row.attemptId ?? null, 'Đã hoàn tiền PayPal, mã ' + result.providerRefundId]);
    });
  }

  /**
   * Khóa khoản hoàn tiền và ghi UNKNOWN trước khi gọi PayPal, nên trong lúc PayPal đang xử lý thì không ai ghi nhận hoàn thủ công được.
   * Trả null khi không còn gì để hoàn: PayPal đã hoàn xong hoặc Product Manager đã tự trả tiền.
   */
  private async claimRefund(paymentTransactionId: number): Promise<any | null> {
    return this.db.transaction(async client => {
      // Khóa trước, đọc sau: câu đọc phải thấy quyết định hoàn thủ công vừa được commit bởi giao dịch giữ khóa trước đó.
      await client.query('SELECT 1 FROM "RefundTransaction" WHERE "paymentTransactionId"=$1 FOR UPDATE', [paymentTransactionId]);
      const row = (await client.query(`SELECT r.*,t."attemptId",t."invoiceId",t."captureId",t."gateway",o."orderId",o."userId" AS "reviewerUserId",
          ${refundedManuallySql('t."attemptId"')} AS "refundedManually"
        FROM "RefundTransaction" r
        JOIN "PaymentTransaction" t USING ("paymentTransactionId")
        LEFT JOIN "Order" o ON o."invoiceId"=t."invoiceId"
        WHERE r."paymentTransactionId"=$1`, [paymentTransactionId])).rows[0];
      if (!row || row.gateway !== 'PAYPAL' || !row.captureId) throw new RefundFailedException();
      if (row.status === 'SUCCESS' || row.refundedManually) return null;
      if (!row.providerRefundId || row.status === 'FAILED') await client.query('UPDATE "RefundTransaction" SET "status"=\'UNKNOWN\' WHERE "refundTransactionId"=$1', [row.refundTransactionId]);
      return row;
    });
  }

  /**
   * FAILED nghĩa là chắc chắn PayPal chưa trả tiền, vì chỉ khi đó Product Manager mới được tự hoàn.
   * Lỗi xác thực/cấu hình không cho biết gì về lệnh đã gửi trước đó, và không đọc được lệnh hoàn đã có cũng không phải là thất bại.
   */
  private refundStatusAfter(error: unknown, previous: { status: string; providerRefundId: string | null }): 'FAILED' | 'UNKNOWN' {
    if (error instanceof RefundFailedException) return 'FAILED';
    if (previous.providerRefundId || !(error instanceof PaymentException) || error.uncertain) return 'UNKNOWN';
    const notProcessed = error instanceof ProviderAuthenticationException || error instanceof PaymentConfigurationException;
    return notProcessed && previous.status === 'UNKNOWN' ? 'UNKNOWN' : 'FAILED';
  }

  private inTransaction(work: (client: Queryable) => Promise<void>) { return this.db.transaction(work); }
}
