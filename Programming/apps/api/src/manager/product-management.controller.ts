import { Injectable } from '@nestjs/common';
import { Database, Queryable } from '../infrastructure/database';
import { DeletionQuotaExceededException, InvalidInputException, InvalidOrderStateException, ResourceNotFoundException } from '../exceptions/aims.exceptions';
import { requireActiveRole, requireActiveRoleForRead } from '../staff/staff-authorization';
import { COMMON_COLUMNS as common, integer, normalizeProduct, ProductInput, SUBTYPES, text, validateProduct } from './product-validation';
import { MediaProductCreator, mediaCreatorFor } from './media/media-product-creator';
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
 *   và điều chỉnh tồn kho (adjustStock). Mỗi quy tắc nghiệp vụ đổi đều sửa cùng một lớp gần 190 dòng.
 *   → Cải tiến: ProductRepository + MediaTypeHandler (OCP-02), ProductHistoryRecorder, DeletionQuotaPolicy,
 *   StockAdjustmentService; controller chỉ điều phối transaction và kiểm tra quyền.
 * [OCP-02] ĐÃ CẢI TIẾN một phần (Design Pattern: Factory Method, thư mục media/). Kiểm tra riêng và ghi
 *   chi tiết theo loại nay qua MediaProductCreator → MediaTypeHandler, không còn rẽ nhánh theo category.
 *   Còn lại: danh sách cứng 4 bảng khi xóa chi tiết (updateProduct), ProductCatalogController và
 *   ProductFormDialog.
 * [LSP] Không có kế thừa. requireActiveRole luôn nhận client transaction (đúng giả định khóa, xem LSP-02).
 * [ISP] Đạt. Mỗi operation nhận đúng userId/productId/input.
 * [DIP-01] VI PHẠM. Phụ thuộc lớp cụ thể Database và SQL nhiều bảng. → Cải tiến: IProductRepository,
 *   IStockRepository, IProductHistory do package manager định nghĩa.
 */
