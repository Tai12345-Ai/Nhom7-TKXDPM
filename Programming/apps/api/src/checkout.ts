import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { isUUID } from 'class-validator';
import { PoolClient } from 'pg';
import { Database } from './database';
import { Cart } from './cart';
import { DeliveryInput } from './dto';
import { calculateTotals, money } from './money';

@Injectable()
export class Checkout {
  constructor(private readonly db: Database, private readonly cart: Cart) {}
  private delivery(input: DeliveryInput) {
    const phoneNumber = input.phoneNumber.replace(/[ .-]/g, '');
    if (!/^0\d{9}$/.test(phoneNumber)) throw new BadRequestException('Số điện thoại phải có 10 chữ số, bắt đầu bằng 0.');
    return { receiverName: input.receiverName, phoneNumber, province: input.province, address: input.address, email: input.email, shippingInstructions: input.shippingInstructions ?? '' };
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
      await client.query('SELECT "sessionId" FROM "CheckoutSession" WHERE "sessionId"=$1 FOR UPDATE', [session]);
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
      for (const item of items) await client.query('INSERT INTO "InvoiceItem" ("invoiceId","productId","productTitleSnapshot","unitPriceExVAT","quantity","lineAmount") VALUES ($1,$2,$3,$4,$5,$6)', [invoiceId, item.productId, item.title, item.currentPrice, item.quantity, item.lineAmount]);
      await client.query('INSERT INTO "InvoiceAccess" ("invoiceId","sessionId","requestKey","bodyHash","calculation") VALUES ($1,$2,$3,$4,$5)', [invoiceId, session, key, hash, totals]);
      return invoiceId;
    });
    return this.get(session, id);
  }
  async get(session: string, id: number) {
    const result = await this.db.pool.query(`SELECT i.*,a."calculation",row_to_json(d) AS delivery FROM "Invoice" i JOIN "InvoiceAccess" a USING ("invoiceId") JOIN "DeliveryInfo" d ON d."deliveryInfoId"=i."deliveryInfoId" WHERE i."invoiceId"=$1 AND a."sessionId"=$2`, [id, session]);
    const row = result.rows[0];
    if (!row) throw new NotFoundException('Không tìm thấy hóa đơn trong phiên mua hàng này.');
    const items = await this.db.pool.query('SELECT "productId","productTitleSnapshot" AS title,"unitPriceExVAT","quantity","lineAmount" FROM "InvoiceItem" WHERE "invoiceId"=$1 ORDER BY "invoiceItemId"', [id]);
    return { invoiceId: row.invoiceId, status: row.status, finalizationState: row.finalizationState, delivery: row.delivery, totals: row.calculation, items: items.rows.map(item => ({ ...item, unitPriceExVAT: money(item.unitPriceExVAT), lineAmount: money(item.lineAmount) })) };
  }
}
