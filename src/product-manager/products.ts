import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PoolClient } from 'pg';
import { Database } from '../database';

export interface ProductInput {
  title: string; category: 'BOOK' | 'CD' | 'DVD' | 'NEWSPAPER'; description: string;
  height: number; width: number; length: number; weight: number; barcode: string;
  originalValue: number; currentPrice: number; stockQuantity: number;
  details: Record<string, any>; authors?: string[]; artists?: string[];
  tracks?: { title: string; length: number }[]; sections?: string[];
}
const common = ['title', 'category', 'description', 'height', 'width', 'length', 'weight', 'barcode', 'originalValue', 'currentPrice', 'stockQuantity'] as const;
const fields = {
  BOOK: { table: 'Book', required: ['coverType', 'publisher', 'publicationDate'], optional: ['numberOfPages', 'language', 'genre'] },
  CD: { table: 'CD', required: ['recordLabel', 'genre'], optional: ['releaseDate'] },
  DVD: { table: 'DVD', required: ['discType', 'director', 'runtime', 'studio', 'language', 'subtitles'], optional: ['releaseDate', 'genre'] },
  NEWSPAPER: { table: 'Newspaper', required: ['editorInChief', 'publisher', 'publicationDate'], optional: ['issueNumber', 'publicationFrequency', 'ISSN', 'language'] },
} as const;
const text = (v: unknown, max: number) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const integer = (v: unknown, min: number, max = 1_000_000_000_000) => Number.isSafeInteger(v) && (v as number) >= min && (v as number) <= max;
function calendarDate(v: unknown) {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
}

export function validateProduct(input: ProductInput): void {
  if (!input || Array.isArray(input) || !Object.hasOwn(fields, input.category)) throw new BadRequestException('Loại sản phẩm không hợp lệ; mỗi lần chỉ thêm/sửa một sản phẩm.');
  if (!integer(input.originalValue, 1) || !integer(input.currentPrice, 0) || input.currentPrice * 100 < input.originalValue * 60 || input.currentPrice * 100 > input.originalValue * 120) throw new BadRequestException('Giá hiện tại phải nằm trong 60%–120% giá trị gốc.');
  if (!text(input.title, 255) || !text(input.description, 10000) || !text(input.barcode, 50) || !integer(input.stockQuantity, 0, 2_147_483_647)) throw new BadRequestException('Thiếu hoặc sai thông tin sản phẩm bắt buộc.');
  for (const key of ['height', 'width', 'length', 'weight'] as const) if (!Number.isFinite(input[key]) || input[key] <= 0) throw new BadRequestException('Kích thước và khối lượng phải dương.');
  const schema = fields[input.category], detail = input.details;
  if (!detail || typeof detail !== 'object' || Array.isArray(detail) || Object.keys(detail).some(k => ![...schema.required, ...schema.optional].includes(k as never))) throw new BadRequestException('Thông tin riêng theo loại sản phẩm không hợp lệ.');
  for (const key of schema.required) if (detail[key] === null || detail[key] === undefined || detail[key] === '') throw new BadRequestException(`Thiếu ${key}.`);
  for (const [key, value] of Object.entries(detail)) {
    if (value === null || value === undefined) continue;
    if (['publicationDate', 'releaseDate'].includes(key)) { if (!calendarDate(value)) throw new BadRequestException('Ngày không hợp lệ.'); }
    else if (['runtime', 'numberOfPages'].includes(key)) { if (!integer(value, 1, 2_147_483_647)) throw new BadRequestException(`${key} phải là số nguyên dương.`); }
    else if (!text(value, key === 'issueNumber' || key === 'publicationFrequency' || key === 'language' || key === 'genre' || key === 'coverType' || key === 'discType' ? 50 : key === 'ISSN' ? 20 : 100)) throw new BadRequestException(`${key} không hợp lệ.`);
  }
  if (input.category === 'BOOK' && !['paperback', 'hardcover'].includes(detail.coverType.toLowerCase())) throw new BadRequestException('Loại bìa không hợp lệ.');
  if (input.category === 'DVD' && !['Blu-ray', 'HD-DVD'].includes(detail.discType)) throw new BadRequestException('Loại đĩa phải là Blu-ray hoặc HD-DVD.');
  const names = input.category === 'BOOK' ? input.authors : input.category === 'CD' ? input.artists : undefined;
  if (['BOOK', 'CD'].includes(input.category) && (!Array.isArray(names) || !names.length || names.some(n => !text(n, 100)))) throw new BadRequestException('Cần ít nhất một tác giả/nghệ sĩ.');
  if (input.category === 'CD' && (!Array.isArray(input.tracks) || !input.tracks.length || input.tracks.some(t => !text(t?.title, 150) || !integer(t?.length, 1, 2_147_483_647)))) throw new BadRequestException('Danh sách track không hợp lệ.');
  if (input.sections !== undefined && (!Array.isArray(input.sections) || input.sections.some(s => !text(s, 100)))) throw new BadRequestException('Mục báo không hợp lệ.');
}

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Common. Sửa MediaProduct và bảng subtype mà Catalog đọc. Dùng tồn kho cùng Cart,
 *   AIMSPaymentService, OrderReview và OrderFinalizer. Quyền đọc từ UserAccount/Role.
 * - Control. ProductInput.category chọn bộ ràng buộc và lưu dữ liệu subtype.
 * - Data. Nhận userId, productId, ID xóa nhiều, số lượng và lý do. validateProduct dùng dữ liệu
 *   chung và chi tiết phù hợp ProductInput.
 * - External. Dùng Database.transaction/PoolClient và schema PostgreSQL để thực hiện quota, khóa và
 *   lịch sử.
 *
 * Cohesion - Communicational. Các thao tác CUD, điều chỉnh và lịch sử đều dựa trên cùng dữ liệu sản
 * phẩm và tồn kho.
 */
