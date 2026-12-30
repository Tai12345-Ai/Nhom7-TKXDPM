import { Injectable } from '@nestjs/common';
import { Database, Queryable } from '../infrastructure/database';
import { InvalidInputException, InvalidOrderStateException, ResourceNotFoundException } from '../exceptions/aims.exceptions';
import { enqueueOutboxEvent } from '../notifications/outbox-events';
import { ReconciliationRecorder } from '../payments/reconciliation-recorder';
import { requireActiveRole, requireRole, StaffUser } from '../staff/staff-authorization';
import { RefundService } from './refund.service';

type Decision = 'APPROVED' | 'REJECTED';

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. approve nhận actor và orderId; reject nhận thêm lý do. Đã bỏ decide(decision) — control coupling qua cờ
 *   APPROVED/REJECTED — bằng hai operation approve/reject như class design.
 * - DI. Hoàn tiền giao cho RefundService, hồ sơ đối soát giao cho ReconciliationRecorder.
 * - Common. Order, InvoiceItem, MediaProduct, PaymentTransaction, RefundTransaction theo schema;
 *   sự kiện qua enqueueOutboxEvent.
 *
 * Cohesion - Functional. Ra quyết định cho đơn đang chờ (UC16, UC17).
 */
/**
 * Lab 12 - Design Principles (SOLID) · PIC: Ngô Vũ Minh (UC16, UC17, UC18)
 *
 * [SRP-03] ĐÃ SỬA. Thực thi hoàn tiền (UC18) tách sang RefundService; lớp chỉ đổi trạng thái đơn, hoàn tồn và phát sự kiện.
 * [OCP-03] CHẤP NHẬN. compensateRejected chọn hoàn tự động (PayPal) hay thủ công (VietQR). Mới có hai cổng và chỉ một cổng
 *   có API hoàn tiền nên một câu if dễ đọc hơn một bộ RefundPolicy; tách khi có cổng thứ hai hoàn tự động.
 */
@Injectable()
export class OrderReviewService {
  constructor(private readonly db: Database, private readonly refunds: RefundService, private readonly cases: ReconciliationRecorder) {}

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
      if (row) await this.refunds.retryRefund(row.paymentTransactionId);
    } catch { /* đã ghi trạng thái, hồ sơ đối soát và cảnh báo trong RefundService */ }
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
    if (paid?.gateway === 'PAYPAL') {
      await this.refunds.requestRefund(client, paid.paymentTransactionId);
    } else if (paid) {
      // Chuyển khoản VietQR không có API hoàn tiền: mở hồ sơ để Product Manager chuyển trả và ghi mã giao dịch.
      await this.cases.open(client, paid.attemptId, 'BANK_REFUND_REQUIRED', { amount: Number(paid.amount), currency: paid.currency, providerTransactionId: paid.providerTransactionId, content: paid.content }, 'bank-refund:' + paid.paymentTransactionId);
    }
  }
}
