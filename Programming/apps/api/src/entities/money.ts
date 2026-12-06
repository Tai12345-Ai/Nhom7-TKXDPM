/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling - Data. Nhận một giá trị tiền đã lưu (string/number) và trả số nguyên VND.
 *
 * Cohesion - Functional. Chỉ chuẩn hóa và kiểm tra giá trị tiền đọc từ CSDL. Phần tính tổng hóa đơn
 * đã tách sang customer/delivery-fee.ts (trước đây hai trách nhiệm nằm chung file).
 */
export function money(value: string | number): number {
  if (typeof value === 'string' && !/^\d+(?:\.0+)?$/.test(value)) throw new Error('Invalid stored monetary amount');
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result < 0) throw new Error('Invalid stored monetary amount');
  return result;
}
