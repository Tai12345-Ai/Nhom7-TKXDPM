import { Component, computed, input, output } from '@angular/core';

/**
 * Thanh phân trang của các bảng khu nhân viên: trang hiện tại / tổng số trang và tổng số dòng.
 * Lab 11 - Cohesion Functional; Coupling Data (page, total, pageSize; phát số trang cần mở).
 */
@Component({
  selector: 'aims-pager',
  template: `
    <nav class="pager" [attr.aria-label]="'Phân trang ' + unit()">
      <button type="button" class="btn btn--ghost btn--sm" [disabled]="page() <= 1 || busy()" (click)="go.emit(page() - 1)">‹ Trước</button>
      <span>Trang {{ page() }}/{{ pages() }} · {{ total() }} {{ unit() }}</span>
      <button type="button" class="btn btn--ghost btn--sm" [disabled]="page() >= pages() || busy()" (click)="go.emit(page() + 1)">Sau ›</button>
    </nav>`,
})
export class Pager {
  readonly page = input.required<number>();
  readonly total = input.required<number>();
  readonly pageSize = input.required<number>();
  readonly unit = input('dòng');
  readonly busy = input(false);
  readonly go = output<number>();
  protected readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / this.pageSize())));
}
