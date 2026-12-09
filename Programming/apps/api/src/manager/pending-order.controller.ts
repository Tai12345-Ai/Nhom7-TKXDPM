import { Injectable } from '@nestjs/common';
import { Database } from '../infrastructure/database';
import { InvalidInputException, ResourceNotFoundException } from '../exceptions/aims.exceptions';
import { requireRole, StaffUser } from '../staff/staff-authorization';
import { OrderReviewService } from './order-review.service';

const PAGE_SIZE = 30;

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. listPendingOrders nhận actor và trang; viewOrderDetails/approveOrder/rejectOrder nhận actor,
 *   orderId (và lý do khi từ chối).
 * - DI. Quyết định giao cho OrderReviewService (PendingOrderController ..> OrderReviewService).
 * - Common. Đọc Order/Invoice/DeliveryInfo/PaymentTransaction/RefundTransaction theo schema.
 *
 * Cohesion - Communicational. Các operation cùng làm việc trên danh sách đơn chờ duyệt của PM.
 */
/**
 * Lab 12 - SOLID · PIC: Ngô Vũ Minh (UC17/UC18)
 * [SRP] Đạt (đọc danh sách/chi tiết đơn, ủy quyền quyết định). [OCP][LSP][ISP] Không vi phạm.
 * [DIP-01/04] VI PHẠM nhẹ. Phụ thuộc Database (SQL 5 bảng) và lớp cụ thể OrderReviewService.
 *   → Cải tiến: IPendingOrderQuery cho phần đọc; IOrderReview {approve, reject, retryRefundForOrder}.
 */
@Injectable()
export class PendingOrderController {
  constructor(private readonly db: Database, private readonly reviews: OrderReviewService) {}
  async listPendingOrders(actor: StaffUser, page = 1) {
    requireRole(actor, 'PRODUCT_MANAGER');
    if (!Number.isInteger(page) || page < 1 || page > 100000) throw new InvalidInputException('Trang không hợp lệ.');
    const items = (await this.db.query(`SELECT o.*,i."totalAmount",d."receiverName",d."province" FROM "Order" o
      JOIN "Invoice" i USING ("invoiceId") JOIN "DeliveryInfo" d USING ("deliveryInfoId") WHERE o."status"='PENDING' ORDER BY o."orderId" LIMIT ${PAGE_SIZE} OFFSET $1`, [(page - 1) * PAGE_SIZE])).rows;
    return { page, pageSize: PAGE_SIZE, items };
  }
  async viewOrderDetails(actor: StaffUser, orderId: number) {
    requireRole(actor, 'PRODUCT_MANAGER');
    const order = (await this.db.query(`SELECT o.*,i."totalAmount",row_to_json(d) AS delivery FROM "Order" o JOIN "Invoice" i USING ("invoiceId") JOIN "DeliveryInfo" d USING ("deliveryInfoId") WHERE o."orderId"=$1`, [orderId])).rows[0];
    if (!order) throw new ResourceNotFoundException('Không tìm thấy đơn hàng.');
    const items = (await this.db.query('SELECT * FROM "InvoiceItem" WHERE "invoiceId"=$1 ORDER BY "invoiceItemId"', [order.invoiceId])).rows;
    const payment = (await this.db.query('SELECT "gateway","providerTransactionId","amount","currency","providerAmount" FROM "PaymentTransaction" WHERE "invoiceId"=$1', [order.invoiceId])).rows[0];
    const refund = (await this.db.query('SELECT r."status",r."providerRefundId" FROM "RefundTransaction" r JOIN "PaymentTransaction" t USING ("paymentTransactionId") WHERE t."invoiceId"=$1', [order.invoiceId])).rows[0];
    return { ...order, items, payment, refund: refund ?? null };
  }
  approveOrder(actor: StaffUser, orderId: number) { return this.reviews.approve(actor, orderId); }
  rejectOrder(actor: StaffUser, orderId: number, reason: string) { return this.reviews.reject(actor, orderId, reason); }
  retryRefund(actor: StaffUser, orderId: number) { return this.reviews.retryRefundForOrder(actor, orderId); }
}
