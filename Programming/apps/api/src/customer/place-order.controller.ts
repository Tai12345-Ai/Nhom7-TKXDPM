import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { isUUID, validateSync } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { Database, Queryable } from '../infrastructure/database';
import { validationMessages } from '../infrastructure/validation-messages';
import { money } from '../entities/money';
import {
  InsufficientStockException, InvalidDeliveryInfoException, InvalidInputException, InvalidOrderStateException, ResourceNotFoundException,
} from '../exceptions/aims.exceptions';
import { enqueueOutboxEvent } from '../notifications/outbox-events';
import type { IOrderFinalizer, PaidInvoice } from '../payments/payment.ports';
import { CartController, CartLine } from './cart.controller';
import { DeliveryInput, PHONE_PATTERN } from './customer.dto';
import { calculateInvoiceTotals, InvoiceTotals } from './delivery-fee';

export interface DeliveryInfo { receiverName: string; phoneNumber: string; province: string; address: string; email: string; shippingInstructions: string }

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. validateDeliveryInfo nhận DeliveryInput; calculateDeliveryFee/prepareInvoice nhận sessionId
 *   và thông tin giao hàng; finalizePaidOrder nhận client transaction và PaidInvoice (invoiceId,
 *   attemptId, sessionId) — cả ba trường đều được dùng. calculateInvoiceTotals chỉ nhận giá, số
 *   lượng, khối lượng và tỉnh (trước đây nhận nguyên dòng giỏ - stamp coupling).
 * - Đã bỏ pay(gateway): control coupling chọn cổng thanh toán và phụ thuộc thừa sang payments.
 *   Thanh toán do PayOrderController đảm nhiệm. payments chỉ biết interface IOrderFinalizer (DIP).
 * - Common. SQL trên Invoice/InvoiceAccess/InvoiceItem/DeliveryInfo/Order theo hợp đồng schema.
 * - External. Database, class-validator/class-transformer.
 *
 * Cohesion - Sequential. prepareInvoice: chuẩn hóa giao hàng → khóa giỏ → tính tổng → lưu snapshot →
 * đọc lại hóa đơn. Mọi operation phục vụ đúng một use case UC08 Place Order.
 */
/**
 * Lab 12 - Design Principles (SOLID) · PIC: Dương Thanh Minh (UC08)
 *
 * [SRP-01] VI PHẠM. Lớp có ít nhất bốn lý do thay đổi: (1) quy tắc kiểm tra giao hàng
 *   (validateDeliveryInfo); (2) luồng lập hóa đơn và idempotency (prepareInvoice); (3) cấu trúc bốn bảng
 *   DeliveryInfo/Invoice/InvoiceItem/InvoiceAccess (saveInvoice, getInvoice); (4) chốt đơn sau thanh toán
 *   (finalizePaidOrder: trừ tồn, dọn giỏ, tạo Order, ghi outbox) do package payments gọi.
 *   Ảnh hưởng: đổi quy tắc tồn kho (UC11/UC17) hay schema hóa đơn đều buộc sửa và test lại lớp UC08.
 *   → Cải tiến: tách InvoiceRepository (saveInvoice/getInvoice), OrderFinalizer implements IOrderFinalizer
 *   (finalizePaidOrder) và DeliveryInfoValidator; PlaceOrderController chỉ điều phối quote → prepareInvoice.
 * [OCP] Đạt một phần. Tổng tiền tính qua calculateInvoiceTotals; quy tắc phí giao hàng xem OCP-04.
 * [LSP] Không có kế thừa. Hiện thực IOrderFinalizer giữ đúng hợp đồng (ném InsufficientStockException).
 * [ISP-05] VI PHẠM nhẹ. Phụ thuộc toàn bộ CartController (addItem/updateQuantity/removeItem/getCart) dù
 *   chỉ dùng readLines/lockLines/checkStock. → Cải tiến: interface ICartReader do PlaceOrder sở hữu.
 * [DIP-01/04/05] VI PHẠM. Phụ thuộc lớp cụ thể Database (SQL trực tiếp), CartController và hàm
 *   enqueueOutboxEvent (biết bảng OutboxEvent). Unit test phải giả lập theo chuỗi SQL.
 *   → Cải tiến: phụ thuộc IInvoiceRepository, ICartReader, IDomainEventPublisher; module inject bản
 *   PostgreSQL. Điểm đạt: payments chỉ biết IOrderFinalizer (interface do bên sử dụng định nghĩa).
 */
@Injectable()
export class PlaceOrderController implements IOrderFinalizer {
  // Lab 12 [DIP-01][DIP-04][ISP-05]: Database và CartController cụ thể → IInvoiceRepository, ICartReader.
  constructor(private readonly db: Database, private readonly cart: CartController) {}

