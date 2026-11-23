import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Database } from '../database';
import { requireRole, StaffUser } from '../staff/auth';
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Common. Dùng Order, Invoice, InvoiceItem, PaymentTransaction, MediaProduct, RefundTransaction,
 *   OutboxEvent và UserAccount/Role với các luồng xử lý mua hàng, tồn kho, nhân viên và outbox.
 * - Control. decision chọn có hoàn tồn và phát sinh refund hay không. Gateway trên giao dịch chọn
 *   việc tạo refund PayPal.
 * - Stamp. Nhận StaffUser từ OrderReviewController. requireRole chỉ cần roleName, decide còn dùng
 *   userId.
 * - Data. Nhận page/orderId/reason và dùng định danh để tải thông tin.
 * - External. Gọi Database.pool/transaction và SQL theo schema PostgreSQL.
 *
 * Cohesion - Communicational. pending, details và decide dùng chung đơn hàng, hóa đơn và dữ liệu
 * thanh toán của đơn.
 */
@Injectable()
export class OrderReview {
  constructor(private readonly db: Database) {}
  async pending(actor: StaffUser, page = 1) {
    requireRole(actor, 'PRODUCT_MANAGER');
    if (!Number.isInteger(page) || page < 1 || page > 100000) throw new BadRequestException('Trang không hợp lệ.');
    return { page, pageSize: 30, items: (await this.db.pool.query(`SELECT o.*,i."totalAmount",d."receiverName",d."province" FROM "Order" o
      JOIN "Invoice" i USING ("invoiceId") JOIN "DeliveryInfo" d USING ("deliveryInfoId") WHERE o."status"='PENDING' ORDER BY o."orderId" LIMIT 30 OFFSET $1`, [(page - 1) * 30])).rows };
  }
  async details(actor: StaffUser, orderId: number) {
    requireRole(actor, 'PRODUCT_MANAGER');
    const order = (await this.db.pool.query(`SELECT o.*,i."totalAmount",row_to_json(d) AS delivery FROM "Order" o JOIN "Invoice" i USING ("invoiceId") JOIN "DeliveryInfo" d USING ("deliveryInfoId") WHERE o."orderId"=$1`, [orderId])).rows[0];
    if (!order) throw new NotFoundException('Không tìm thấy đơn hàng.');
    const items = (await this.db.pool.query('SELECT * FROM "InvoiceItem" WHERE "invoiceId"=$1 ORDER BY "invoiceItemId"', [order.invoiceId])).rows;
    const payment = (await this.db.pool.query('SELECT "gateway","providerTransactionId","amount","currency","providerAmount" FROM "PaymentTransaction" WHERE "invoiceId"=$1', [order.invoiceId])).rows[0];
    const refund = (await this.db.pool.query('SELECT r."status",r."providerRefundId" FROM "RefundTransaction" r JOIN "PaymentTransaction" t USING ("paymentTransactionId") WHERE t."invoiceId"=$1', [order.invoiceId])).rows[0];
    return { ...order, items, payment, refund: refund ?? null };
  }
  async decide(actor: StaffUser, orderId: number, decision: 'APPROVED' | 'REJECTED', reason = '') {
    requireRole(actor, 'PRODUCT_MANAGER');
    if (!['APPROVED', 'REJECTED'].includes(decision) || typeof reason !== 'string' || reason.length > 255 || (decision === 'REJECTED' && !reason.trim())) throw new BadRequestException('Từ chối đơn hàng cần lý do hợp lệ.');
    return this.db.transaction(async client => {
      const authorized = (await client.query('SELECT u."userId",r."roleName" FROM "UserAccount" u JOIN "Role" r USING ("roleId") WHERE u."userId"=$1 AND u."status"=\'ACTIVE\' FOR UPDATE OF u', [actor.userId])).rows[0];
      requireRole(authorized, 'PRODUCT_MANAGER');
      const order = (await client.query('SELECT * FROM "Order" WHERE "orderId"=$1 FOR UPDATE', [orderId])).rows[0];
      if (!order) throw new NotFoundException('Không tìm thấy đơn hàng.');
      if (order.status === decision) return { orderId, status: decision };
      if (order.status !== 'PENDING') throw new ConflictException('Đơn hàng đã được xử lý.');
      await client.query('UPDATE "Order" SET "status"=$2,"userId"=$3,"reviewedAt"=CURRENT_TIMESTAMP,"rejectionReason"=$4 WHERE "orderId"=$1', [orderId, decision, actor.userId, decision === 'REJECTED' ? reason.trim() : null]);
      if (decision === 'REJECTED') {
        const items = (await client.query('SELECT * FROM "InvoiceItem" WHERE "invoiceId"=$1 ORDER BY "productId"', [order.invoiceId])).rows;
        for (const item of items) {
          // A rejected, unfulfilled sale restores logical stock once. Missing/damaged physical stock uses UC12.
          if (item.productId !== null) await client.query('UPDATE "MediaProduct" SET "stockQuantity"="stockQuantity"+$2,"status"=CASE WHEN "status"=\'OUT_OF_STOCK\' THEN \'AVAILABLE\' ELSE "status" END WHERE "productId"=$1', [item.productId, item.quantity]);
        }
        const paid = (await client.query('SELECT * FROM "PaymentTransaction" WHERE "invoiceId"=$1', [order.invoiceId])).rows[0];
        if (paid?.gateway === 'PAYPAL') {
          await client.query(`INSERT INTO "RefundTransaction" ("paymentTransactionId","refundRequestId","amount","providerAmount","currency") VALUES ($1,$2,$3,$4,$5) ON CONFLICT ("paymentTransactionId") DO NOTHING`, [paid.paymentTransactionId, randomUUID(), paid.amount, paid.providerAmount, paid.currency]);
          await client.query(`INSERT INTO "OutboxEvent" ("dedupKey","eventType","aggregateId","payload") VALUES ($1,'PAYPAL_REFUND',$2,$3) ON CONFLICT ("dedupKey") DO NOTHING`, ['refund:' + paid.paymentTransactionId, paid.paymentTransactionId, { paymentTransactionId: paid.paymentTransactionId }]);
        }
      }
      await client.query(`INSERT INTO "OutboxEvent" ("dedupKey","eventType","aggregateId","payload") VALUES ($1,'ORDER_DECISION',$2,$3) ON CONFLICT ("dedupKey") DO NOTHING`, ['order-decision:' + orderId, orderId, { decision, reason }]);
      return { orderId, status: decision };
    });
  }
}
