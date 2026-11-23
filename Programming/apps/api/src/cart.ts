import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { PoolClient } from 'pg';
import { Database } from './database';
import { money } from './money';

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Common. Dùng CheckoutSession, CartLine, MediaProduct và StockReservation trực tiếp cùng
 *   Checkout, AIMSPaymentService, ProductManager, OrderFinalizer và OrderReview theo bảng dùng
 *   chung.
 * - Control. Nhận increment từ CartController để cộng hoặc thay số lượng. Tham số lock của lines
 *   chọn FOR SHARE OF p khi Checkout tạo hóa đơn.
 * - Data. Nhận sessionId, productId và quantity qua các lời gọi. money nhận giá cần chuyển đổi.
 *   lines cần đúng năng lực query của client được truyền.
 * - External. Database.pool/transaction và câu SQL phụ thuộc node-postgres/PostgreSQL. lines trả
 *   dòng ghép từ schema sản phẩm và giỏ.
 *
 * Cohesion - Communicational. Đọc, thêm, cập nhật và xóa trên CartLine của một phiên. Phần tính
 * tổng và khả dụng dựa trên cùng các dòng giỏ.
 */
@Injectable()
export class Cart {
  constructor(private readonly db: Database) {}
  async lines(client: Pick<PoolClient, 'query'>, session: string, lock = false) {
    const result = await client.query(`SELECT p.*, c."quantity", GREATEST(0,p."stockQuantity"-COALESCE((SELECT SUM(r."quantity") FROM "StockReservation" r WHERE r."productId"=p."productId" AND r."state"='HELD'),0))::int AS "availableStockQuantity"
      FROM "CartLine" c JOIN "MediaProduct" p USING ("productId") WHERE c."sessionId"=$1 ORDER BY p."productId" ${lock ? 'FOR SHARE OF p' : ''}`, [session]);
    return result.rows.map(row => ({ ...row, currentPrice: money(row.currentPrice), originalValue: money(row.originalValue), unitPriceExVAT: money(row.currentPrice), lineAmount: money(row.currentPrice) * row.quantity, available: row.status === 'AVAILABLE' && row.availableStockQuantity >= row.quantity }));
  }
  async get(session: string) {
    const items = await this.lines(this.db.pool, session);
    return { items, subtotalExVAT: items.reduce((s, l) => s + l.lineAmount, 0), totalQuantity: items.reduce((s, l) => s + l.quantity, 0), hasStockIssue: items.some(l => !l.available) };
  }
  async set(session: string, id: number, quantity: number, increment: boolean) {
    if (!Number.isInteger(id) || id < 1 || !Number.isInteger(quantity) || quantity < 1 || quantity > 99) throw new BadRequestException('Mã sản phẩm và số lượng phải là số nguyên dương, số lượng tối đa 99.');
    await this.db.transaction(async client => {
      await client.query('SELECT "sessionId" FROM "CheckoutSession" WHERE "sessionId"=$1 FOR UPDATE', [session]);
      const row = (await client.query('SELECT * FROM "MediaProduct" WHERE "productId"=$1 FOR SHARE', [id])).rows[0];
      if (!row || row.status !== 'AVAILABLE') throw new ConflictException('Sản phẩm hiện không thể mua.');
      const previous = (await client.query('SELECT "quantity" FROM "CartLine" WHERE "sessionId"=$1 AND "productId"=$2', [session, id])).rows[0]?.quantity ?? 0;
      if (!increment && !previous) throw new BadRequestException('Sản phẩm không có trong giỏ hàng.');
      const next = increment ? previous + quantity : quantity;
      if (next > 99) throw new BadRequestException('Mỗi sản phẩm được mua tối đa 99 đơn vị trong một giỏ hàng.');
      const held = Number((await client.query('SELECT COALESCE(SUM("quantity"),0)::int AS held FROM "StockReservation" WHERE "productId"=$1 AND "state"=\'HELD\'', [id])).rows[0].held);
      if (next > row.stockQuantity - held) throw new ConflictException(`Sản phẩm chỉ còn ${row.stockQuantity - held} đơn vị có thể mua.`);
      await client.query('INSERT INTO "CartLine" ("sessionId","productId","quantity") VALUES ($1,$2,$3) ON CONFLICT ("sessionId","productId") DO UPDATE SET "quantity"=EXCLUDED."quantity"', [session, id, next]);
      await client.query('UPDATE "CheckoutSession" SET "cartVersion"="cartVersion"+1 WHERE "sessionId"=$1', [session]);
    });
    return this.get(session);
  }
  async remove(session: string, id: number) {
    await this.db.transaction(async client => {
      await client.query('SELECT "sessionId" FROM "CheckoutSession" WHERE "sessionId"=$1 FOR UPDATE', [session]);
      await client.query('DELETE FROM "CartLine" WHERE "sessionId"=$1 AND "productId"=$2', [session, id]);
      await client.query('UPDATE "CheckoutSession" SET "cartVersion"="cartVersion"+1 WHERE "sessionId"=$1', [session]);
    });
    return this.get(session);
  }
}
