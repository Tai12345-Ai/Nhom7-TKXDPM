import { Injectable } from '@nestjs/common';
import { Database } from '../infrastructure/database';
import { InvalidInputException, ResourceNotFoundException } from '../exceptions/aims.exceptions';
import { normalizePrices, PRODUCT_COLUMNS, ProductDetailsReader } from '../products/product-details.reader';

export interface CatalogCriteria {
  q?: string; category?: string; minPrice?: number; maxPrice?: number;
  sort: string; page: number; sample: string;
}

/** Từ tiếng Việt chỉ loại sản phẩm; khách gõ có dấu hay không dấu đều được. */
const CATEGORY_WORDS: Record<string, string[]> = {
  sach: ['BOOK'], truyen: ['BOOK'], bao: ['NEWSPAPER'], 'tap chi': ['NEWSPAPER'], 'bao chi': ['NEWSPAPER'],
  dia: ['CD', 'DVD'], 'dia nhac': ['CD'], nhac: ['CD'], 'dia phim': ['DVD'], phim: ['DVD'], 'dia cd': ['CD'], 'dia dvd': ['DVD'],
};
const PAGE_SIZE = 20;
/** Sort strategy table: data selects an ORDER BY clause; unknown values use the seeded random order. */
const SORTS: Record<string, string> = { 'price-asc': '"currentPrice" ASC,"productId"', 'price-desc': '"currentPrice" DESC,"productId"', title: '"title","productId"' };

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. searchProducts nhận tiêu chí tìm/lọc/trang; getProductDetails nhận productId. Màn hình
 *   của Product Manager dùng ManagedProductQuery riêng nên không cần cờ includeInactive (control coupling). sort chọn mệnh đề qua bảng SORTS (dữ liệu), không rẽ nhánh luồng xử lý.
 * - DI. ProductDetailsReader ghép thông tin riêng theo loại media.
 * - External. Database.query và tên bảng/cột PostgreSQL.
 *
 * Cohesion - Communicational. Các operation cùng đọc danh mục MediaProduct và chuẩn hóa giá.
 */
/**
 * Lab 12 - Design Principles (SOLID) · PIC: Đỗ Văn Tài (UC01, UC02, UC03, UC04)
 *
 * [SRP-05] ĐÃ SỬA. Lớp chỉ còn phục vụ khách: tìm kiếm/lọc (UC01-UC03) và xem chi tiết (UC04). Truy vấn của Product
 *   Manager chuyển sang ManagedProductQuery; việc ghép chi tiết theo loại chuyển sang ProductDetailsReader.
 * [OCP-02] ĐÃ SỬA. Không còn rẽ nhánh theo category: mỗi loại media có MediaDetailsLoader riêng (Design Pattern: Strategy).
 *   Sắp xếp dùng bảng SORTS nên thêm kiểu sắp xếp chỉ cần thêm phần tử.
 * [LSP][ISP] Không có vi phạm (không kế thừa; CatalogCriteria là interface nhỏ).
 * [DIP-01] CHẤP NHẬN. Câu SQL nằm ngay trong lớp; hệ thống chỉ dùng PostgreSQL nên chưa thêm repository (xem SDD mục 5.3.2).
 */
@Injectable()
export class ProductCatalogController {
  constructor(private readonly db: Database, private readonly reader: ProductDetailsReader) {}
  /** Design ops searchProducts(keyword) + filterProducts(category, minPrice, maxPrice), paginated together. */
  async searchProducts(criteria: CatalogCriteria) {
    if (criteria.minPrice !== undefined && criteria.maxPrice !== undefined && criteria.minPrice > criteria.maxPrice) throw new InvalidInputException('Khoảng giá không hợp lệ.');
    const values: unknown[] = [];
    const where = ['"status" <> \'DEACTIVATED\''];
    if (criteria.q?.trim()) {
      values.push(`%${criteria.q.trim().replace(/[\\%_]/g, '\\$&')}%`); const byText = `"title" ILIKE $${values.length} OR "category" ILIKE $${values.length}`, categories = this.categoriesFor(criteria.q);
      if (categories.length) values.push(categories);
      where.push(`(${byText}${categories.length ? ` OR "category"=ANY($${values.length}::text[])` : ''})`);
    }
    if (criteria.category) { values.push(criteria.category); where.push(`"category"=$${values.length}`); }
    if (criteria.minPrice !== undefined) { values.push(criteria.minPrice); where.push(`"currentPrice">=$${values.length}`); }
    if (criteria.maxPrice !== undefined) { values.push(criteria.maxPrice); where.push(`"currentPrice"<=$${values.length}`); }
    const clause = where.join(' AND ');
    const count = await this.db.query(`SELECT COUNT(*)::int AS total FROM "MediaProduct" WHERE ${clause}`, values);
    let order = SORTS[criteria.sort];
    if (!order) { values.push(criteria.sample); order = `MD5("productId"::text || $${values.length}),"productId"`; }
    values.push((criteria.page - 1) * PAGE_SIZE);
    const result = await this.db.query(`SELECT ${PRODUCT_COLUMNS} FROM "MediaProduct" WHERE ${clause} ORDER BY ${order} LIMIT ${PAGE_SIZE} OFFSET $${values.length}`, values);
    return { items: result.rows.map(normalizePrices), total: count.rows[0].total, page: criteria.page, pageSize: PAGE_SIZE };
  }
  /** Loại sản phẩm mà từ khóa chỉ tới; từ khóa khác trả về mảng rỗng. */
  categoriesFor(keyword: string): string[] {
    const plain = keyword.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase().replace(/\s+/g, ' ').trim();
    return Object.hasOwn(CATEGORY_WORDS, plain) ? CATEGORY_WORDS[plain] : [];
  }
  /** UC04: sản phẩm đã ngừng bán coi như không tồn tại với khách. */
  async getProductDetails(productId: number) {
    const row = (await this.db.query(`SELECT ${PRODUCT_COLUMNS} FROM "MediaProduct" WHERE "productId"=$1 AND "status"<>'DEACTIVATED'`, [productId])).rows[0];
    if (!row) throw new ResourceNotFoundException('Không tìm thấy sản phẩm.');
    return this.reader.describe(normalizePrices(row));
  }
}
