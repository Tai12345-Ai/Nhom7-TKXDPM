import { InvalidInputException } from '../../exceptions/aims.exceptions';
import { Queryable } from '../../infrastructure/database';
import { integer, ProductInput, SUBTYPES, text } from '../product-validation';

/**
 * Design Pattern - Factory Method · vai trò Product.
 * Mỗi loại media tự giữ quy tắc kiểm tra và cách ghi chi tiết của mình; ProductManagementController
 * chỉ làm việc qua interface này nên không còn rẽ nhánh theo category.
 */
export interface MediaTypeHandler {
  /** Quy tắc riêng của loại, chạy sau khi validateProduct đã kiểm tra các trường chung. */
  validate(input: ProductInput): void;
  /** Ghi bảng subtype và dữ liệu con (credits, tracks, sections) trong transaction của controller. */
  insertDetails(tx: Queryable, productId: number, input: ProductInput): Promise<void>;
  /** Xóa bảng subtype; dữ liệu con (credits, tracks, sections) bị xóa theo ON DELETE CASCADE. */
  deleteDetails(tx: Queryable, productId: number): Promise<void>;
}

type Subtype = (typeof SUBTYPES)[keyof typeof SUBTYPES];

async function insertSubtypeRow(tx: Queryable, schema: Subtype, productId: number, details: Record<string, any>) {
  const columns = [...schema.required, ...schema.optional];
  await tx.query(`INSERT INTO "${schema.table}" ("productId",${columns.map(c => `"${c}"`).join(',')}) VALUES ($1,${columns.map((_, i) => '$' + (i + 2)).join(',')})`, [productId, ...columns.map(c => details[c] ?? null)]);
}
async function deleteSubtypeRow(tx: Queryable, schema: Subtype, productId: number) {
  await tx.query(`DELETE FROM "${schema.table}" WHERE "productId"=$1`, [productId]);
}
function requireCredits(names: string[] | undefined) {
  if (!Array.isArray(names) || !names.length || names.some(n => !text(n, 100))) throw new InvalidInputException('Cần ít nhất một tác giả/nghệ sĩ.');
}
async function insertCredits(tx: Queryable, productId: number, names: string[], table: 'Author' | 'Artist', key: 'authorId' | 'artistId', join: 'BookAuthor' | 'CDArtist') {
  for (const name of new Set(names.map(n => n.trim()))) {
    // Dùng lại tác giả/nghệ sĩ đã có cùng tên; trước đây mỗi lần sửa sản phẩm lại sinh thêm một dòng trùng.
    const credit = (await tx.query(`SELECT "${key}" FROM "${table}" WHERE "name"=$1 ORDER BY "${key}" LIMIT 1`, [name])).rows[0]
      ?? (await tx.query(`INSERT INTO "${table}" ("name") VALUES ($1) RETURNING "${key}"`, [name])).rows[0];
    await tx.query(`INSERT INTO "${join}" ("productId","${key}") VALUES ($1,$2)`, [productId, credit[key]]);
  }
}

export class BookHandler implements MediaTypeHandler {
  validate(input: ProductInput) {
    if (!['paperback', 'hardcover'].includes(input.details.coverType.toLowerCase())) throw new InvalidInputException('Loại bìa không hợp lệ.');
    requireCredits(input.authors);
  }
  async insertDetails(tx: Queryable, productId: number, input: ProductInput) {
    await insertSubtypeRow(tx, SUBTYPES.BOOK, productId, input.details);
    await insertCredits(tx, productId, input.authors!, 'Author', 'authorId', 'BookAuthor');
  }
  deleteDetails(tx: Queryable, productId: number) { return deleteSubtypeRow(tx, SUBTYPES.BOOK, productId); }
}

export class CDHandler implements MediaTypeHandler {
  validate(input: ProductInput) {
    requireCredits(input.artists);
    if (!Array.isArray(input.tracks) || !input.tracks.length || input.tracks.some(t => !text(t?.title, 150) || !integer(t?.length, 1, 2_147_483_647))) throw new InvalidInputException('Danh sách track không hợp lệ.');
  }
  async insertDetails(tx: Queryable, productId: number, input: ProductInput) {
    await insertSubtypeRow(tx, SUBTYPES.CD, productId, input.details);
    await insertCredits(tx, productId, input.artists!, 'Artist', 'artistId', 'CDArtist');
    for (const track of input.tracks!) await tx.query('INSERT INTO "Track" ("productId","title","length") VALUES ($1,$2,$3)', [productId, track.title, track.length]);
  }
  deleteDetails(tx: Queryable, productId: number) { return deleteSubtypeRow(tx, SUBTYPES.CD, productId); }
}

export class DVDHandler implements MediaTypeHandler {
  validate(input: ProductInput) {
    if (!['Blu-ray', 'HD-DVD'].includes(input.details.discType)) throw new InvalidInputException('Loại đĩa phải là Blu-ray hoặc HD-DVD.');
  }
  async insertDetails(tx: Queryable, productId: number, input: ProductInput) {
    await insertSubtypeRow(tx, SUBTYPES.DVD, productId, input.details);
  }
  deleteDetails(tx: Queryable, productId: number) { return deleteSubtypeRow(tx, SUBTYPES.DVD, productId); }
}

export class NewspaperHandler implements MediaTypeHandler {
  validate(_input: ProductInput) {} // Mục báo (sections) đã được validateProduct kiểm tra chung.
  async insertDetails(tx: Queryable, productId: number, input: ProductInput) {
    await insertSubtypeRow(tx, SUBTYPES.NEWSPAPER, productId, input.details);
    for (const section of input.sections ?? []) await tx.query('INSERT INTO "NewspaperSection" ("productId","name") VALUES ($1,$2)', [productId, section]);
  }
  deleteDetails(tx: Queryable, productId: number) { return deleteSubtypeRow(tx, SUBTYPES.NEWSPAPER, productId); }
}
