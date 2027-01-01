import { Component, ElementRef, input, output, signal, viewChild } from '@angular/core';
import { Icon } from './icon';

/**
 * Hộp thoại dùng chung cho mọi *Dialog trong PackageBoundaries (ProductDetailDialog, ConfirmDialog,
 * PaymentFailureDialog, ProductFormDialog, …). Dùng <dialog> gốc: nền mờ, nền phía sau không tương tác,
 * focus bị giữ trong hộp thoại, Esc để đóng (ScreenStandardization §3, §7).
 *
 * Lab 11 - Cohesion Functional: chỉ lo hành vi mở/đóng và khung trình bày.
 * Lab 11 - Coupling Data: nhận tiêu đề/kích thước; nội dung được chiếu vào (content projection) nên
 *   Modal không biết gì về nghiệp vụ. Màn hình có biểu mẫu truyền `dirty` để được hỏi lại trước khi mất dữ liệu.
 *   Design principle - OCP: thêm hộp thoại mới không phải sửa Modal.
 */
@Component({
  selector: 'aims-modal',
  imports: [Icon],
  template: `
    <dialog #dialog class="modal" [class]="'modal modal--' + size()" [attr.aria-labelledby]="titleId"
            (close)="onClosed()" (cancel)="onCancel($event)"
            (pointerdown)="onPointerDown($event)" (click)="closeOnBackdrop($event)">
      <header class="modal__header">
        <div>
          @if (eyebrow()) { <p class="eyebrow">{{ eyebrow() }}</p> }
          <h2 [id]="titleId">{{ heading() }}</h2>
        </div>
        @if (dismissible()) {
          <button type="button" class="icon-btn" aria-label="Đóng" (click)="requestClose()"><aims-icon name="close" [size]="18" /></button>
        }
      </header>
      <div class="modal__body"><ng-content /></div>
      @if (confirming()) {
        <div class="modal__discard" role="alert">
          <span>Bạn có thay đổi chưa lưu. Đóng và bỏ các thay đổi?</span>
          <button type="button" class="btn btn--ghost btn--sm" (click)="confirming.set(false)">Tiếp tục nhập</button>
          <button type="button" class="btn btn--danger btn--sm" (click)="close()">Bỏ thay đổi</button>
        </div>
      }
      <footer class="modal__footer"><ng-content select="[modal-actions]" /></footer>
    </dialog>`,
})
export class Modal {
  private static counter = 0;
  readonly heading = input.required<string>();
  readonly eyebrow = input('');
  readonly size = input<'sm' | 'md' | 'lg'>('md');
  readonly dismissible = input(true);
  /** true khi biểu mẫu bên trong có dữ liệu chưa lưu. */
  readonly dirty = input(false);
  readonly closed = output<void>();
  readonly titleId = 'modal-title-' + ++Modal.counter;
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  protected readonly confirming = signal(false);
  private pressedOnBackdrop = false;

  isOpen() { return this.dialog().nativeElement.open; }
  open() { if (!this.isOpen()) this.dialog().nativeElement.showModal(); }
  close() { if (this.isOpen()) this.dialog().nativeElement.close(); }

  /** Người dùng muốn đóng (nút ✕, Hủy, Esc, bấm nền): hỏi lại nếu còn dữ liệu chưa lưu. */
  requestClose() {
    if (this.dirty()) this.confirming.set(true); else this.close();
  }

  protected isBackdrop(event: Event) { return event.target === this.dialog().nativeElement; }

  // Trả về void để Angular không hủy thao tác chuyển focus và sự kiện change của ô đang nhập.
  protected onPointerDown(event: PointerEvent): void {
    this.pressedOnBackdrop = this.isBackdrop(event);
  }

  /** Chỉ đóng khi cả nhấn và thả chuột đều ở nền; bôi đen chữ rồi thả ra ngoài thì không đóng. */
  protected closeOnBackdrop(event: MouseEvent) {
    if (this.dismissible() && this.pressedOnBackdrop && this.isBackdrop(event)) this.requestClose();
  }

  protected onCancel(event: Event) {
    if (!this.isBackdrop(event)) return;
    event.preventDefault();
    if (this.dismissible()) this.requestClose();
  }

  protected onClosed() { this.confirming.set(false); this.closed.emit(); }
}
