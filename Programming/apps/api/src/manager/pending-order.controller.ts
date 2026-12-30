import { Injectable } from '@nestjs/common';
import { Database } from '../infrastructure/database';
import { InvalidInputException, ResourceNotFoundException } from '../exceptions/aims.exceptions';
import { PAID_AMOUNT_CASE_REASONS } from '../payments/payment.types';
import { requireRole, StaffUser } from '../staff/staff-authorization';
import { OrderReviewService } from './order-review.service';
import { RefundService } from './refund.service';

const PAGE_SIZE = 30;
const STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'ALL'];

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. listPendingOrders nhận actor, trang và trạng thái cần lọc (mặc định PENDING); viewOrderDetails/approveOrder/rejectOrder nhận actor,
 *   orderId (và lý do khi từ chối).
 * - DI. Quyết định giao cho OrderReviewService, thử hoàn tiền lại giao cho RefundService.
 * - Common. Đọc Order/Invoice/DeliveryInfo/PaymentTransaction/RefundTransaction theo schema.
 *
 * Cohesion - Communicational. Các operation cùng làm việc trên danh sách đơn chờ duyệt của PM.
 */
/**
 * Lab 12 - SOLID · PIC: Trần Hoài Nam (UC14, UC15), Ngô Vũ Minh (UC16, UC17, UC18)
 * [SRP] Đạt (đọc danh sách/chi tiết đơn, ủy quyền quyết định). [OCP][LSP][ISP] Không vi phạm.
 * [DIP-01] CHẤP NHẬN. SQL nằm ngay trong lớp vì hệ thống chỉ chạy PostgreSQL; thêm repository lúc này chỉ tăng số lớp mà chưa có hiện thực thứ hai (SDD 5.3.2).
 */
@Injectable()
export class PendingOrderController {
  constructor(private readonly db: Database, private readonly reviews: OrderReviewService, private readonly refunds: RefundService) {}
  async listPendingOrders(actor: StaffUser, page = 1, status = 'PENDING') {
    requireRole(actor, 'PRODUCT_MANAGER');
    if (!Number.isInteger(page) || page < 1 || page > 100000) throw new InvalidInputException('Trang không hợp lệ.');
    if (!STATUSES.includes(status)) throw new InvalidInputException('Trạng thái đơn hàng không hợp lệ.');
    const total = (await this.db.query('SELECT COUNT(*)::int AS "total" FROM "Order" WHERE ($1=\'ALL\' OR "status"=$1)', [status])).rows[0]?.total ?? 0;
    const items = (await this.db.query(`SELECT o.*,i."totalAmount",d."receiverName",d."province" FROM "Order" o
      JOIN "Invoice" i USING ("invoiceId") JOIN "DeliveryInfo" d USING ("deliveryInfoId") WHERE ($2='ALL' OR o."status"=$2) ORDER BY CASE WHEN $2='PENDING' THEN o."orderId" ELSE -o."orderId" END LIMIT ${PAGE_SIZE} OFFSET $1`, [(page - 1) * PAGE_SIZE, status])).rows;
    return { page, pageSize: PAGE_SIZE, total, status, items };
  }
  async viewOrderDetails(actor: StaffUser, orderId: number) {
    requireRole(actor, 'PRODUCT_MANAGER');
    const order = (await this.db.query(`SELECT o.*,i."totalAmount",row_to_json(d) AS delivery FROM "Order" o JOIN "Invoice" i USING ("invoiceId") JOIN "DeliveryInfo" d USING ("deliveryInfoId") WHERE o."orderId"=$1`, [orderId])).rows[0];
    if (!order) throw new ResourceNotFoundException('Không tìm thấy đơn hàng.');
    const items = (await this.db.query('SELECT * FROM "InvoiceItem" WHERE "invoiceId"=$1 ORDER BY "invoiceItemId"', [order.invoiceId])).rows;
    const payment = (await this.db.query('SELECT "gateway","providerTransactionId","amount","currency","providerAmount" FROM "PaymentTransaction" WHERE "invoiceId"=$1', [order.invoiceId])).rows[0];
    const refund = (await this.db.query('SELECT r."status",r."providerRefundId" FROM "RefundTransaction" r JOIN "PaymentTransaction" t USING ("paymentTransactionId") WHERE t."invoiceId"=$1', [order.invoiceId])).rows[0];
    const email = (await this.db.query('SELECT "state" FROM "OutboxEvent" WHERE "dedupKey"=$1', ['order-decision:' + orderId])).rows[0];
    const bankRefund = (await this.db.query(`SELECT c."caseId"::int AS "caseId",c."status",c."resolution",c."resolutionNote" FROM "ReconciliationCase" c JOIN "PaymentAttempt" a USING ("attemptId") WHERE a."invoiceId"=$1
      AND (c."reason"='BANK_REFUND_REQUIRED' OR (c."resolution"='MANUAL_REFUND' AND c."reason"=ANY($2::text[]))) ORDER BY c."caseId" DESC LIMIT 1`, [order.invoiceId, [...PAID_AMOUNT_CASE_REASONS]])).rows[0];
    return { ...order, items, payment, refund: refund ?? null, bankRefund: bankRefund ?? null, decisionEmailState: email?.state ?? null };
  }
  approveOrder(actor: StaffUser, orderId: number) { return this.reviews.approve(actor, orderId); }
  rejectOrder(actor: StaffUser, orderId: number, reason: string) { return this.reviews.reject(actor, orderId, reason); }
  retryRefund(actor: StaffUser, orderId: number) { return this.refunds.retryRefundForOrder(actor, orderId); }
}
