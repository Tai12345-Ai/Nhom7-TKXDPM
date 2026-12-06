import { HttpErrorResponse } from '@angular/common/http';

/**
 * Chuyển lỗi HTTP thành thông điệp tiếng Việt ngắn gọn, hành động được (ScreenStandardization §7).
 * Server trả `{ statusCode, message }` từ ApplicationErrorFilter (ExceptionHierarchy).
 *
 * Lab 11 - Cohesion Functional. Coupling Data: nhận một đối tượng lỗi, trả về chuỗi.
 */
export function errorMessage(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    const detail = error.error?.message;
    if (Array.isArray(detail)) return detail.join(' ');
    if (typeof detail === 'string' && detail) return detail;
    if (error.status === 0) return 'Không kết nối được máy chủ AIMS. Kiểm tra mạng rồi thử lại.';
    if (error.status === 401) return 'Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại.';
    if (error.status === 403) return 'Bạn không có quyền thực hiện thao tác này.';
    if (error.status === 404) return 'Không tìm thấy dữ liệu được yêu cầu.';
    if (error.status >= 500) return 'Hệ thống đang bận. Vui lòng thử lại sau ít phút.';
  }
  return 'Không thể hoàn tất thao tác. Vui lòng thử lại.';
}

export function isUnauthorized(error: unknown) {
  return error instanceof HttpErrorResponse && error.status === 401;
}