  /** Returns the canonical delivery info; fails with InvalidDeliveryInfoException before any I/O. */
  validateDeliveryInfo(input: DeliveryInput): DeliveryInfo {
    const dto = plainToInstance(DeliveryInput, input);
    const errors = validateSync(dto);
    if (errors.length) throw new InvalidDeliveryInfoException(validationMessages(errors).join(' '));
    if (typeof dto.phoneNumber !== 'string' || !PHONE_PATTERN.test(dto.phoneNumber)) throw new InvalidDeliveryInfoException('Số điện thoại không đúng định dạng.');
    return {
      receiverName: dto.receiverName, phoneNumber: dto.phoneNumber.replace(/[ .-]/g, ''), province: dto.province,
      address: dto.address, email: dto.email, shippingInstructions: dto.shippingInstructions ?? '',
    };
  }

  /** Quote shown on the delivery form: VAT, delivery fee and free-shipping support for the current cart. */
  async calculateDeliveryFee(sessionId: string, input: DeliveryInput): Promise<InvoiceTotals> {
    const delivery = this.validateDeliveryInfo(input);
    return this.totals(await this.cart.readLines(this.db, sessionId), delivery.province);
  }

  /** Phí giao chỉ phụ thuộc giỏ hàng và tỉnh/thành nên khách thấy ngay khi chọn tỉnh, không cần điền xong biểu mẫu. */
  async calculateFeeForProvince(sessionId: string, province: string): Promise<InvoiceTotals> {
    return this.totals(await this.cart.readLines(this.db, sessionId), province);
  }

  private totals(lines: CartLine[], province: string): InvoiceTotals {
    if (!lines.length) throw new InvalidInputException('Giỏ hàng trống.');
    if (!this.cart.checkStock(lines)) throw new InsufficientStockException('Tồn kho đã thay đổi. Vui lòng kiểm tra lại giỏ hàng.');
    try { return calculateInvoiceTotals(lines.map(line => ({ unitPriceExVAT: line.currentPrice, quantity: line.quantity, weight: Number(line.weight) })), province); }
    catch { throw new InvalidInputException('Không thể tính phí giao hàng từ thông tin giỏ hàng.'); }
  }

  /** Idempotent per (session, Idempotency-Key): the same request body always returns the same invoice. */
  async prepareInvoice(sessionId: string, input: DeliveryInput, requestKey: string) {
    if (!isUUID(requestKey)) throw new InvalidInputException('Thiếu hoặc sai Idempotency-Key.');
    const delivery = this.validateDeliveryInfo(input);
    const bodyHash = createHash('sha256').update(JSON.stringify(delivery)).digest('hex');
    const invoiceId = await this.db.transaction(async client => {
      const session = (await client.query('SELECT "sessionId","cartVersion" FROM "CheckoutSession" WHERE "sessionId"=$1 FOR UPDATE', [sessionId])).rows[0];
      if (!session) throw new ResourceNotFoundException('Không tìm thấy phiên mua hàng.');
      const previous = (await client.query('SELECT "invoiceId","bodyHash" FROM "InvoiceAccess" WHERE "sessionId"=$1 AND "requestKey"=$2', [sessionId, requestKey])).rows[0];
      if (previous) {
        if (previous.bodyHash !== bodyHash) throw new InvalidOrderStateException('Mã gửi lại đã được dùng cho thông tin giao hàng khác.');
        return previous.invoiceId;
      }
      const blocking = await client.query(`SELECT 1 FROM "PaymentAttempt" p JOIN "InvoiceAccess" a USING ("invoiceId")
        WHERE a."sessionId"=$1 AND (p."state"='UNKNOWN' OR (p."state"='PENDING' AND p."captureState"<>'READY')
          OR (p."state"='INITIATING' AND p."createdAt">NOW()-INTERVAL '2 minutes')) LIMIT 1`, [sessionId]);
      if (blocking.rowCount) throw new InvalidOrderStateException('Có một thanh toán đang chờ xác nhận. Vui lòng kiểm tra trước khi tạo hóa đơn mới.');
      // Khách lập hóa đơn mới thì mã QR/giao dịch PayPal cũ chưa trả tiền bị thay thế và hàng được trả lại.
      const abandoned = (await client.query(`UPDATE "PaymentAttempt" SET "state"='SUPERSEDED'
        WHERE "state" IN ('INITIATING','PENDING') AND "captureState"='READY'
          AND "invoiceId" IN (SELECT "invoiceId" FROM "InvoiceAccess" WHERE "sessionId"=$1)
        RETURNING "attemptId"`, [sessionId])).rows;
      for (const row of abandoned) {
        await client.query('UPDATE "StockReservation" SET "state"=\'RELEASED\' WHERE "attemptId"=$1 AND "state"=\'HELD\'', [row.attemptId]);
      }
      const lines = await this.cart.lockLines(client, sessionId);
      const totals = this.totals(lines, delivery.province);
      await client.query(`UPDATE "Invoice" SET "status"='CANCELLED' WHERE "status"='PENDING' AND "invoiceId" IN (SELECT "invoiceId" FROM "InvoiceAccess" WHERE "sessionId"=$1)`, [sessionId]);
      return this.saveInvoice(client, { sessionId, requestKey, bodyHash, cartVersion: session.cartVersion }, delivery, lines, totals);
    });
    return this.getInvoice(sessionId, invoiceId);
  }

