import { Injectable } from '@nestjs/common';
import { Database, Queryable } from '../infrastructure/database';
import { DeletionQuotaExceededException, InvalidInputException, InvalidOrderStateException, ResourceNotFoundException } from '../exceptions/aims.exceptions';
import { requireActiveRole } from '../staff/staff-authorization';
import { COMMON_COLUMNS as common, integer, ProductInput, SUBTYPES as fields, text, validateProduct } from './product-validation';
export type { ProductInput } from './product-validation';

const MAX_DELETE_PER_REQUEST = 10;
const MAX_DELETE_PER_DAY = 20;

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Common. Sửa MediaProduct và bảng subtype mà ProductCatalogController đọc; tồn kho dùng chung
 *   với CartController, AIMSPaymentService, PlaceOrderController và OrderReviewService (theo schema).
 * - Data. Nhận userId, productId, danh sách id xóa, số lượng và lý do. category tra bảng SUBTYPES
 *   (dữ liệu) để chọn bảng/cột subtype. Kiểm tra dữ liệu đã tách sang validateProduct; kiểm tra quyền
 *   dùng requireActiveRole chung (trước đây mỗi lớp tự viết authorize).
 * - External. Dùng Database.transaction và schema PostgreSQL để thực hiện quota, khóa và
 *   lịch sử.
 *
 * Cohesion - Communicational. Các thao tác CUD, điều chỉnh và lịch sử đều dựa trên cùng dữ liệu sản
 * phẩm và tồn kho.
 */
/**
 * Lab 12 - Design Principles (SOLID) · PIC: Vũ Tuấn Minh (UC11)
 *
 * [SRP-04] VI PHẠM. Lớp gánh năm trách nhiệm: CUD MediaProduct, ghi bảng subtype và credits/tracks/sections
 *   (subtype), ghi nhật ký ProductHistory (history), chính sách quota xóa 10/lần - 20/ngày (removeProducts)
 *   và điều chỉnh tồn kho (adjustStock). Mỗi quy tắc nghiệp vụ đổi đều sửa cùng một lớp 127 dòng.
 *   → Cải tiến: ProductRepository + MediaTypeHandler (OCP-02), ProductHistoryRecorder, DeletionQuotaPolicy,
 *   StockAdjustmentService; controller chỉ điều phối transaction và kiểm tra quyền.
 * [OCP-02] VI PHẠM. subtype()/updateProduct() rẽ nhánh theo category (BOOK|CD → credits, CD → tracks,
 *   NEWSPAPER → sections; danh sách cứng 4 bảng khi xóa chi tiết). Thêm loại media phải sửa lớp này,
 *   product-validation.ts, ProductCatalogController và ProductFormDialog. → Cải tiến: interface
 *   MediaTypeHandler {validate, insertDetails, deleteDetails, loadDetails} cho Book/CD/DVD/Newspaper.
 * [LSP] Không có kế thừa. requireActiveRole luôn nhận client transaction (đúng giả định khóa, xem LSP-02).
 * [ISP] Đạt. Mỗi operation nhận đúng userId/productId/input.
 * [DIP-01] VI PHẠM. Phụ thuộc lớp cụ thể Database và SQL nhiều bảng. → Cải tiến: IProductRepository,
 *   IStockRepository, IProductHistory do package manager định nghĩa.
 */
