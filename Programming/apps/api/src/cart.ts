import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { PoolClient } from 'pg';
import { Database } from './database';
import { money } from './money';

@Injectable()
export class Cart {
  constructor(private readonly db: Database) {}
  async lines(client: Pick<PoolClient, 'query'>, session: string, lock = false) {
    const result = await client.query(`SELECT p.*, c."quantity" FROM "CartLine" c JOIN "MediaProduct" p USING ("productId") WHERE c."sessionId"=$1 ORDER BY p."productId" ${lock ? 'FOR SHARE OF p' : ''}`, [session]);
    return result.rows.map(row => ({ ...row, currentPrice: money(row.currentPrice), originalValue: money(row.originalValue), unitPriceExVAT: money(row.currentPrice), lineAmount: money(row.currentPrice) * row.quantity, available: row.status === 'AVAILABLE' && row.stockQuantity >= row.quantity }));
  }
  async get(session: string) {
    const items = await this.lines(this.db.pool, session);
    return { items, subtotalExVAT: items.reduce((s, l) => s + l.lineAmount, 0), totalQuantity: items.reduce((s, l) => s + l.quantity, 0), hasStockIssue: items.some(l => !l.available) };
  }
  async set(session: string, id: number, quantity: number, increment: boolean) {
    await this.db.transaction(async client => {
      await client.query('SELECT "sessionId" FROM "CheckoutSession" WHERE "sessionId"=$1 FOR UPDATE', [session]);
      const row = (await client.query('SELECT * FROM "MediaProduct" WHERE "productId"=$1 FOR SHARE', [id])).rows[0];
      if (!row || row.status !== 'AVAILABLE') throw new ConflictException('Sản phẩm hiện không thể mua.');
      const previous = (await client.query('SELECT "quantity" FROM "CartLine" WHERE "sessionId"=$1 AND "productId"=$2', [session, id])).rows[0]?.quantity ?? 0;
      if (!increment && !previous) throw new BadRequestException('Sản phẩm không có trong giỏ hàng.');
      const next = increment ? previous + quantity : quantity;
      if (next > 99) throw new BadRequestException('Mỗi sản phẩm được mua tối đa 99 đơn vị trong một giỏ hàng.');
      if (next > row.stockQuantity) throw new ConflictException(`Sản phẩm chỉ còn ${row.stockQuantity} đơn vị.`);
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
