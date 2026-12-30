import { Component, inject, input, output, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { Modal } from '../../ui/modal';
import { ConfirmExitDialog } from '../checkout/confirm-exit.dialog';

/**
 * S08 – PaymentFailureDialog (UC09/UC10 alt. flow): displayPaymentFailure / retryPayment / editDelivery /
 * editCart / requestExitCheckout / closeDialog. Giỏ hàng và hóa đơn được giữ để khách chọn tiếp.
 *
 * Lab 11 - Cohesion Functional: trình bày lỗi thanh toán và các lựa chọn khắc phục.
 * Lab 11 - Coupling Data: nhận invoiceId, tên phương thức + thông điệp; phát sự kiện `retry` để màn hình cha tự
 *   gọi lại đúng cổng (dialog không phụ thuộc PayOrderClient).
 */
@Component({
  selector: 'aims-payment-failure',
  imports: [Modal, ConfirmExitDialog],
  template: `
    <aims-modal heading="Thanh toán chưa thành công" eyebrow="THANH TOÁN" size="sm">
      <div class="failure">
        <span class="failure__icon" aria-hidden="true">!</span>
        <div>
          <p><strong>{{ paymentMethod() }}</strong>: {{ failureMessage() }}</p>
          <p class="muted">Giỏ hàng và hóa đơn vẫn được giữ. Bạn có thể thử lại, đổi phương thức thanh toán, sửa thông tin hoặc thoát.</p>
        </div>
      </div>
      <div modal-actions class="actions-wrap">
        <button type="button" class="btn btn--ghost" (click)="editCart()">Sửa giỏ hàng</button>
        <button type="button" class="btn btn--ghost" (click)="editDelivery()">Sửa giao hàng</button>
        <button type="button" class="btn btn--ghost" (click)="requestExitCheckout()">Thoát</button>
        <button type="button" class="btn btn--secondary" (click)="changeMethod()">Đổi phương thức</button>
        <button type="button" class="btn btn--primary" (click)="retryPayment()">Thử lại</button>
      </div>
    </aims-modal>
    <aims-confirm-exit [paymentStarted]="true" />`,
})
export class PaymentFailureDialog {
  readonly invoiceId = input.required<number>();
  readonly retry = output<void>();
  private readonly modal = viewChild.required(Modal);
  private readonly exitDialog = viewChild.required(ConfirmExitDialog);
  private readonly router = inject(Router);
  protected readonly paymentMethod = signal('');
  protected readonly failureMessage = signal('');

  displayPaymentFailure(method: string, message: string) {
    this.paymentMethod.set(method);
    this.failureMessage.set(message);
    this.modal().open();
  }
  retryPayment() { this.closeDialog(); this.retry.emit(); }
  changeMethod() { this.closeDialog(); void this.router.navigate(['/checkout/invoices', this.invoiceId()]); }
  editDelivery() { this.closeDialog(); void this.router.navigate(['/checkout/delivery']); }
  editCart() { this.closeDialog(); void this.router.navigate(['/cart']); }
  requestExitCheckout() { this.closeDialog(); this.exitDialog().showExitConfirmation(); }
  closeDialog() { this.modal().close(); }
}
