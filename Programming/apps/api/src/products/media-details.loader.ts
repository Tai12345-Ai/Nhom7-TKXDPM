import { Queryable } from '../infrastructure/database';

/** Phần thông tin riêng theo loại media; loại nào không có thì để rỗng nên màn hình không phải kiểm tra null. */
export interface MediaDetails {
  details: Record<string, unknown>; authors: string[]; artists: string[];
  tracks: { title: string; length: number }[]; sections: string[];
}
/**
 * Design Pattern - Strategy (UC04, UC11). Mỗi loại media tự biết cách đọc thông tin riêng của mình.
 * ProductDetailsReader là Context; thêm loại mới (ví dụ AudioBook) chỉ thêm một lớp và một dòng đăng ký.
 *
 * Lab 11 - Coupling Data (productId). Cohesion Functional: đọc chi tiết của đúng một loại.
 * Lab 12 - [OCP-02] ĐÃ SỬA ở phía đọc: không còn if/else theo category, không truy vấn thừa Author/Artist/Track.
 */
export interface MediaDetailsLoader { load(db: Queryable, productId: number): Promise<MediaDetails> }

const EMPTY: MediaDetails = { details: {}, authors: [], artists: [], tracks: [], sections: [] };
const names = async (db: Queryable, sql: string, productId: number): Promise<string[]> => (await db.query(sql, [productId])).rows.map(r => r.name);
/** Ngày trả về dạng chữ YYYY-MM-DD để không bị lệch múi giờ. */
async function subtypeRow(db: Queryable, table: string, dateField: string, productId: number) {
  const row = (await db.query(`SELECT *,"${dateField}"::text AS "${dateField}" FROM "${table}" WHERE "productId"=$1`, [productId])).rows[0] ?? {};
  const { productId: _id, ...details } = row;
  return details;
}

export class BookDetailsLoader implements MediaDetailsLoader {
  async load(db: Queryable, productId: number): Promise<MediaDetails> {
    return { ...EMPTY, details: await subtypeRow(db, 'Book', 'publicationDate', productId),
      authors: await names(db, 'SELECT a."name" FROM "Author" a JOIN "BookAuthor" b USING ("authorId") WHERE b."productId"=$1 ORDER BY a."authorId"', productId) };
  }
}
export class CDDetailsLoader implements MediaDetailsLoader {
  async load(db: Queryable, productId: number): Promise<MediaDetails> {
    return { ...EMPTY, details: await subtypeRow(db, 'CD', 'releaseDate', productId),
      artists: await names(db, 'SELECT a."name" FROM "Artist" a JOIN "CDArtist" c USING ("artistId") WHERE c."productId"=$1 ORDER BY a."artistId"', productId),
      tracks: (await db.query('SELECT "title","length" FROM "Track" WHERE "productId"=$1 ORDER BY "trackId"', [productId])).rows };
  }
}
export class DVDDetailsLoader implements MediaDetailsLoader {
  async load(db: Queryable, productId: number): Promise<MediaDetails> {
    return { ...EMPTY, details: await subtypeRow(db, 'DVD', 'releaseDate', productId) };
  }
}
export class NewspaperDetailsLoader implements MediaDetailsLoader {
  async load(db: Queryable, productId: number): Promise<MediaDetails> {
    return { ...EMPTY, details: await subtypeRow(db, 'Newspaper', 'publicationDate', productId),
      sections: await names(db, 'SELECT "name" FROM "NewspaperSection" WHERE "productId"=$1 ORDER BY "sectionId"', productId) };
  }
}

export const MEDIA_DETAILS_LOADERS = Symbol('MEDIA_DETAILS_LOADERS');
export type MediaDetailsLoaders = Readonly<Record<string, MediaDetailsLoader>>;
export const defaultMediaDetailsLoaders = (): MediaDetailsLoaders => ({
  BOOK: new BookDetailsLoader(), CD: new CDDetailsLoader(), DVD: new DVDDetailsLoader(), NEWSPAPER: new NewspaperDetailsLoader(),
});
export const noMediaDetails = (): MediaDetails => ({ details: {}, authors: [], artists: [], tracks: [], sections: [] });
