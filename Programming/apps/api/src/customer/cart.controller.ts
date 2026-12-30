import { Injectable } from '@nestjs/common';
import { Database, Queryable } from '../infrastructure/database';
import { money } from '../entities/money';
import { InsufficientStockException, InvalidInputException } from '../exceptions/aims.exceptions';

export interface CartLine {
  productId: number; title: string; quantity: number; weight: number; currentPrice: number; originalValue: number;
  unitPriceExVAT: number; lineAmount: number; availableStockQuantity: number; available: boolean; [column: string]: unknown;
}
export interface CartView { items: CartLine[]; subtotalExVAT: number; totalQuantity: number; hasStockIssue: boolean }

const MAX_QUANTITY = 99;
/** Hàng mà chính phiên này đang giữ (mã QR/PayPal chưa trả) không được tính là "người khác đã giữ". */
const HELD_BY_OTHERS = `FROM "StockReservation" r WHERE r."state"='HELD' AND NOT EXISTS (SELECT 1 FROM "PaymentAttempt" t JOIN "InvoiceAccess" i USING ("invoiceId") WHERE t."attemptId"=r."attemptId" AND i."sessionId"=`;
const LINES_SQL = `SELECT p.*, c."quantity", GREATEST(0,p."stockQuantity"-COALESCE((SELECT SUM(r."quantity") ${HELD_BY_OTHERS}$1) AND r."productId"=p."productId"),0))::int AS "availableStockQuantity"
  FROM "CartLine" c JOIN "MediaProduct" p USING ("productId") WHERE c."sessionId"=$1 ORDER BY p."productId"`;

function validQuantity(productId: number, quantity: number) {
  if (!Number.isInteger(productId) || productId < 1 || !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) throw new InvalidInputException('Mã sản phẩm và số lượng phải là số nguyên dương, số lượng tối đa 99.');
}

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. addItem/updateQuantity/removeItem nhận sessionId, productId, quantity. readLines/lockLines
 *   nhận Queryable và sessionId. Đã bỏ cờ increment (control coupling) bằng hai operation riêng
 *   addItem và updateQuantity như class design; bỏ cờ lock bằng readLines/lockLines.
 * - Common. Bảng CartLine/StockReservation còn được PlaceOrderController và AIMSPaymentService đọc,
 *   nhưng chỉ qua SQL theo hợp đồng schema đã thống nhất (không dùng biến toàn cục).
 * - External. Database và PostgreSQL.
 *
 * Cohesion - Communicational. Mọi operation cùng thao tác trên giỏ (CartLine) của một phiên.
 */
/**
 * Lab 12 - Design Principles (SOLID) · PIC: Dương Thanh Minh (UC08)
 *
 * [SRP] Đạt. Chỉ quản lý dòng giỏ của một phiên (cohesion communicational, Lab 11).
 * [OCP] Đạt. Quy tắc số lượng truyền bằng hàm nextQuantity (addItem/updateQuantity) thay cho cờ.
 * [ISP-05] VI PHẠM nhẹ (phía cung cấp). Cùng một lớp phục vụ hai nhóm client: CartApi (ghi giỏ) và
 *   PlaceOrderController (chỉ đọc/khóa dòng). → Cải tiến: tách interface ICartReader {readLines, lockLines,
 *   checkStock} và ICartEditor {getCart, addItem, updateQuantity, removeItem}; lớp hiện thực cả hai.
 * [DIP-01] VI PHẠM. Phụ thuộc Database và SQL trên CartLine/StockReservation/MediaProduct. Quy tắc tồn
 *   khả dụng (stock - held) bị viết lặp ở AIMSPaymentService, ProductManagementController.
 *   → Cải tiến: IStockAvailability (availableQuantity(productId)) dùng chung, hiện thực bằng PostgreSQL.
 */
