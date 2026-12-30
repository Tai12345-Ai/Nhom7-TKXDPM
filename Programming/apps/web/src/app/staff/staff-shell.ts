import { Component, computed, inject, viewChild } from '@angular/core';
import { Icon } from '../ui/icon';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { NoticeService } from '../core/notice.service';
import { StatusBadge } from '../ui/status-badge';
import { ChangePasswordDialog } from './change-password.dialog';
import { AuthenticationClient } from './data/authentication.client';

interface NavItem { path: string; label: string; hint: string }
/** Menu theo vai trò (dữ liệu) – thêm chức năng chỉ cần thêm một dòng (OCP). */
const MENU: Record<string, NavItem[]> = {
  PRODUCT_MANAGER: [
    { path: '/staff/orders', label: 'Đơn hàng', hint: 'Duyệt, từ chối, tra cứu' },
    { path: '/staff/reconciliation', label: 'Đối soát thanh toán', hint: 'Tiền cần xử lý tay' },
    { path: '/staff/products', label: 'Sản phẩm & tồn kho', hint: 'Danh mục & nhập xuất' },
    { path: '/staff/history', label: 'Lịch sử sản phẩm', hint: 'Nhật ký thay đổi' },
  ],
  ADMIN: [
    { path: '/staff/accounts', label: 'Tài khoản & vai trò', hint: 'Phân quyền & khóa' },
    { path: '/staff/audit-log', label: 'Nhật ký thao tác', hint: 'Ai đã làm gì, lúc nào' },
  ],
};

/**
 * Khung khu vực nhân viên: thanh bên theo vai trò, thông tin người dùng, đổi mật khẩu (UC23), đăng xuất.
 * Lab 11 - Cohesion Functional (khung + điều hướng). Coupling Data: chỉ đọc user/role từ AuthenticationClient.
 */
@Component({
  selector: 'aims-staff-shell',
  imports: [Icon, RouterOutlet, RouterLink, RouterLinkActive, StatusBadge, ChangePasswordDialog],
  template: `
    <div class="staff">
      <aside class="staff__side">
        <a routerLink="/staff" class="brand brand--light">
          <span class="brand__mark" aria-hidden="true"><i></i><i></i><i></i></span>
          <span class="brand__text"><strong>AIMS</strong><small>Khu vực nhân viên</small></span>
        </a>
        <nav aria-label="Chức năng nhân viên">
          @for (item of menu(); track item.path) {
            <a [routerLink]="item.path" routerLinkActive="is-active" class="staff__link">
              <span>{{ item.label }}</span><small>{{ item.hint }}</small>
            </a>
          }
        </nav>
        <a routerLink="/" class="staff__link staff__link--muted"><aims-icon name="back" [size]="16" /> Về cửa hàng</a>
      </aside>
      <div class="staff__main">
        <header class="staff__top">
          <div class="staff__user">
            <span class="avatar" aria-hidden="true">{{ initial() }}</span>
            <div><strong>{{ auth.user()?.email }}</strong>
              @if (auth.role(); as role) { <aims-status [status]="role" /> }
            </div>
          </div>
          <div class="staff__top-actions">
            <button type="button" class="btn btn--ghost btn--sm" (click)="passwordDialog().open()">Đổi mật khẩu</button>
            <button type="button" class="btn btn--secondary btn--sm" (click)="logout()">Đăng xuất</button>
          </div>
        </header>
        <main id="main" class="staff__content"><router-outlet /></main>
      </div>
    </div>
    <aims-change-password />`,
})
export class StaffShell {
  protected readonly auth = inject(AuthenticationClient);
  private readonly router = inject(Router);
  private readonly notices = inject(NoticeService);
  protected readonly passwordDialog = viewChild.required(ChangePasswordDialog);
  protected readonly menu = computed(() => MENU[this.auth.role() ?? ''] ?? []);
  protected readonly initial = computed(() => (this.auth.user()?.email ?? '?').charAt(0).toUpperCase());

  async logout() {
    await this.auth.logout().catch(() => undefined);
    this.notices.info('Đã đăng xuất.');
    void this.router.navigate(['/staff/login']);
  }
}
