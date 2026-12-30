import { Injectable } from '@nestjs/common';
import { Database } from '../infrastructure/database';
import { money } from '../entities/money';
import { InvalidInputException, ResourceNotFoundException } from '../exceptions/aims.exceptions';

export interface CatalogCriteria {
  q?: string; category?: string; minPrice?: number; maxPrice?: number;
  sort: string; page: number; sample: string;
}
export function product(row: any) { return { ...row, currentPrice: money(row.currentPrice), originalValue: money(row.originalValue) }; }

/** Số còn mua được = tồn kho trừ phần đang giữ cho các lượt thanh toán chưa xong. */
const PRODUCT_COLUMNS = `*,GREATEST(0,"stockQuantity"-COALESCE((SELECT SUM(r."quantity") FROM "StockReservation" r WHERE r."productId"="MediaProduct"."productId" AND r."state"='HELD'),0))::int AS "availableStockQuantity"`;
/** Từ tiếng Việt chỉ loại sản phẩm; khách gõ có dấu hay không dấu đều được. */
const CATEGORY_WORDS: Record<string, string[]> = {
  sach: ['BOOK'], truyen: ['BOOK'], bao: ['NEWSPAPER'], 'tap chi': ['NEWSPAPER'], 'bao chi': ['NEWSPAPER'],
  dia: ['CD', 'DVD'], 'dia nhac': ['CD'], nhac: ['CD'], 'dia phim': ['DVD'], phim: ['DVD'], 'dia cd': ['CD'], 'dia dvd': ['DVD'],
};
export function categoriesFor(keyword: string): string[] {
  const plain = keyword.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase().replace(/\s+/g, ' ').trim();
  return Object.hasOwn(CATEGORY_WORDS, plain) ? CATEGORY_WORDS[plain] : [];
}
const PAGE_SIZE = 20;
/** Sort strategy table: data selects an ORDER BY clause; unknown values use the seeded random order. */
const SORTS: Record<string, string> = { 'price-asc': '"currentPrice" ASC,"productId"', 'price-desc': '"currentPrice" DESC,"productId"', title: '"title","productId"' };
const SUBTYPE_TABLES: Record<string, string> = { BOOK: 'Book', CD: 'CD', DVD: 'DVD', NEWSPAPER: 'Newspaper' };

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. searchProducts nhận tiêu chí tìm/lọc/trang; getProductDetails nhận productId. Đã bỏ cờ
 *   includeInactive (control coupling) bằng operation riêng getManagedProductDetails cho Product
 *   Manager. sort chọn mệnh đề qua bảng SORTS (dữ liệu), không rẽ nhánh luồng xử lý.
 * - External. Database.query và tên bảng/cột PostgreSQL.
 *
 * Cohesion - Communicational. Các operation cùng đọc danh mục MediaProduct và chuẩn hóa giá.
 */
/**
 * Lab 12 - Design Principles (SOLID) · PIC: Đỗ Văn Tài (UC02, UC04)
 *
 * [SRP-05] VI PHẠM. Lớp phục vụ hai actor: Customer (searchProducts, getProductDetails) và Product Manager
 *   (getManagedProductDetails, được export sang ManagerModule). Ngoài ra vừa dựng SQL lọc/phân trang, vừa
 *   ghép chi tiết từng loại media. Thay đổi màn hình quản lý có thể làm hỏng danh mục khách hàng.
 *   → Cải tiến: ProductReadRepository (SQL) + ProductDetailsAssembler; ManagedProductQuery thuộc package
 *   manager. ProductCatalogController chỉ còn use case UC02/UC04.
 * [OCP-02] VI PHẠM. withDetails rẽ nhánh theo category (SUBTYPE_TABLES, BOOK/NEWSPAPER → publicationDate,
 *   NEWSPAPER → sections) và luôn truy vấn Author/Artist/Track. Thêm loại media mới (ví dụ LP) phải sửa lớp.
 *   → Cải tiến: interface MediaDetailsLoader theo từng loại (Book/CD/DVD/Newspaper) đăng ký trong registry.
 *   Điểm đạt: sắp xếp dùng bảng SORTS, thêm kiểu sắp xếp chỉ cần thêm phần tử.
 * [LSP][ISP] Không có vi phạm (không kế thừa; CatalogCriteria là interface nhỏ).
 * [DIP-01] VI PHẠM. Phụ thuộc trực tiếp Database và tên bảng/cột PostgreSQL. → Cải tiến: IProductReadRepository.
 */
