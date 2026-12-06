import { Component, ElementRef, input, output, viewChild } from '@angular/core';
import { Icon } from './icon';

/**
 * Hộp thoại dùng chung cho mọi *Dialog trong PackageBoundaries (ProductDetailDialog, ConfirmDialog,
 * PaymentFailureDialog, ProductFormDialog, …). Dùng <dialog> gốc: nền mờ, nền phía sau không tương tác,
 * focus bị giữ trong hộp thoại, Esc để đóng (ScreenStandardization §3, §7).
 *
 * Lab 11 - Cohesion Functional: chỉ lo hành vi mở/đóng và khung trình bày.
 * Lab 11 - Coupling Data: nhận tiêu đề/kích thước; nội dung được chiếu vào (content projection) nên
 *   Modal không biết gì về nghiệp vụ. Design principle - OCP: thêm hộp thoại mới không phải sửa Modal.
 */
@Component({
  selector: 'aims-modal',
  imports: [Icon],
  template: `
    <dialog #dialog class="modal" [class]="'modal modal--' + size()" [attr.aria-labelledby]="titleId"
            (close)="closed.emit()" (click)="closeOnBackdrop($event)">
      <header class="modal__header">
        <div>
          @if (eyebrow()) { <p class="eyebrow">{{ eyebrow() }}</p> }
          <h2 [id]="titleId">{{ heading() }}</h2>
        </div>
        @if (dismissible()) {
          <button type="button" class="icon-btn" aria-label="Đóng" (click)="close()"><aims-icon name="close" [size]="18" /></button>
        }
      </header>
      <div class="modal__body"><ng-content /></div>
      <footer class="modal__footer"><ng-content select="[modal-actions]" /></footer>
    </dialog>`,
})
export class Modal {
  private static counter = 0;
  readonly heading = input.required<string>();
  readonly eyebrow = input('');
  readonly size = input<'sm' | 'md' | 'lg'>('md');
  readonly dismissible = input(true);
  readonly closed = output<void>();
  readonly titleId = 'modal-title-' + ++Modal.counter;
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  open() { if (!this.dialog().nativeElement.open) this.dialog().nativeElement.showModal(); }
  close() { if (this.dialog().nativeElement.open) this.dialog().nativeElement.close(); }

  protected closeOnBackdrop(event: MouseEvent) {
    if (this.dismissible() && event.target === this.dialog().nativeElement) this.close();
  }
}
