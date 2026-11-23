import { Injectable } from '@nestjs/common';
import { PoolClient } from 'pg';
import { InvalidPaymentException } from '../payments/payment.exceptions';

/** Called inside the payment-record transaction, after session/invoice/attempt locks and evidence validation. */
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Common. Cập nhật MediaProduct, CartLine, CheckoutSession, StockReservation, Invoice, Order và
 *   OutboxEvent do nhiều luồng sử dụng.
 * - Data. AIMSPaymentService truyền invoiceId, attemptId và sessionId, cả ba đều được dùng.
 *   InvalidPaymentException báo lỗi khi cập nhật tồn kho thất bại.
 * - External. Dùng query của PoolClient. Hợp đồng gọi yêu cầu client đang trong transaction với
 *   khóa đã được AIMSPaymentService lấy.
 *
 * Cohesion - Functional. Hoàn tất đúng một đơn sau khi có bằng chứng thanh toán hợp lệ trong cùng
 * giao dịch với bản ghi thanh toán.
 */
@Injectable()
export class OrderFinalizer {
  async finalizePayment(client: PoolClient, payment: { invoiceId: number; attemptId: number; sessionId: string }) {
    const items = (await client.query('SELECT * FROM "InvoiceItem" WHERE "invoiceId"=$1 ORDER BY "productId"', [payment.invoiceId])).rows;
    for (const item of items) {
      const updated = await client.query(`UPDATE "MediaProduct" SET "stockQuantity"="stockQuantity"-$2,
        "status"=CASE WHEN "status"='DEACTIVATED' THEN "status" WHEN "stockQuantity"=$2 THEN 'OUT_OF_STOCK' ELSE 'AVAILABLE' END
        WHERE "productId"=$1 AND "stockQuantity">=$2 RETURNING "productId"`, [item.productId, item.quantity]);
      if (updated.rowCount !== 1) throw new InvalidPaymentException();
      // Remove only purchased quantities; products added during payment are retained.
      await client.query('DELETE FROM "CartLine" WHERE "sessionId"=$1 AND "productId"=$2 AND "quantity"<=$3', [payment.sessionId, item.productId, item.quantity]);
      await client.query('UPDATE "CartLine" SET "quantity"="quantity"-$3 WHERE "sessionId"=$1 AND "productId"=$2 AND "quantity">$3', [payment.sessionId, item.productId, item.quantity]);
    }
    await client.query('UPDATE "StockReservation" SET "state"=\'CONSUMED\' WHERE "attemptId"=$1 AND "state"=\'HELD\'', [payment.attemptId]);
    const order = await client.query('INSERT INTO "Order" ("invoiceId","status") VALUES ($1,\'PENDING\') RETURNING "orderId"', [payment.invoiceId]);
    await client.query('UPDATE "Invoice" SET "status"=\'PAID\',"finalizationState"=\'COMPLETED\' WHERE "invoiceId"=$1', [payment.invoiceId]);
    await client.query('UPDATE "CheckoutSession" SET "cartVersion"="cartVersion"+1 WHERE "sessionId"=$1', [payment.sessionId]);
    await client.query(`INSERT INTO "OutboxEvent" ("dedupKey","eventType","aggregateId","payload")
      VALUES ($1,'INVOICE_EMAIL',$2,$3) ON CONFLICT ("dedupKey") DO NOTHING`, [`invoice-email:${payment.invoiceId}`, payment.invoiceId, { invoiceId: payment.invoiceId, orderId: order.rows[0].orderId }]);
    return { orderId: order.rows[0].orderId };
  }
}