@Injectable()
export class ProductManager {
  constructor(private readonly db: Database) {}
  async list(userId: number, page = 1) {
    if (!Number.isInteger(page) || page < 1 || page > 100000) throw new BadRequestException('Trang không hợp lệ.');
    return this.db.transaction(async client => {
      await this.authorize(client, userId);
      return { page, pageSize: 20, items: (await client.query('SELECT * FROM "MediaProduct" ORDER BY "productId" LIMIT 20 OFFSET $1', [(page - 1) * 20])).rows };
    });
  }
  private async authorize(client: PoolClient, userId: number) {
    const row = (await client.query('SELECT u."userId",u."status",r."roleName" FROM "UserAccount" u JOIN "Role" r USING ("roleId") WHERE u."userId"=$1 FOR UPDATE OF u', [userId])).rows[0];
    if (!row || row.status !== 'ACTIVE' || row.roleName !== 'PRODUCT_MANAGER') throw new ForbiddenException('Cần quyền Product Manager.');
  }
  private history(client: PoolClient, userId: number, productId: number, operation: string, details: unknown) {
    return client.query('INSERT INTO "ProductHistory" ("productId","productIdSnapshot","userId","operationType","changeDetails") VALUES ($1,$1,$2,$3,$4)', [productId, userId, operation, JSON.stringify(details)]);
  }
  private async subtype(client: PoolClient, id: number, input: ProductInput) {
    const schema = fields[input.category], columns = [...schema.required, ...schema.optional];
    await client.query(`INSERT INTO "${schema.table}" ("productId",${columns.map(c => `"${c}"`).join(',')}) VALUES ($1,${columns.map((_, i) => '$' + (i + 2)).join(',')})`, [id, ...columns.map(c => input.details[c] ?? null)]);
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
  async create(userId: number, input: ProductInput) {
    validateProduct(input);
    return this.db.transaction(async client => {
      await this.authorize(client, userId);
      const row = await client.query(`INSERT INTO "MediaProduct" (${common.map(c => `"${c}"`).join(',')},"status") VALUES (${common.map((_, i) => '$' + (i + 1)).join(',')},$12) RETURNING "productId"`, [...common.map(c => input[c]), input.stockQuantity ? 'AVAILABLE' : 'OUT_OF_STOCK']);
      const productId = row.rows[0].productId;
      await this.subtype(client, productId, input);
      await this.history(client, userId, productId, 'ADD', input);
      return { productId };
    });
  }
  async edit(userId: number, productId: number, input: ProductInput) {
    validateProduct(input);
    return this.db.transaction(async client => {
      await this.authorize(client, userId);
      const previous = (await client.query('SELECT * FROM "MediaProduct" WHERE "productId"=$1 FOR UPDATE', [productId])).rows[0];
      if (!previous) throw new NotFoundException('Không tìm thấy sản phẩm.');
      if (previous.stockQuantity !== input.stockQuantity) throw new BadRequestException('Đổi tồn kho phải dùng chức năng điều chỉnh và ghi lý do.');
      await client.query(`UPDATE "MediaProduct" SET ${common.map((c, i) => `"${c}"=$${i + 2}`).join(',')} WHERE "productId"=$1`, [productId, ...common.map(c => input[c])]);
      // Owned subtype data is replaceable; financial/product-operation snapshots remain immutable.
      await client.query('DELETE FROM "BookAuthor" WHERE "productId"=$1', [productId]);
      await client.query('DELETE FROM "CDArtist" WHERE "productId"=$1', [productId]);
      for (const table of ['Book', 'CD', 'DVD', 'Newspaper']) await client.query(`DELETE FROM "${table}" WHERE "productId"=$1`, [productId]);
      await this.subtype(client, productId, input);
      await this.history(client, userId, productId, 'EDIT', { before: previous, after: input });
      return { productId };
    });
  }
  async deleteMany(userId: number, ids: number[]) {
    if (!Array.isArray(ids) || ids.length < 1 || ids.length > 10 || new Set(ids).size !== ids.length || ids.some(id => !integer(id, 1, 2_147_483_647))) throw new BadRequestException('Mỗi lần xóa từ 1 đến 10 mã sản phẩm khác nhau.');
    return this.db.transaction(async client => {
      await this.authorize(client, userId); // Serializes all daily-quota requests for this manager.
      const products = (await client.query('SELECT * FROM "MediaProduct" WHERE "productId"=ANY($1::int[]) ORDER BY "productId" FOR UPDATE', [ids])).rows;
      if (products.length !== ids.length) throw new NotFoundException('Có sản phẩm không tồn tại.');
      const day = `(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`;
      const used = (await client.query(`SELECT "deletedCount" FROM "ProductDeletionQuota" WHERE "userId"=$1 AND "businessDate"=${day}`, [userId])).rows[0]?.deletedCount ?? 0;
      if (used + ids.length > 20) throw new BadRequestException('Không được xóa quá 20 sản phẩm mỗi ngày.');
      await client.query(`INSERT INTO "ProductDeletionQuota" ("userId","businessDate","deletedCount") VALUES ($1,${day},$2) ON CONFLICT ("userId","businessDate") DO UPDATE SET "deletedCount"="ProductDeletionQuota"."deletedCount"+EXCLUDED."deletedCount"`, [userId, ids.length]);
      const deleted: number[] = [], deactivated: number[] = [];
      for (const row of products) {
        await this.history(client, userId, row.productId, row.stockQuantity === 0 ? 'DELETE' : 'DEACTIVATE', row);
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
    if (!integer(Math.abs(change), 1, 2_147_483_647) || !text(reason, 255)) throw new BadRequestException('Điều chỉnh tồn kho cần số nguyên khác 0 và lý do.');
    return this.db.transaction(async client => {
      await this.authorize(client, userId);
      const row = (await client.query('SELECT * FROM "MediaProduct" WHERE "productId"=$1 FOR UPDATE', [productId])).rows[0];
      if (!row) throw new NotFoundException('Không tìm thấy sản phẩm.');
      if (!integer(row.stockQuantity + change, 0, 2_147_483_647)) throw new ConflictException('Tồn kho sau điều chỉnh không hợp lệ.');
      const held = Number((await client.query('SELECT COALESCE(SUM("quantity"),0)::int AS held FROM "StockReservation" WHERE "productId"=$1 AND "state"=\'HELD\'', [productId])).rows[0].held);
      if (row.stockQuantity + change < held) throw new ConflictException('Không thể giảm dưới số lượng đang giữ chỗ thanh toán.');
      await client.query('UPDATE "MediaProduct" SET "stockQuantity"="stockQuantity"+$2,"status"=CASE WHEN "status"=\'DEACTIVATED\' THEN "status" WHEN "stockQuantity"+$2=0 THEN \'OUT_OF_STOCK\' ELSE \'AVAILABLE\' END WHERE "productId"=$1', [productId, change]);
      await client.query('INSERT INTO "StockAdjustment" ("productId","productIdSnapshot","userId","quantityChange","reason") VALUES ($1,$1,$2,$3,$4)', [productId, userId, change, reason.trim()]);
      return { productId, stockQuantity: row.stockQuantity + change };
    });
  }
  async historyOf(userId: number, productId: number) {
    return this.db.transaction(async client => {
      await this.authorize(client, userId);
      return (await client.query('SELECT * FROM "ProductHistory" WHERE "productIdSnapshot"=$1 ORDER BY "historyId" DESC', [productId])).rows;
    });
  }
}
