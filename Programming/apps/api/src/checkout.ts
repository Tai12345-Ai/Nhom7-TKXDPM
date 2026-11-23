import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException, Optional, ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { isUUID, validateSync } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { Database } from './database';
import { Cart } from './cart';
import { DeliveryInput, PHONE_PATTERN } from './dto';
import { calculateTotals, money } from './money';
import { PAYMENT_APPLICATION, PaymentApplication } from './payments/payment-application';
import { Gateway } from './payments/payment.types';

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Common. SQL trên CheckoutSession, Invoice, InvoiceAccess, InvoiceItem, DeliveryInfo và
 *   PaymentAttempt nối trạng thái với Cart, Sessions, AIMSPaymentService, OrderFinalizer,
 *   OrderReview và OutboxDispatcher.
 * - Control. Truyền lock=true cho Cart.lines trong create. pay chuyển Gateway tới
 *   PaymentApplication.initiate để chọn phương thức.
 * - Stamp. Cart.lines trả toàn hàng sản phẩm và dữ liệu giỏ. Checkout chỉ dùng các trường để tính
 *   phí và tạo snapshot. totals nội bộ chỉ dùng province từ DeliveryInput.
 * - Data. Dùng các trường DeliveryInput để xác thực/chuẩn hóa. calculateTotals nhận giá, số lượng,
 *   cân nặng và tỉnh. money nhận từng giá trị tiền.
 * - External. Giữ giao dịch SQL qua Database.transaction. Các thao tác đọc dùng Database.pool. DTO
 *   được chuyển và kiểm tra qua class-transformer/class-validator.
 *
 * Cohesion - Sequential. create chuẩn hóa thông tin giao hàng, lấy dòng giỏ, tính tổng, lưu
 * snapshot và dùng invoiceId để đọc lại. quote tính trước và pay chuyển hóa đơn đã có sang cổng.
 */
