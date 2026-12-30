import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Database, Queryable } from '../infrastructure/database';
import { InvalidOrderStateException, ResourceNotFoundException } from '../exceptions/aims.exceptions';
import { enqueueOutboxEvent } from '../notifications/outbox-events';
import { PaymentConfigurationException, PaymentException, PaymentPendingException, ProviderAuthenticationException, RefundFailedException } from '../payments/payment.exceptions';
import { PAYMENT_CARD } from '../payments/payment.ports';
import { ICardRefund, refundedManuallySql } from '../payments/payment.types';
import { ReconciliationRecorder } from '../payments/reconciliation-recorder';
import { requireActiveRole, requireRole, StaffUser } from '../staff/staff-authorization';

/**
 * Hoàn tiền PayPal cho đơn bị từ chối (UC18): máy trạng thái RefundTransaction, đối soát và cảnh báo khi lỗi.
 *
 * Lab 11 - Coupling: Data (paymentTransactionId, orderId); DI (ICardRefund, ReconciliationRecorder). Cohesion: Functional.
 * Lab 12 - PIC: Ngô Vũ Minh (UC18). [SRP-03] ĐÃ SỬA: tách khỏi OrderReviewService. [ISP-01] ĐÃ SỬA: chỉ phụ thuộc ICardRefund.
 *   [LSP-02] ĐÃ SỬA: RefundTransaction và OutboxEvent luôn ghi trong cùng db.transaction.
 *   [OCP-03] CHẤP NHẬN: chỉ PayPal có API hoàn tiền; khi có cổng thứ hai mới tách RefundPolicy theo cổng.
 */
@Injectable()
export class RefundService {
  constructor(private readonly db: Database, @Inject(PAYMENT_CARD) private readonly card: ICardRefund, private readonly cases: ReconciliationRecorder) {}

  /** Ghi yêu cầu hoàn tiền đúng một lần cho mỗi giao dịch (lệnh đã FAILED thì chờ thử lại); outbox sẽ gọi retryRefund cho tới khi thành công. */
  async requestRefund(client: Queryable, paymentTransactionId: number) {
    await client.query(`INSERT INTO "RefundTransaction" ("paymentTransactionId","refundRequestId","amount","providerAmount","currency")
      SELECT "paymentTransactionId",$2,"amount","providerAmount","currency" FROM "PaymentTransaction" WHERE "paymentTransactionId"=$1
      ON CONFLICT ("paymentTransactionId") DO UPDATE SET "status"='PENDING' WHERE "RefundTransaction"."status"='FAILED'`, [paymentTransactionId, randomUUID()]);
    await enqueueOutboxEvent(client, 'refund:' + paymentTransactionId, 'PAYPAL_REFUND', paymentTransactionId, { paymentTransactionId });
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
      await this.db.transaction(async client => {
        await client.query('UPDATE "RefundTransaction" SET "status"=$2 WHERE "refundTransactionId"=$1 AND "status"<>\'SUCCESS\'', [row.refundTransactionId, nextStatus]);
        await this.cases.open(client, row.attemptId ?? null, `REFUND_${nextStatus}`, { paymentTransactionId, orderId: row.orderId ?? null, refundTransactionId: row.refundTransactionId, status: nextStatus }, `refund-failed:${paymentTransactionId}:${nextStatus}`);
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
    await this.db.transaction(async client => {
      await client.query('UPDATE "RefundTransaction" SET "providerRefundId"=$2,"status"=\'SUCCESS\',"refundDateTime"=NOW() WHERE "refundTransactionId"=$1', [row.refundTransactionId, result.providerRefundId]);
      await enqueueOutboxEvent(
        client,
        `refund-completed:${paymentTransactionId}`,
        'REFUND_COMPLETED',
        row.orderId ?? paymentTransactionId,
        { paymentTransactionId, orderId: row.orderId ?? null, providerRefundId: result.providerRefundId, providerAmount: amount.value, currency: amount.currency },
      );
      await this.cases.closeRefunded(client, row.attemptId ?? null, 'Đã hoàn tiền PayPal, mã ' + result.providerRefundId);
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
}