@Injectable()
export class ProductManagementController {
  constructor(private readonly db: Database) {}
  async listProducts(userId: number, page = 1) {
    if (!Number.isInteger(page) || page < 1 || page > 100000) throw new InvalidInputException('Trang không hợp lệ.');
    return this.db.transaction(async client => {
      await this.authorize(client, userId);
      return { page, pageSize: 20, items: (await client.query('SELECT * FROM "MediaProduct" ORDER BY "productId" LIMIT 20 OFFSET $1', [(page - 1) * 20])).rows };
    });
  }
  private authorize(client: Queryable, userId: number) { return requireActiveRole(client, userId, 'PRODUCT_MANAGER'); }
  private history(client: Queryable, userId: number, productId: number, operation: string, details: unknown, titleSnapshot: string | null = null, barcodeSnapshot: string | null = null) {
    return client.query('INSERT INTO "ProductHistory" ("productId","productIdSnapshot","userId","operationType","changeDetails","productTitleSnapshot","barcodeSnapshot") VALUES ($1,$1,$2,$3,$4,$5,$6)',
      [productId, userId, operation, JSON.stringify(details), titleSnapshot, barcodeSnapshot]);
  }
  private async subtype(client: Queryable, id: number, input: ProductInput) {
    const schema = fields[input.category], columns = [...schema.required, ...schema.optional];
    await client.query(`INSERT INTO "${schema.table}" ("productId",${columns.map(c => `"${c}"`).join(',')}) VALUES ($1,${columns.map((_, i) => '$' + (i + 2)).join(',')})`, [id, ...columns.map(c => input.details[c] ?? null)]);
    // Lab 12 [OCP-02]: chuỗi if theo category; thêm loại media phải sửa → MediaTypeHandler.insertDetails().
    if (input.category === 'BOOK' || input.category === 'CD') {
      const book = input.category === 'BOOK', table = book ? 'Author' : 'Artist', key = book ? 'authorId' : 'artistId', join = book ? 'BookAuthor' : 'CDArtist';
      for (const name of new Set(book ? input.authors : input.artists)) {
        const credit = await client.query(`INSERT INTO "${table}" ("name") VALUES ($1) RETURNING "${key}"`, [name.trim()]);
        await client.query(`INSERT INTO "${join}" ("productId","${key}") VALUES ($1,$2)`, [id, credit.rows[0][key]]);
      }
    }
    if (input.category === 'CD') for (const track of input.tracks!) await client.query('INSERT INTO "Track" ("productId","title","length") VALUES ($1,$2,$3)', [id, track.title, track.length]);
    if (input.category === 'NEWSPAPER') for (const section of input.sections ?? []) await client.query('INSERT INTO "NewspaperSection" ("productId","name") VALUES ($1,$2)', [id, section]);
  }
  async addProduct(userId: number, input: ProductInput) {
    validateProduct(input);
    return this.db.transaction(async client => {
      await this.authorize(client, userId);
      const row = await client.query(`INSERT INTO "MediaProduct" (${common.map(c => `"${c}"`).join(',')},"status") VALUES (${common.map((_, i) => '$' + (i + 1)).join(',')},$12) RETURNING "productId"`, [...common.map(c => input[c]), input.stockQuantity ? 'AVAILABLE' : 'OUT_OF_STOCK']);
      const productId = row.rows[0].productId;
      await this.subtype(client, productId, input);
      await this.history(client, userId, productId, 'ADD', input, input.title, input.barcode);
      return { productId };
    });
  }
  async updateProduct(userId: number, productId: number, input: ProductInput) {
    validateProduct(input);
    return this.db.transaction(async client => {
      await this.authorize(client, userId);
      const previous = (await client.query('SELECT * FROM "MediaProduct" WHERE "productId"=$1 FOR UPDATE', [productId])).rows[0];
      if (!previous) throw new ResourceNotFoundException('Không tìm thấy sản phẩm.');
      if (previous.stockQuantity !== input.stockQuantity) throw new InvalidInputException('Đổi tồn kho phải dùng chức năng điều chỉnh và ghi lý do.');
      await client.query(`UPDATE "MediaProduct" SET ${common.map((c, i) => `"${c}"=$${i + 2}`).join(',')} WHERE "productId"=$1`, [productId, ...common.map(c => input[c])]);
      // Owned subtype data is replaceable; financial/product-operation snapshots remain immutable.
      await client.query('DELETE FROM "BookAuthor" WHERE "productId"=$1', [productId]);
      await client.query('DELETE FROM "CDArtist" WHERE "productId"=$1', [productId]);
      // Lab 12 [OCP-02]: danh sách bảng subtype cố định → MediaTypeHandler.deleteDetails().
      for (const table of ['Book', 'CD', 'DVD', 'Newspaper']) await client.query(`DELETE FROM "${table}" WHERE "productId"=$1`, [productId]);
      await this.subtype(client, productId, input);
      await this.history(client, userId, productId, 'EDIT', { before: previous, after: input }, input.title, input.barcode);
      return { productId };
    });
  }
  /** Stock 0 → physical delete; stock > 0 → soft delete (DEACTIVATED, Q10). Max 10 per request, 20 per day. */
  async removeProducts(userId: number, ids: number[]) {
    if (!Array.isArray(ids) || ids.length < 1 || ids.length > MAX_DELETE_PER_REQUEST || new Set(ids).size !== ids.length || ids.some(id => !integer(id, 1, 2_147_483_647))) throw new InvalidInputException('Mỗi lần xóa từ 1 đến 10 mã sản phẩm khác nhau.');
    return this.db.transaction(async client => {
      await this.authorize(client, userId); // Serializes all daily-quota requests for this manager.
      const products = (await client.query('SELECT * FROM "MediaProduct" WHERE "productId"=ANY($1::int[]) ORDER BY "productId" FOR UPDATE', [ids])).rows;
      if (products.length !== ids.length) throw new ResourceNotFoundException('Có sản phẩm không tồn tại.');
      // Lab 12 [SRP-04]: chính sách quota xóa (10/lần, 20/ngày) nên tách thành DeletionQuotaPolicy.
      const day = `(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`;
      const used = (await client.query(`SELECT "deletedCount" FROM "ProductDeletionQuota" WHERE "userId"=$1 AND "businessDate"=${day}`, [userId])).rows[0]?.deletedCount ?? 0;
      if (used + ids.length > MAX_DELETE_PER_DAY) throw new DeletionQuotaExceededException('Không được xóa quá 20 sản phẩm mỗi ngày.');
      await client.query(`INSERT INTO "ProductDeletionQuota" ("userId","businessDate","deletedCount") VALUES ($1,${day},$2) ON CONFLICT ("userId","businessDate") DO UPDATE SET "deletedCount"="ProductDeletionQuota"."deletedCount"+EXCLUDED."deletedCount"`, [userId, ids.length]);
      const deleted: number[] = [], deactivated: number[] = [];
      for (const row of products) {
        await this.history(client, userId, row.productId, row.stockQuantity === 0 ? 'DELETE' : 'DEACTIVATE', row, row.title ?? null, row.barcode ?? null);
        if (row.stockQuantity === 0) {
          // Unpaid cart entries may reference an unavailable item; financial records retain snapshots.
          await client.query('DELETE FROM "CartLine" WHERE "productId"=$1', [row.productId]);
          await client.query('DELETE FROM "MediaProduct" WHERE "productId"=$1', [row.productId]); deleted.push(row.productId);
        } else {
          await client.query('UPDATE "MediaProduct" SET "status"=\'DEACTIVATED\' WHERE "productId"=$1', [row.productId]); deactivated.push(row.productId);
        }
      }
      return { deleted, deactivated };
    });
  }
  async adjustStock(userId: number, productId: number, change: number, reason: string) {
    if (!integer(Math.abs(change), 1, 2_147_483_647) || !text(reason, 255)) throw new InvalidInputException('Điều chỉnh tồn kho cần số nguyên khác 0 và lý do.');
    return this.db.transaction(async client => {
      await this.authorize(client, userId);
      const row = (await client.query('SELECT * FROM "MediaProduct" WHERE "productId"=$1 FOR UPDATE', [productId])).rows[0];
      if (!row) throw new ResourceNotFoundException('Không tìm thấy sản phẩm.');
      if (!integer(row.stockQuantity + change, 0, 2_147_483_647)) throw new InvalidOrderStateException('Tồn kho sau điều chỉnh không hợp lệ.');
      const held = Number((await client.query('SELECT COALESCE(SUM("quantity"),0)::int AS held FROM "StockReservation" WHERE "productId"=$1 AND "state"=\'HELD\'', [productId])).rows[0].held);
      if (row.stockQuantity + change < held) throw new InvalidOrderStateException('Không thể giảm dưới số lượng đang giữ chỗ thanh toán.');
      await client.query('UPDATE "MediaProduct" SET "stockQuantity"="stockQuantity"+$2,"status"=CASE WHEN "status"=\'DEACTIVATED\' THEN "status" WHEN "stockQuantity"+$2=0 THEN \'OUT_OF_STOCK\' ELSE \'AVAILABLE\' END WHERE "productId"=$1', [productId, change]);
      await client.query('INSERT INTO "StockAdjustment" ("productId","productIdSnapshot","userId","quantityChange","reason") VALUES ($1,$1,$2,$3,$4)', [productId, userId, change, reason.trim()]);
      return { productId, stockQuantity: row.stockQuantity + change };
    });
  }
  async getProductHistory(userId: number, productId: number) {
    return this.db.transaction(async client => {
      await this.authorize(client, userId);
      return (await client.query('SELECT * FROM "ProductHistory" WHERE "productIdSnapshot"=$1 ORDER BY "historyId" DESC', [productId])).rows;
    });
  }
}
