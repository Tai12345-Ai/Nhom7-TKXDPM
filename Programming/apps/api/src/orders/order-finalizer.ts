import { Injectable } from '@nestjs/common';
import { InsufficientStockException } from '../exceptions/aims.exceptions';
import { Queryable } from '../infrastructure/database';
import { enqueueOutboxEvent } from '../notifications/outbox-events';
import type { IOrderFinalizer, PaidInvoice } from './order-finalizer.port';
import { StockReservationService } from '../products/stock-reservation.service';

/**
 * Chốt đơn sau khi tiền đã được xác nhận (UC08 bước 10-13): trừ tồn, bớt giỏ, tạo Order, ghi email hóa đơn.
 *
 * Lab 11 - Coupling: Data (invoiceId, attemptId, sessionId đều được dùng); Common theo schema đơn hàng. Cohesion: Sequential.
 * Lab 12 - [SRP-01] ĐÃ SỬA: tách khỏi PlaceOrderController. [DIP] Đạt: payments và manager chỉ biết IOrderFinalizer.
 * Nằm ở package orders (không ở customer) để customer và payments không phụ thuộc vòng lẫn nhau.
 */
@Injectable()
export class OrderFinalizer implements IOrderFinalizer {
  constructor(private readonly stock: StockReservationService) {}

  /**
   * Called by AIMSPaymentService inside the payment-record transaction, after session/invoice/attempt
   * locks and evidence validation. Throws InsufficientStockException so the caller can keep the payment
   * as PAID + NEEDS_REVIEW (Q9).
   */
  async finalizePaidOrder(client: Queryable, paid: PaidInvoice): Promise<{ orderId: number }> {
    const items = (await client.query('SELECT * FROM "InvoiceItem" WHERE "invoiceId"=$1 ORDER BY "productId"', [paid.invoiceId])).rows;
    for (const item of items) {
      const updated = await client.query(`UPDATE "MediaProduct" SET "stockQuantity"="stockQuantity"-$2,
        "status"=CASE WHEN "status"='DEACTIVATED' THEN "status" WHEN "stockQuantity"=$2 THEN 'OUT_OF_STOCK' ELSE 'AVAILABLE' END
        WHERE "productId"=$1 AND "stockQuantity">=$2 RETURNING "productId"`, [item.productId, item.quantity]);
      if (updated.rowCount !== 1) throw new InsufficientStockException('Không đủ tồn kho để hoàn tất đơn đã thanh toán.');
      // Remove only purchased quantities; products added during payment are retained.
      await client.query('DELETE FROM "CartLine" WHERE "sessionId"=$1 AND "productId"=$2 AND "quantity"<=$3', [paid.sessionId, item.productId, item.quantity]);
      await client.query('UPDATE "CartLine" SET "quantity"="quantity"-$3 WHERE "sessionId"=$1 AND "productId"=$2 AND "quantity">$3', [paid.sessionId, item.productId, item.quantity]);
    }
    await this.stock.consume(client, paid.attemptId);
    const orderId = (await client.query('INSERT INTO "Order" ("invoiceId","status") VALUES ($1,\'PENDING\') RETURNING "orderId"', [paid.invoiceId])).rows[0].orderId;
    await client.query('UPDATE "Invoice" SET "status"=\'PAID\',"finalizationState"=\'COMPLETED\' WHERE "invoiceId"=$1', [paid.invoiceId]);
    await client.query('UPDATE "CheckoutSession" SET "cartVersion"="cartVersion"+1 WHERE "sessionId"=$1', [paid.sessionId]);
    await enqueueOutboxEvent(client, `invoice-email:${paid.invoiceId}`, 'INVOICE_EMAIL', paid.invoiceId, { invoiceId: paid.invoiceId, orderId });
    return { orderId };
  }
}