@Injectable()
export class ProductManagementController {
  constructor(private readonly db: Database) {}
  async listProducts(userId: number, page = 1, keyword = '') {
    if (!Number.isInteger(page) || page < 1 || page > 100000) throw new InvalidInputException('Trang không hợp lệ.');
    if (typeof keyword !== 'string' || keyword.length > 100) throw new InvalidInputException('Từ khóa tối đa 100 ký tự.');
    await requireActiveRoleForRead(this.db, userId, 'PRODUCT_MANAGER');
    const q = keyword.trim(), like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    const where = '($1=\'\' OR "title" ILIKE $2 OR "barcode" ILIKE $2 OR "productId"::text=$1)';
    const total = (await this.db.query(`SELECT COUNT(*)::int AS "total" FROM "MediaProduct" WHERE ${where}`, [q, like])).rows[0]?.total ?? 0;
    const items = (await this.db.query(`SELECT * FROM "MediaProduct" WHERE ${where} ORDER BY "productId" LIMIT 20 OFFSET $3`, [q, like, (page - 1) * 20])).rows;
    return { page, pageSize: 20, total, items };
  }
  private authorize(client: Queryable, userId: number) { return requireActiveRole(client, userId, 'PRODUCT_MANAGER'); }
  private history(client: Queryable, userId: number, productId: number, operation: string, details: unknown, titleSnapshot: string | null = null, barcodeSnapshot: string | null = null) {
    return client.query('INSERT INTO "ProductHistory" ("productId","productIdSnapshot","userId","operationType","changeDetails","productTitleSnapshot","barcodeSnapshot") VALUES ($1,$1,$2,$3,$4,$5,$6)',
      [productId, userId, operation, JSON.stringify(details), titleSnapshot, barcodeSnapshot]);
  }
  /** Toàn bộ thông tin sản phẩm (kể cả bảng riêng theo loại) để lịch sử cho thấy giá trị cũ của mọi trường. */
  // Lab 12 [SRP-04]: thuộc ProductHistoryRecorder khi tách lớp.
  private async snapshot(client: Queryable, row: any) {
    const id = row.productId, subtype = SUBTYPES[row.category as ProductInput['category']], details: Record<string, unknown> = {};
    if (subtype) {
      const columns = [...subtype.required, ...subtype.optional];
      const stored = (await client.query(`SELECT ${columns.map(c => c.endsWith('Date') ? `"${c}"::text AS "${c}"` : `"${c}"`).join(',')} FROM "${subtype.table}" WHERE "productId"=$1`, [id])).rows[0];
      if (stored) for (const column of columns) details[column] = stored[column];
    }
    const names = async (sql: string) => (await client.query(sql, [id])).rows.map(r => r.name);
    return { ...row, details,
      authors: await names('SELECT a."name" FROM "Author" a JOIN "BookAuthor" b USING ("authorId") WHERE b."productId"=$1 ORDER BY a."authorId"'),
      artists: await names('SELECT a."name" FROM "Artist" a JOIN "CDArtist" c USING ("artistId") WHERE c."productId"=$1 ORDER BY a."artistId"'),
      tracks: (await client.query('SELECT "title","length" FROM "Track" WHERE "productId"=$1 ORDER BY "trackId"', [id])).rows,
      sections: await names('SELECT "name" FROM "NewspaperSection" WHERE "productId"=$1 ORDER BY "sectionId"') };
  }
  /** Kiểm tra chung rồi để creator của đúng loại media kiểm tra phần riêng (Factory Method). */
  private prepare(input: ProductInput): MediaProductCreator {
    validateProduct(input);
    const creator = mediaCreatorFor(input.category);
    creator.validate(input);
    return creator;
  }
  async addProduct(userId: number, raw: ProductInput) {
    const input = normalizeProduct(raw), creator = this.prepare(input);
    return this.db.transaction(async client => {
      await this.authorize(client, userId);
      const row = await client.query(`INSERT INTO "MediaProduct" (${common.map(c => `"${c}"`).join(',')},"status") VALUES (${common.map((_, i) => '$' + (i + 1)).join(',')},$12) RETURNING "productId"`, [...common.map(c => input[c]), input.stockQuantity ? 'AVAILABLE' : 'OUT_OF_STOCK']);
      const productId = row.rows[0].productId;
      await creator.save(client, productId, input);
      await this.history(client, userId, productId, 'ADD', input, input.title, input.barcode);
      return { productId };
    });
  }
  async updateProduct(userId: number, productId: number, raw: ProductInput) {
    const input = normalizeProduct(raw), creator = this.prepare(input);
    return this.db.transaction(async client => {
      await this.authorize(client, userId);
      const previous = (await client.query('SELECT * FROM "MediaProduct" WHERE "productId"=$1 FOR UPDATE', [productId])).rows[0];
      if (!previous) throw new ResourceNotFoundException('Không tìm thấy sản phẩm.');
      if (input.version !== undefined && input.version !== previous.version) throw new InvalidOrderStateException('Sản phẩm vừa được người khác sửa. Hãy đóng biểu mẫu, tải lại danh sách rồi sửa trên bản mới nhất.');
      // Biểu mẫu không sửa tồn kho: hàng bán ra trong lúc đang sửa không được làm mất công nhập hoặc ghi đè số tồn.
      if (input.version !== undefined) input.stockQuantity = previous.stockQuantity;
      else if (previous.stockQuantity !== input.stockQuantity) throw new InvalidInputException('Đổi tồn kho phải dùng chức năng điều chỉnh và ghi lý do.');
      const before = await this.snapshot(client, previous);
      await client.query(`UPDATE "MediaProduct" SET ${common.map((c, i) => `"${c}"=$${i + 2}`).join(',')},"version"="version"+1 WHERE "productId"=$1`, [productId, ...common.map(c => input[c])]);
      // Owned subtype data is replaceable; financial/product-operation snapshots remain immutable.
      await client.query('DELETE FROM "BookAuthor" WHERE "productId"=$1', [productId]);
      await client.query('DELETE FROM "CDArtist" WHERE "productId"=$1', [productId]);
      // Lab 12 [OCP-02]: danh sách bảng subtype cố định → MediaTypeHandler.deleteDetails().
      for (const table of ['Book', 'CD', 'DVD', 'Newspaper']) await client.query(`DELETE FROM "${table}" WHERE "productId"=$1`, [productId]);
      await creator.save(client, productId, input);
      await this.history(client, userId, productId, 'EDIT', { before, after: input }, input.title, input.barcode);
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
        await this.history(client, userId, row.productId, row.stockQuantity === 0 ? 'DELETE' : 'DEACTIVATE', await this.snapshot(client, row), row.title ?? null, row.barcode ?? null);
        if (row.stockQuantity === 0) {
          // Unpaid cart entries may reference an unavailable item; financial records retain snapshots.
          await client.query('DELETE FROM "CartLine" WHERE "productId"=$1', [row.productId]);
          await client.query('DELETE FROM "MediaProduct" WHERE "productId"=$1', [row.productId]); deleted.push(row.productId);
        } else {
          await client.query('UPDATE "MediaProduct" SET "status"=\'DEACTIVATED\',"version"="version"+1 WHERE "productId"=$1', [row.productId]); deactivated.push(row.productId);
        }
      }
      return { deleted, deactivated };
    });
  }
  /** Bán lại sản phẩm đã ngừng bán; còn hàng thì mua được ngay, hết hàng thì hiện "Hết hàng". */
  async reactivateProduct(userId: number, productId: number) {
    return this.db.transaction(async client => {
      await this.authorize(client, userId);
      const row = (await client.query('SELECT * FROM "MediaProduct" WHERE "productId"=$1 FOR UPDATE', [productId])).rows[0];
      if (!row) throw new ResourceNotFoundException('Không tìm thấy sản phẩm.');
      if (row.status !== 'DEACTIVATED') throw new InvalidOrderStateException('Sản phẩm đang được bán, không cần bán lại.');
      const status = row.stockQuantity > 0 ? 'AVAILABLE' : 'OUT_OF_STOCK';
      await client.query('UPDATE "MediaProduct" SET "status"=$2,"version"="version"+1 WHERE "productId"=$1', [productId, status]);
      await this.history(client, userId, productId, 'REACTIVATE', { status }, row.title ?? null, row.barcode ?? null);
      return { productId, status };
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
  /** Các lần điều chỉnh tồn kho kèm lý do và người thực hiện. */
  async getStockAdjustments(userId: number, productId: number) {
    await requireActiveRoleForRead(this.db, userId, 'PRODUCT_MANAGER');
    return (await this.db.query(`SELECT s."adjustmentId",s."quantityChange",s."reason",s."adjustedAt",u."email" AS "changedBy" FROM "StockAdjustment" s
      LEFT JOIN "UserAccount" u USING ("userId") WHERE s."productIdSnapshot"=$1 ORDER BY s."adjustmentId" DESC`, [productId])).rows;
  }
  async getProductHistory(userId: number, productId: number) {
    return this.db.transaction(async client => {
      await requireActiveRoleForRead(client, userId, 'PRODUCT_MANAGER');
      return (await client.query('SELECT * FROM "ProductHistory" WHERE "productIdSnapshot"=$1 ORDER BY "historyId" DESC', [productId])).rows;
    });
  }
}