@Injectable()
export class ProductCatalogController {
  constructor(private readonly db: Database) {}
  /** Design ops searchProducts(keyword) + filterProducts(category, minPrice, maxPrice), paginated together. */
  async searchProducts(criteria: CatalogCriteria) {
    if (criteria.minPrice !== undefined && criteria.maxPrice !== undefined && criteria.minPrice > criteria.maxPrice) throw new InvalidInputException('Khoảng giá không hợp lệ.');
    const values: unknown[] = [];
    const where = ['"status" <> \'DEACTIVATED\''];
    if (criteria.q?.trim()) {
      values.push(`%${criteria.q.trim().replace(/[\\%_]/g, '\\$&')}%`); const byText = `"title" ILIKE $${values.length} OR "category" ILIKE $${values.length}`, categories = categoriesFor(criteria.q);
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
    return { items: result.rows.map(product), total: count.rows[0].total, page: criteria.page, pageSize: PAGE_SIZE };
  }
  /** Customer view: deactivated products are hidden. */
  async getProductDetails(productId: number) {
    return this.withDetails((await this.db.query(`SELECT ${PRODUCT_COLUMNS} FROM "MediaProduct" WHERE "productId"=$1 AND "status"<>'DEACTIVATED'`, [productId])).rows[0]);
  }
  /** Product Manager view: includes deactivated products. */
  // Lab 12 [SRP-05]: operation của actor Product Manager nằm trong controller UC02/UC04 của khách.
  async getManagedProductDetails(productId: number) {
    return this.withDetails((await this.db.query(`SELECT ${PRODUCT_COLUMNS} FROM "MediaProduct" WHERE "productId"=$1`, [productId])).rows[0]);
  }
  private async withDetails(row: any) {
    if (!row) throw new ResourceNotFoundException('Không tìm thấy sản phẩm.');
    const base = product(row), id = base.productId;
    const table = SUBTYPE_TABLES[base.category];
    // Lab 12 [OCP-02]: rẽ nhánh theo category → MediaDetailsLoader cho từng loại media.
    const dateField = ['BOOK', 'NEWSPAPER'].includes(base.category) ? 'publicationDate' : 'releaseDate';
    const details = table ? (await this.db.query(`SELECT *,"${dateField}"::text AS "${dateField}" FROM "${table}" WHERE "productId"=$1`, [id])).rows[0] ?? {} : {};
    const authors = await this.db.query('SELECT a."name" FROM "Author" a JOIN "BookAuthor" b USING ("authorId") WHERE b."productId"=$1 ORDER BY a."authorId"', [id]);
    const artists = await this.db.query('SELECT a."name" FROM "Artist" a JOIN "CDArtist" c USING ("artistId") WHERE c."productId"=$1 ORDER BY a."artistId"', [id]);
    const tracks = await this.db.query('SELECT "title","length" FROM "Track" WHERE "productId"=$1 ORDER BY "trackId"', [id]);
    const sections = base.category === 'NEWSPAPER'
      ? (await this.db.query('SELECT "name" FROM "NewspaperSection" WHERE "productId"=$1 ORDER BY "sectionId"', [id])).rows.map(r => r.name)
      : [];
    return { ...base, details, authors: authors.rows.map(r => r.name), artists: artists.rows.map(r => r.name), tracks: tracks.rows, sections };
  }
}
