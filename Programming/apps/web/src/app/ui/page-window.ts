/**
 * Các số trang cần hiện quanh trang hiện tại; null là chỗ rút gọn "…". Ví dụ trang 6/20 → 1 … 5 6 7 … 20.
 * Lab 11 - Cohesion Functional; Coupling Data (hai số nguyên → danh sách số trang).
 */
export function pageWindow(current: number, pages: number): (number | null)[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const page = Math.min(Math.max(1, current), pages);
  const shown = [...new Set([1, 2, page - 1, page, page + 1, pages - 1, pages])].filter(n => n >= 1 && n <= pages).sort((a, b) => a - b);
  return shown.flatMap((n, i) => {
    const gap = i ? n - shown[i - 1] : 1;
    return gap === 1 ? [n] : gap === 2 ? [n - 1, n] : [null, n];
  });
}
