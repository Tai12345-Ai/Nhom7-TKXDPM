import { Component, computed, input } from '@angular/core';

type Tone = 'success' | 'warning' | 'danger' | 'neutral' | 'info';
interface BadgeSpec { label: string; tone: Tone }

/**
 * Bảng tra trạng thái → nhãn tiếng Việt + sắc thái. Một nơi duy nhất cho toàn bộ ứng dụng nên nhãn
 * luôn nhất quán. Màu luôn đi kèm chữ (không truyền nghĩa chỉ bằng màu - §4.2).
 */
const SPECS: Record<string, BadgeSpec> = {
  // MediaProduct.status
  AVAILABLE: { label: 'Đang bán', tone: 'success' },
  OUT_OF_STOCK: { label: 'Hết hàng', tone: 'warning' },
  DEACTIVATED: { label: 'Ngừng bán', tone: 'neutral' },
  // Invoice.status
  'INVOICE:PENDING': { label: 'Chờ thanh toán', tone: 'warning' },
  PAID: { label: 'Đã thanh toán', tone: 'success' },
  CANCELLED: { label: 'Đã thay thế', tone: 'neutral' },
  // Order.status
  'ORDER:PENDING': { label: 'Chờ xử lý', tone: 'warning' },
  APPROVED: { label: 'Đã duyệt', tone: 'success' },
  REJECTED: { label: 'Đã từ chối', tone: 'danger' },
  // UserAccount.status
  ACTIVE: { label: 'Hoạt động', tone: 'success' },
  BLOCKED: { label: 'Bị khóa', tone: 'danger' },
  'ACCOUNT:DEACTIVATED': { label: 'Ngừng hoạt động', tone: 'neutral' },
  // RefundTransaction.status
  'REFUND:PENDING': { label: 'Đang hoàn tiền', tone: 'warning' },
  'REFUND:SUCCESS': { label: 'Đã hoàn tiền', tone: 'success' },
  'REFUND:FAILED': { label: 'Hoàn tiền lỗi – sẽ thử lại', tone: 'danger' },
  'REFUND:UNKNOWN': { label: 'Đang đối soát hoàn tiền', tone: 'warning' },
  // ProductHistory.operationType
  'HISTORY:ADD': { label: 'Thêm mới', tone: 'success' },
  'HISTORY:EDIT': { label: 'Chỉnh sửa', tone: 'info' },
  'HISTORY:DELETE': { label: 'Xóa', tone: 'danger' },
  'HISTORY:DEACTIVATE': { label: 'Ngừng bán', tone: 'neutral' },
  'HISTORY:REACTIVATE': { label: 'Bán lại', tone: 'success' },
  // ReconciliationCase.status
  'CASE:OPEN': { label: 'Chưa xử lý', tone: 'warning' },
  'CASE:RESOLVED': { label: 'Đã xử lý', tone: 'success' },
  // Payment attempt
  'PAYMENT:WAITING': { label: 'Đang chờ thanh toán', tone: 'warning' },
  'PAYMENT:SUCCESS': { label: 'Thanh toán thành công', tone: 'success' },
  'PAYMENT:FAILED': { label: 'Thanh toán thất bại', tone: 'danger' },
  'PAYMENT:EXPIRED': { label: 'Giao dịch đã hết hạn', tone: 'danger' },
  // Role
  ADMIN: { label: 'Quản trị viên', tone: 'info' },
  PRODUCT_MANAGER: { label: 'Quản lý sản phẩm', tone: 'neutral' },
};

/**
 * Lab 11 - Cohesion Functional: hiển thị một trạng thái. Coupling Data: nhận chuỗi trạng thái và
 * (tùy chọn) phạm vi để phân biệt các trạng thái trùng tên giữa entity (vd. PENDING).
 */
@Component({
  selector: 'aims-status',
  template: `<span class="badge" [class]="'badge badge--' + spec().tone">{{ spec().label }}</span>`,
})
export class StatusBadge {
  readonly status = input.required<string>();
  readonly scope = input<'INVOICE' | 'ORDER' | 'ACCOUNT' | 'REFUND' | 'HISTORY' | 'PAYMENT' | 'CASE' | ''>('');
  readonly spec = computed<BadgeSpec>(() => {
    const scoped = this.scope() ? SPECS[`${this.scope()}:${this.status()}`] : undefined;
    return scoped ?? SPECS[this.status()] ?? { label: this.status(), tone: 'neutral' };
  });
}
