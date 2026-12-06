import { Pipe, PipeTransform } from '@angular/core';
import { MediaCategory } from './models';

/**
 * Chuẩn định dạng dữ liệu theo ScreenStandardization §5 (Lab 08).
 *
 * Lab 11 - Cohesion Functional: mỗi hàm/pipe chuyển đúng một loại giá trị thành chuỗi hiển thị.
 * Lab 11 - Coupling Data: nhận giá trị nguyên thủy, không biết màn hình nào đang dùng.
 */

const NUMBER = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

/** Tiền tệ: #,##0 VND, không có phần thập phân. Chấp nhận BIGINT dạng chuỗi từ PostgreSQL. */
export function formatVnd(value: number | string | null | undefined): string {
  const amount = Number(value ?? 0);
  return NUMBER.format(Number.isFinite(amount) ? amount : 0) + ' VND';
}

/** Ngày giờ: DD/MM/YYYY HH:mm (24h). Ngày thuần (YYYY-MM-DD) hiển thị DD/MM/YYYY. */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}`;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

@Pipe({ name: 'vnd' })
export class VndPipe implements PipeTransform {
  transform(value: number | string | null | undefined) { return formatVnd(value); }
}

@Pipe({ name: 'dateTime' })
export class DateTimePipe implements PipeTransform {
  transform(value: string | null | undefined) { return formatDateTime(value); }
}

export const CATEGORY_LABELS: Record<MediaCategory, string> = { BOOK: 'Sách', CD: 'CD', DVD: 'DVD', NEWSPAPER: 'Báo' };
export const CATEGORIES = Object.keys(CATEGORY_LABELS) as MediaCategory[];

@Pipe({ name: 'category' })
export class CategoryPipe implements PipeTransform {
  transform(value: string) { return CATEGORY_LABELS[value as MediaCategory] ?? value; }
}