  // Lab 12 [SRP-01][DIP-01]: SQL lưu 4 bảng hóa đơn nằm trong control class → nên chuyển vào InvoiceRepository.
  private async saveInvoice(client: Queryable, access: { sessionId: string; requestKey: string; bodyHash: string; cartVersion: number },
    delivery: DeliveryInfo, lines: CartLine[], totals: InvoiceTotals): Promise<number> {
    const info = await client.query('INSERT INTO "DeliveryInfo" ("receiverName","phoneNumber","province","address","email","shippingInstructions") VALUES ($1,$2,$3,$4,$5,$6) RETURNING "deliveryInfoId"',
      [delivery.receiverName, delivery.phoneNumber, delivery.province, delivery.address, delivery.email, delivery.shippingInstructions]);
    const invoice = await client.query('INSERT INTO "Invoice" ("deliveryInfoId","subtotalExVAT","vatAmount","subtotalIncVAT","deliveryFee","totalAmount") VALUES ($1,$2,$3,$4,$5,$6) RETURNING "invoiceId"',
      [info.rows[0].deliveryInfoId, totals.subtotalExVAT, totals.vatAmount, totals.subtotalIncVAT, totals.deliveryFee, totals.totalAmount]);
    const invoiceId = invoice.rows[0].invoiceId;
    for (const line of lines) await client.query('INSERT INTO "InvoiceItem" ("invoiceId","productId","productIdSnapshot","productTitleSnapshot","unitPriceExVAT","quantity","lineAmount") VALUES ($1,$2,$2,$3,$4,$5,$6)',
      [invoiceId, line.productId, line.title, line.currentPrice, line.quantity, line.lineAmount]);
    await client.query('INSERT INTO "InvoiceAccess" ("invoiceId","sessionId","requestKey","bodyHash","calculation","cartVersion") VALUES ($1,$2,$3,$4,$5,$6)',
      [invoiceId, access.sessionId, access.requestKey, access.bodyHash, totals, access.cartVersion]);
    return invoiceId;
  }

  async getInvoice(sessionId: string, invoiceId: number) {
    const row = (await this.db.query(`SELECT i.*,a."calculation",row_to_json(d) AS delivery FROM "Invoice" i JOIN "InvoiceAccess" a USING ("invoiceId") JOIN "DeliveryInfo" d ON d."deliveryInfoId"=i."deliveryInfoId" WHERE i."invoiceId"=$1 AND a."sessionId"=$2`, [invoiceId, sessionId])).rows[0];
    if (!row) throw new ResourceNotFoundException('Không tìm thấy hóa đơn trong phiên mua hàng này.');
    const items = await this.db.query('SELECT COALESCE("productId","productIdSnapshot") AS "productId","productTitleSnapshot" AS title,"unitPriceExVAT","quantity","lineAmount" FROM "InvoiceItem" WHERE "invoiceId"=$1 ORDER BY "invoiceItemId"', [invoiceId]);
    return { invoiceId: row.invoiceId, status: row.status, finalizationState: row.finalizationState, delivery: row.delivery, totals: row.calculation,
      items: items.rows.map(item => ({ ...item, unitPriceExVAT: money(item.unitPriceExVAT), lineAmount: money(item.lineAmount) })) };
  }

  /**
   * Called by AIMSPaymentService inside the payment-record transaction, after session/invoice/attempt
   * locks and evidence validation. Throws InsufficientStockException so the caller can keep the payment
   * as PAID + NEEDS_REVIEW (Q9).
   */
  // Lab 12 [SRP-01]: chốt đơn (trừ tồn, dọn giỏ, tạo Order) là trách nhiệm riêng → tách OrderFinalizer implements IOrderFinalizer.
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
    await client.query('UPDATE "StockReservation" SET "state"=\'CONSUMED\' WHERE "attemptId"=$1 AND "state"=\'HELD\'', [paid.attemptId]);
    const orderId = (await client.query('INSERT INTO "Order" ("invoiceId","status") VALUES ($1,\'PENDING\') RETURNING "orderId"', [paid.invoiceId])).rows[0].orderId;
    await client.query('UPDATE "Invoice" SET "status"=\'PAID\',"finalizationState"=\'COMPLETED\' WHERE "invoiceId"=$1', [paid.invoiceId]);
    await client.query('UPDATE "CheckoutSession" SET "cartVersion"="cartVersion"+1 WHERE "sessionId"=$1', [paid.sessionId]);
    await enqueueOutboxEvent(client, `invoice-email:${paid.invoiceId}`, 'INVOICE_EMAIL', paid.invoiceId, { invoiceId: paid.invoiceId, orderId });
    return { orderId };
  }
}
