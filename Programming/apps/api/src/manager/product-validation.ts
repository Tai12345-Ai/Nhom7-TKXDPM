import { InvalidInputException, InvalidPriceException } from '../exceptions/aims.exceptions';

export interface ProductInput {
  title: string; category: 'BOOK' | 'CD' | 'DVD' | 'NEWSPAPER'; description: string;
  height: number; width: number; length: number; weight: number; barcode: string;
  originalValue: number; currentPrice: number; stockQuantity: number;
  details: Record<string, any>; authors?: string[]; artists?: string[];
  tracks?: { title: string; length: number }[]; sections?: string[];
}
export const COMMON_COLUMNS = ['title', 'category', 'description', 'height', 'width', 'length', 'weight', 'barcode', 'originalValue', 'currentPrice', 'stockQuantity'] as const;
export const SUBTYPES = {
  BOOK: { table: 'Book', required: ['coverType', 'publisher', 'publicationDate'], optional: ['numberOfPages', 'language', 'genre'] },
  CD: { table: 'CD', required: ['recordLabel', 'genre'], optional: ['releaseDate'] },
  DVD: { table: 'DVD', required: ['discType', 'director', 'runtime', 'studio', 'language', 'subtitles'], optional: ['releaseDate', 'genre'] },
  NEWSPAPER: { table: 'Newspaper', required: ['editorInChief', 'publisher', 'publicationDate'], optional: ['issueNumber', 'publicationFrequency', 'ISSN', 'language'] },
} as const;
export const text = (v: unknown, max: number) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
export const integer = (v: unknown, min: number, max = 1_000_000_000_000) => Number.isSafeInteger(v) && (v as number) >= min && (v as number) <= max;
function calendarDate(v: unknown) {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
}

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling - Data. Nhận một ProductInput; bảng SUBTYPES (dữ liệu) chọn tập trường bắt buộc/tùy chọn
 * theo category, thay cho rẽ nhánh luồng xử lý.
 *
 * Cohesion - Procedural (chấp nhận được, Lab 11 §2.2.4). Kiểm tra lần lượt loại, giá (OTH-06: 60%–120%),
 * trường chung, kích thước, chi tiết subtype, credits/tracks. Đã tách khỏi ProductManagementController
 * để lớp đó chỉ còn các thao tác nghiệp vụ trên CSDL.
 */
/**
 * Lab 12 - Design Principles (SOLID) · PIC: Vũ Tuấn Minh (UC11)
 *
 * [SRP] Đạt. Chỉ kiểm tra ProductInput (đã tách khỏi controller ở Lab 11).
 * [OCP-02] VI PHẠM. Bảng SUBTYPES là điểm mở rộng tốt, nhưng vẫn còn rẽ nhánh cứng: BOOK → coverType,
 *   DVD → discType, BOOK/CD → authors/artists, CD → tracks, và chuỗi so sánh key để chọn độ dài tối đa.
 *   Thêm loại media hoặc trường mới phải sửa hàm. → Cải tiến: mỗi MediaTypeHandler tự khai báo
 *   validate(details) và FieldSpec {key, type, maxLength, allowedValues}; validateProduct chỉ duyệt spec.
 */
export function validateProduct(input: ProductInput): void {
  if (!input || Array.isArray(input) || !Object.hasOwn(SUBTYPES, input.category)) throw new InvalidInputException('Loại sản phẩm không hợp lệ; mỗi lần chỉ thêm/sửa một sản phẩm.');
  if (!integer(input.originalValue, 1) || !integer(input.currentPrice, 0) || input.currentPrice * 100 < input.originalValue * 60 || input.currentPrice * 100 > input.originalValue * 120) throw new InvalidPriceException('Giá hiện tại phải nằm trong 60%–120% giá trị gốc.');
  if (!text(input.title, 255) || !text(input.description, 10000) || !text(input.barcode, 50) || !integer(input.stockQuantity, 0, 2_147_483_647)) throw new InvalidInputException('Thiếu hoặc sai thông tin sản phẩm bắt buộc.');
  for (const key of ['height', 'width', 'length', 'weight'] as const) if (!Number.isFinite(input[key]) || input[key] <= 0) throw new InvalidInputException('Kích thước và khối lượng phải dương.');
  const schema = SUBTYPES[input.category], detail = input.details;
  if (!detail || typeof detail !== 'object' || Array.isArray(detail) || Object.keys(detail).some(k => ![...schema.required, ...schema.optional].includes(k as never))) throw new InvalidInputException('Thông tin riêng theo loại sản phẩm không hợp lệ.');
  for (const key of schema.required) if (detail[key] === null || detail[key] === undefined || detail[key] === '') throw new InvalidInputException(`Thiếu ${key}.`);
  for (const [key, value] of Object.entries(detail)) {
    if (value === null || value === undefined) continue;
    if (['publicationDate', 'releaseDate'].includes(key)) { if (!calendarDate(value)) throw new InvalidInputException('Ngày không hợp lệ.'); }
    else if (['runtime', 'numberOfPages'].includes(key)) { if (!integer(value, 1, 2_147_483_647)) throw new InvalidInputException(`${key} phải là số nguyên dương.`); }
    else if (!text(value, key === 'issueNumber' || key === 'publicationFrequency' || key === 'language' || key === 'genre' || key === 'coverType' || key === 'discType' ? 50 : key === 'ISSN' ? 20 : 100)) throw new InvalidInputException(`${key} không hợp lệ.`);
  }
  // Lab 12 [OCP-02]: quy tắc riêng từng loại viết cứng → mỗi MediaTypeHandler tự validate.
  if (input.category === 'BOOK' && !['paperback', 'hardcover'].includes(detail.coverType.toLowerCase())) throw new InvalidInputException('Loại bìa không hợp lệ.');
  if (input.category === 'DVD' && !['Blu-ray', 'HD-DVD'].includes(detail.discType)) throw new InvalidInputException('Loại đĩa phải là Blu-ray hoặc HD-DVD.');
  const names = input.category === 'BOOK' ? input.authors : input.category === 'CD' ? input.artists : undefined;
  if (['BOOK', 'CD'].includes(input.category) && (!Array.isArray(names) || !names.length || names.some(n => !text(n, 100)))) throw new InvalidInputException('Cần ít nhất một tác giả/nghệ sĩ.');
  if (input.category === 'CD' && (!Array.isArray(input.tracks) || !input.tracks.length || input.tracks.some(t => !text(t?.title, 150) || !integer(t?.length, 1, 2_147_483_647)))) throw new InvalidInputException('Danh sách track không hợp lệ.');
  if (input.sections !== undefined && (!Array.isArray(input.sections) || input.sections.some(s => !text(s, 100)))) throw new InvalidInputException('Mục báo không hợp lệ.');
}

