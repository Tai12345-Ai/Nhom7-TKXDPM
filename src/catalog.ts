import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Database } from './database';
import { CatalogQuery } from './dto';
import { money } from './money';
export function product(row: any) { return { ...row, currentPrice: money(row.currentPrice), originalValue: money(row.originalValue) }; }
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Common. Đọc MediaProduct và dữ liệu loại sản phẩm do ProductManager ghi. Trạng thái tồn kho
 *   cũng đổi qua OrderFinalizer và OrderReview.
 * - Control. CatalogQuery.sort chọn ORDER BY và includeInactive do ProductManagerController truyền
 *   đổi bộ lọc trạng thái.
 * - Data. details nhận productId. product chuyển giá hiện tại và giá gốc qua money.
 * - External. Dùng Database.pool và tên bảng, cột, phép sắp xếp của PostgreSQL.
 *
 * Cohesion - Communicational. list và details đều đọc danh mục MediaProduct và chuẩn hóa giá.
 * details ghép thêm dữ liệu theo loại sản phẩm.
 */
@Injectable()
export class Catalog {
  constructor(private readonly db: Database) {}
  async list(query: CatalogQuery) {
    if (query.minPrice !== undefined && query.maxPrice !== undefined && query.minPrice > query.maxPrice) throw new BadRequestException('Khoảng giá không hợp lệ.');
    const values: unknown[] = [];
    const where = ['"status" <> \'DEACTIVATED\''];
    if (query.q?.trim()) { values.push(`%${query.q.trim().replace(/[\\%_]/g, '\\$&')}%`); where.push(`("title" ILIKE $${values.length} OR "category" ILIKE $${values.length})`); }
    if (query.category) { values.push(query.category); where.push(`"category"=$${values.length}`); }
    if (query.minPrice !== undefined) { values.push(query.minPrice); where.push(`"currentPrice">=$${values.length}`); }
    if (query.maxPrice !== undefined) { values.push(query.maxPrice); where.push(`"currentPrice"<=$${values.length}`); }
    const clause = where.join(' AND ');
    const count = await this.db.pool.query(`SELECT COUNT(*)::int AS total FROM "MediaProduct" WHERE ${clause}`, values);
    const sorts: Record<string, string> = { 'price-asc': '"currentPrice" ASC,"productId"', 'price-desc': '"currentPrice" DESC,"productId"', title: '"title","productId"' };
    const sort = sorts[query.sort];
    if (!sort) values.push(query.sample);
    const order = sort ?? `MD5("productId"::text || $${values.length}),"productId"`;
    values.push((query.page - 1) * 20);
    const result = await this.db.pool.query(`SELECT * FROM "MediaProduct" WHERE ${clause} ORDER BY ${order} LIMIT 20 OFFSET $${values.length}`, values);
    return { items: result.rows.map(product), total: count.rows[0].total, page: query.page, pageSize: 20 };
  }
  async details(id: number, includeInactive = false) {
    const result = await this.db.pool.query(`SELECT * FROM "MediaProduct" WHERE "productId"=$1 ${includeInactive ? '' : 'AND "status"<>\'DEACTIVATED\''}`, [id]);
    if (!result.rows[0]) throw new NotFoundException('Không tìm thấy sản phẩm.');
    const base = product(result.rows[0]);
    const tables: Record<string, string> = { BOOK: 'Book', CD: 'CD', DVD: 'DVD', NEWSPAPER: 'Newspaper' };
    const table = tables[base.category];
    const dateField = ['BOOK', 'NEWSPAPER'].includes(base.category) ? 'publicationDate' : 'releaseDate';
    const details = table ? (await this.db.pool.query(`SELECT *,"${dateField}"::text AS "${dateField}" FROM "${table}" WHERE "productId"=$1`, [id])).rows[0] ?? {} : {};
    const authors = await this.db.pool.query('SELECT a."name" FROM "Author" a JOIN "BookAuthor" b USING ("authorId") WHERE b."productId"=$1 ORDER BY a."authorId"', [id]);
    const artists = await this.db.pool.query('SELECT a."name" FROM "Artist" a JOIN "CDArtist" c USING ("artistId") WHERE c."productId"=$1 ORDER BY a."artistId"', [id]);
    const tracks = await this.db.pool.query('SELECT "title","length" FROM "Track" WHERE "productId"=$1 ORDER BY "trackId"', [id]);
    const sections = base.category === 'NEWSPAPER'
      ? (await this.db.pool.query('SELECT "name" FROM "NewspaperSection" WHERE "productId"=$1 ORDER BY "sectionId"', [id])).rows.map(r => r.name)
      : [];
    return { ...base, details, authors: authors.rows.map(r => r.name), artists: artists.rows.map(r => r.name), tracks: tracks.rows, sections };
  }
}
