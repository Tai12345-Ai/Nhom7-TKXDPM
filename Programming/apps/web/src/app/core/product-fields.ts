import { MediaCategory } from './models';

export interface SubtypeField {
  key: string;
  label: string;
  required: boolean;
  type: 'text' | 'number' | 'date' | 'select';
  options?: { value: string; label: string }[];
  maxLength?: number;
}

/**
 * Thuộc tính riêng của Book/CD/DVD/Newspaper theo SRS Table 19 và bảng SUBTYPES của
 * ProductManagementController (bắt buộc / tùy chọn). Một nguồn duy nhất cho cả ProductDetailDialog
 * (nhãn hiển thị) và ProductFormDialog (sinh biểu mẫu).
 *
 * Lab 11 - Coupling Data / Design principle - OCP: thêm loại media mới chỉ cần thêm một mục dữ liệu,
 * không phải viết thêm nhánh if/else trong component.
 */
export const SUBTYPE_FIELDS: Record<MediaCategory, SubtypeField[]> = {
  BOOK: [
    { key: 'coverType', label: 'Loại bìa', required: true, type: 'select', options: [{ value: 'paperback', label: 'Bìa mềm (paperback)' }, { value: 'hardcover', label: 'Bìa cứng (hardcover)' }] },
    { key: 'publisher', label: 'Nhà xuất bản', required: true, type: 'text', maxLength: 100 },
    { key: 'publicationDate', label: 'Ngày xuất bản', required: true, type: 'date' },
    { key: 'numberOfPages', label: 'Số trang', required: false, type: 'number' },
    { key: 'language', label: 'Ngôn ngữ', required: false, type: 'text', maxLength: 50 },
    { key: 'genre', label: 'Thể loại', required: false, type: 'text', maxLength: 50 },
  ],
  CD: [
    { key: 'recordLabel', label: 'Hãng thu âm', required: true, type: 'text', maxLength: 100 },
    { key: 'genre', label: 'Thể loại', required: true, type: 'text', maxLength: 50 },
    { key: 'releaseDate', label: 'Ngày phát hành', required: false, type: 'date' },
  ],
  DVD: [
    { key: 'discType', label: 'Loại đĩa', required: true, type: 'select', options: [{ value: 'Blu-ray', label: 'Blu-ray' }, { value: 'HD-DVD', label: 'HD-DVD' }] },
    { key: 'director', label: 'Đạo diễn', required: true, type: 'text', maxLength: 100 },
    { key: 'runtime', label: 'Thời lượng (phút)', required: true, type: 'number' },
    { key: 'studio', label: 'Hãng phim', required: true, type: 'text', maxLength: 100 },
    { key: 'language', label: 'Ngôn ngữ', required: true, type: 'text', maxLength: 50 },
    { key: 'subtitles', label: 'Phụ đề', required: true, type: 'text', maxLength: 100 },
    { key: 'releaseDate', label: 'Ngày phát hành', required: false, type: 'date' },
    { key: 'genre', label: 'Thể loại', required: false, type: 'text', maxLength: 50 },
  ],
  NEWSPAPER: [
    { key: 'editorInChief', label: 'Tổng biên tập', required: true, type: 'text', maxLength: 100 },
    { key: 'publisher', label: 'Nhà xuất bản', required: true, type: 'text', maxLength: 100 },
    { key: 'publicationDate', label: 'Ngày phát hành', required: true, type: 'date' },
    { key: 'issueNumber', label: 'Số kỳ', required: false, type: 'text', maxLength: 50 },
    { key: 'publicationFrequency', label: 'Tần suất phát hành', required: false, type: 'text', maxLength: 50 },
    { key: 'ISSN', label: 'ISSN', required: false, type: 'text', maxLength: 20 },
    { key: 'language', label: 'Ngôn ngữ', required: false, type: 'text', maxLength: 50 },
  ],
};