@Injectable()
export class CartController {
  constructor(private readonly db: Database) {}
  readLines(client: Queryable, sessionId: string) { return this.loadLines(client, LINES_SQL, sessionId); }
  /** Same view, holding FOR SHARE locks on products while an invoice snapshot is written. */
  lockLines(client: Queryable, sessionId: string) { return this.loadLines(client, LINES_SQL + ' FOR SHARE OF p', sessionId); }
  private async loadLines(client: Queryable, sql: string, sessionId: string): Promise<CartLine[]> {
    const result = await client.query(sql, [sessionId]);
    return result.rows.map(row => {
      const price = money(row.currentPrice);
      return { ...row, currentPrice: price, originalValue: money(row.originalValue), unitPriceExVAT: price, lineAmount: price * row.quantity,
        available: row.status === 'AVAILABLE' && row.availableStockQuantity >= row.quantity };
    });
  }
  async getCart(sessionId: string): Promise<CartView> {
    const items = await this.readLines(this.db, sessionId);
    return { items, subtotalExVAT: items.reduce((s, l) => s + l.lineAmount, 0), totalQuantity: items.reduce((s, l) => s + l.quantity, 0), hasStockIssue: !this.checkStock(items) };
  }
  /** Design op checkStock(cart): every line is purchasable from unreserved stock. */
  checkStock(lines: Pick<CartLine, 'available'>[]): boolean { return lines.every(line => line.available); }
  async addItem(sessionId: string, productId: number, quantity: number) {
    validQuantity(productId, quantity);
    return this.changeLine(sessionId, productId, previous => previous + quantity);
  }
  async updateQuantity(sessionId: string, productId: number, quantity: number) {
    validQuantity(productId, quantity);
    return this.changeLine(sessionId, productId, previous => {
      if (!previous) throw new InvalidInputException('Sản phẩm không có trong giỏ hàng.');
      return quantity;
    });
  }
  private async changeLine(sessionId: string, productId: number, nextQuantity: (previous: number) => number) {
    await this.db.transaction(async client => {
      await client.query('SELECT "sessionId" FROM "CheckoutSession" WHERE "sessionId"=$1 FOR UPDATE', [sessionId]);
      const product = (await client.query('SELECT * FROM "MediaProduct" WHERE "productId"=$1 FOR SHARE', [productId])).rows[0];
      if (!product || product.status !== 'AVAILABLE') throw new InsufficientStockException('Sản phẩm hiện không thể mua.');
      const previous = (await client.query('SELECT "quantity" FROM "CartLine" WHERE "sessionId"=$1 AND "productId"=$2', [sessionId, productId])).rows[0]?.quantity ?? 0;
      const next = nextQuantity(previous);
      if (next > MAX_QUANTITY) throw new InvalidInputException('Mỗi sản phẩm được mua tối đa 99 đơn vị trong một giỏ hàng.');
      const held = Number((await client.query(`SELECT COALESCE(SUM(r."quantity"),0)::int AS held ${HELD_BY_OTHERS}$2) AND r."productId"=$1`, [productId, sessionId])).rows[0].held);
      if (next > product.stockQuantity - held) throw new InsufficientStockException(`Sản phẩm chỉ còn ${Math.max(0, product.stockQuantity - held)} đơn vị có thể mua.`);
      await client.query('INSERT INTO "CartLine" ("sessionId","productId","quantity") VALUES ($1,$2,$3) ON CONFLICT ("sessionId","productId") DO UPDATE SET "quantity"=EXCLUDED."quantity"', [sessionId, productId, next]);
      await this.touch(client, sessionId);
    });
    return this.getCart(sessionId);
  }
  async removeItem(sessionId: string, productId: number) {
    await this.db.transaction(async client => {
      await client.query('SELECT "sessionId" FROM "CheckoutSession" WHERE "sessionId"=$1 FOR UPDATE', [sessionId]);
      await client.query('DELETE FROM "CartLine" WHERE "sessionId"=$1 AND "productId"=$2', [sessionId, productId]);
      await this.touch(client, sessionId);
    });
    return this.getCart(sessionId);
  }
  /** Invalidates invoices prepared from an older cart version. */
  private touch(client: Queryable, sessionId: string) {
    return client.query('UPDATE "CheckoutSession" SET "cartVersion"="cartVersion"+1 WHERE "sessionId"=$1', [sessionId]);
  }
}