@Injectable()
export class Checkout {
  constructor(private readonly db: Database, private readonly cart: Cart,
    @Optional() @Inject(PAYMENT_APPLICATION) private readonly payments?: PaymentApplication) {}
  private delivery(input: DeliveryInput) {
    input = plainToInstance(DeliveryInput, input);
    const errors = validateSync(input);
    if (errors.length) throw new BadRequestException(errors.flatMap(e => Object.values(e.constraints ?? {})).join(' '));
    if (typeof input.phoneNumber !== 'string' || !PHONE_PATTERN.test(input.phoneNumber)) throw new BadRequestException('Số điện thoại không đúng định dạng.');
    const phoneNumber = input.phoneNumber.replace(/[ .-]/g, '');
    return {
      receiverName: input.receiverName, phoneNumber, province: input.province,
      address: input.address, email: input.email,
      shippingInstructions: input.shippingInstructions ?? '',
    };
  }
  pay(sessionId: string, invoiceId: number, gateway: Gateway = 'VIETQR') {
    if (!this.payments) throw new ServiceUnavailableException('Chưa cấu hình dịch vụ thanh toán.');
    return this.payments.initiate(sessionId, invoiceId, gateway);
  }
  private totals(lines: any[], input: DeliveryInput) {
    if (!lines.length) throw new BadRequestException('Giỏ hàng trống.');
    if (lines.some(line => !line.available)) throw new ConflictException('Tồn kho đã thay đổi. Vui lòng kiểm tra lại giỏ hàng.');
    try { return calculateTotals(lines.map(line => ({ unitPriceExVAT: line.currentPrice, quantity: line.quantity, weight: Number(line.weight) })), input.province); }
    catch { throw new BadRequestException('Không thể tính phí giao hàng từ thông tin giỏ hàng.'); }
  }
  async quote(session: string, input: DeliveryInput) {
    this.delivery(input);
    const items = await this.cart.lines(this.db.pool, session);
    return this.totals(items, input);
  }
  async create(session: string, input: DeliveryInput, key: string) {
    if (!isUUID(key)) throw new BadRequestException('Thiếu hoặc sai Idempotency-Key.');
    const delivery = this.delivery(input);
    const hash = createHash('sha256').update(JSON.stringify(delivery)).digest('hex');
    const id = await this.db.transaction(async client => {
      const sessionRow = (await client.query('SELECT "sessionId","cartVersion" FROM "CheckoutSession" WHERE "sessionId"=$1 FOR UPDATE', [session])).rows[0];
      if (!sessionRow) throw new NotFoundException('Không tìm thấy phiên mua hàng.');
      const previous = (await client.query('SELECT "invoiceId","bodyHash" FROM "InvoiceAccess" WHERE "sessionId"=$1 AND "requestKey"=$2', [session, key])).rows[0];
      if (previous) {
        if (previous.bodyHash !== hash) throw new ConflictException('Mã gửi lại đã được dùng cho thông tin giao hàng khác.');
        return previous.invoiceId;
      }
      const active = await client.query(`SELECT 1 FROM "PaymentAttempt" p JOIN "InvoiceAccess" a USING ("invoiceId") WHERE a."sessionId"=$1 AND p."state" IN ('INITIATING','PENDING','UNKNOWN') LIMIT 1`, [session]);
      if (active.rowCount) throw new ConflictException('Có một thanh toán đang chờ xác nhận. Vui lòng kiểm tra trước khi tạo hóa đơn mới.');
      const items = await this.cart.lines(client, session, true);
      const totals = this.totals(items, input);
      await client.query(`UPDATE "Invoice" SET "status"='CANCELLED' WHERE "status"='PENDING' AND "invoiceId" IN (SELECT "invoiceId" FROM "InvoiceAccess" WHERE "sessionId"=$1)`, [session]);
      const info = await client.query('INSERT INTO "DeliveryInfo" ("receiverName","phoneNumber","province","address","email","shippingInstructions") VALUES ($1,$2,$3,$4,$5,$6) RETURNING "deliveryInfoId"', Object.values(delivery));
      const invoice = await client.query('INSERT INTO "Invoice" ("deliveryInfoId","subtotalExVAT","vatAmount","subtotalIncVAT","deliveryFee","totalAmount") VALUES ($1,$2,$3,$4,$5,$6) RETURNING "invoiceId"', [info.rows[0].deliveryInfoId, totals.subtotalExVAT, totals.vatAmount, totals.subtotalIncVAT, totals.deliveryFee, totals.totalAmount]);
      const invoiceId = invoice.rows[0].invoiceId;
      for (const item of items) await client.query('INSERT INTO "InvoiceItem" ("invoiceId","productId","productIdSnapshot","productTitleSnapshot","unitPriceExVAT","quantity","lineAmount") VALUES ($1,$2,$2,$3,$4,$5,$6)', [invoiceId, item.productId, item.title, item.currentPrice, item.quantity, item.lineAmount]);
      await client.query('INSERT INTO "InvoiceAccess" ("invoiceId","sessionId","requestKey","bodyHash","calculation","cartVersion") VALUES ($1,$2,$3,$4,$5,$6)', [invoiceId, session, key, hash, totals, sessionRow.cartVersion]);
      return invoiceId;
    });
    return this.get(session, id);
  }
  async get(session: string, id: number) {
    const result = await this.db.pool.query(`SELECT i.*,a."calculation",row_to_json(d) AS delivery FROM "Invoice" i JOIN "InvoiceAccess" a USING ("invoiceId") JOIN "DeliveryInfo" d ON d."deliveryInfoId"=i."deliveryInfoId" WHERE i."invoiceId"=$1 AND a."sessionId"=$2`, [id, session]);
    const row = result.rows[0];
    if (!row) throw new NotFoundException('Không tìm thấy hóa đơn trong phiên mua hàng này.');
    const items = await this.db.pool.query('SELECT COALESCE("productId","productIdSnapshot") AS "productId","productTitleSnapshot" AS title,"unitPriceExVAT","quantity","lineAmount" FROM "InvoiceItem" WHERE "invoiceId"=$1 ORDER BY "invoiceItemId"', [id]);
    return { invoiceId: row.invoiceId, status: row.status, finalizationState: row.finalizationState, delivery: row.delivery, totals: row.calculation, items: items.rows.map(item => ({ ...item, unitPriceExVAT: money(item.unitPriceExVAT), lineAmount: money(item.lineAmount) })) };
  }
}
