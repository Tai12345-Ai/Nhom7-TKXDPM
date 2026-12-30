import { Component, inject, signal } from '@angular/core';
import { DateTimePipe } from '../../core/format';
import { AuditEntry } from '../../core/models';
import { Pager } from '../../ui/pager';
import { UserAccountClient } from '../data/user-account.client';
import { StaffErrors } from '../staff-access';

const ACTIONS: Record<string, string | undefined> = {
  ACCOUNT_CREATED: 'Tạo tài khoản', ACCOUNT_UPDATED: 'Sửa tài khoản', ADMIN_BOOTSTRAPPED: 'Tạo quản trị viên đầu tiên',
  PASSWORD_RESET_REQUESTED: 'Yêu cầu đặt lại mật khẩu', PASSWORD_RESET_COMPLETED: 'Đặt lại mật khẩu xong', PASSWORD_CHANGED: 'Đổi mật khẩu',
  PAYMENT_CASE_CREATE_ORDER: 'Đối soát: tạo đơn hàng', PAYMENT_CASE_REFUND_PAYPAL: 'Đối soát: hoàn tiền PayPal',
  PAYMENT_CASE_MANUAL_REFUND: 'Đối soát: đã hoàn tiền thủ công', PAYMENT_CASE_NO_ACTION: 'Đối soát: khép hồ sơ',
};
const WORDS: Record<string, string> = {
  email: 'email', status: 'trạng thái', roleName: 'vai trò', ACTIVE: 'hoạt động', BLOCKED: 'bị khóa', DEACTIVATED: 'ngừng hoạt động',
  ADMIN: 'quản trị viên', PRODUCT_MANAGER: 'quản lý sản phẩm',
};
const word = (value: unknown) => WORDS[String(value)] ?? String(value ?? '');

/** Nội dung chi tiết: thay đổi thành "tên: cũ → mới", JSON khác thành "tên: giá trị", văn bản thì giữ nguyên. */
function detailText(details: string | null) {
  if (!details) return '';
  try {
    const data = JSON.parse(details);
    if (data?.before && data?.after) return Object.keys(data.after).filter(k => data.before[k] !== data.after[k]).map(k => `${word(k)}: ${word(data.before[k])} → ${word(data.after[k])}`).join(', ') || 'không đổi gì';
    if (data && typeof data === 'object') return Object.entries(data).map(([k, v]) => `${word(k)}: ${v && typeof v === 'object' ? JSON.stringify(v) : word(v)}`).join(', ');
  } catch { /* văn bản thường */ }
  return details;
}

/**
 * AuditLogScreen (OTH-05): Quản trị viên xem ai đã làm thao tác nhạy cảm nào, với ai và khi nào. Chỉ đọc.
 * Lab 11 - Cohesion Functional; Coupling Data (số trang → UserAccountClient).
 */
@Component({
  selector: 'aims-audit-log',
  imports: [Pager, DateTimePipe],
  template: `
    <header class="page-head">
      <h1>Nhật ký thao tác</h1>
      <p class="muted">Các thao tác nhạy cảm về tài khoản, mật khẩu và đối soát thanh toán, mới nhất trước. Nhật ký không sửa hay xóa được.</p>
    </header>
    <div class="card">
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Thời gian</th><th>Người thực hiện</th><th>Thao tác</th><th>Đối tượng</th><th>Chi tiết</th></tr></thead>
          <tbody>
            @for (e of entries(); track e.auditLogId) {
              <tr><td>{{ e.createdAt | dateTime }}</td><td>{{ e.actorEmail ?? 'Hệ thống' }}</td><td>{{ actions[e.action] ?? e.action }}</td>
                <td>{{ e.targetEmail ?? (e.target ? '#' + e.target : '—') }}</td><td>{{ text(e.details) }}</td></tr>
            } @empty { <tr><td colspan="5" class="table__empty">{{ loading() ? 'Đang tải…' : 'Chưa có thao tác nào.' }}</td></tr> }
          </tbody>
        </table>
      </div>
      <aims-pager [page]="page()" [total]="total()" [pageSize]="50" [busy]="loading()" unit="thao tác" (go)="showPage($event)" />
    </div>`,
})
export class AuditLogScreen {
  private readonly client = inject(UserAccountClient);
  private readonly errors = inject(StaffErrors);
  protected readonly actions = ACTIONS;
  protected readonly text = detailText;
  protected readonly entries = signal<AuditEntry[]>([]);
  protected readonly page = signal(1);
  protected readonly total = signal(0);
  protected readonly loading = signal(true);

  constructor() { void this.showPage(1); }

  async showPage(page: number) {
    this.loading.set(true);
    try {
      const result = await this.client.listAuditLog(page);
      this.page.set(page);
      this.entries.set(result.items);
      this.total.set(result.total ?? result.items.length);
    } catch (error) {
      this.errors.handle(error);
    } finally {
      this.loading.set(false);
    }
  }
}
