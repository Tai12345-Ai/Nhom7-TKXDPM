import { Component, ElementRef, effect, inject, viewChild } from '@angular/core';
import { Icon } from './ui/icon';
import { RouterOutlet } from '@angular/router';
import { NoticeService } from './core/notice.service';

/**
 * Gốc ứng dụng: chỉ chứa vùng định tuyến và vùng hiển thị thông báo. Khung khách hàng và khung nhân viên
 * là hai layout riêng (CustomerLayout, StaffShell).
 * Lab 11 - Cohesion Functional; Coupling Data (đọc danh sách thông báo chỉ-đọc).
 */
@Component({
  selector: 'aims-root',
  imports: [Icon, RouterOutlet],
  template: `
    <router-outlet />
    <div #toasts class="toasts" popover="manual" aria-live="polite" aria-atomic="false">
      @for (n of notices.notices(); track n.id) {
        <div class="toast" [class]="'toast toast--' + n.tone" [attr.role]="n.tone === 'error' ? 'alert' : 'status'">
          <span>{{ n.text }}</span>
          <button type="button" class="icon-btn" aria-label="Đóng thông báo" (click)="notices.dismiss(n.id)"><aims-icon name="close" [size]="16" /></button>
        </div>
      }
    </div>`,
})
export class AppComponent {
  protected readonly notices = inject(NoticeService);
  private readonly toasts = viewChild.required<ElementRef<HTMLElement>>('toasts');

  constructor() {
    // Hộp thoại <dialog> nằm ở lớp trên cùng của trình duyệt; mở lại popover để thông báo luôn nổi trên hộp thoại.
    effect(() => {
      const host = this.toasts().nativeElement, visible = this.notices.notices().length > 0;
      if (!host.showPopover) return;
      if (host.matches(':popover-open')) host.hidePopover();
      if (visible) host.showPopover();
    });
  }
}
