import { Component, inject, input, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { Modal } from '../../ui/modal';

/**
 * S10 – ConfirmDialog (UC08 alt. flow, USA-06): showExitConfirmation / keepCheckout / confirmExitCheckout.
 * Giỏ hàng được giữ lại, không có đơn hàng đã thanh toán nào được ghi nhận.
 *
 * Lab 11 - Cohesion Functional: xác nhận rời checkout.
 * Lab 11 - Coupling Data: nhận cờ "đã bắt đầu thanh toán" để chọn câu giải thích phù hợp.
 */
@Component({
  selector: 'aims-confirm-exit',
  imports: [Modal],
  template: `
    <aims-modal #modal heading="Thoát đặt hàng?" eyebrow="XÁC NHẬN" size="sm">
      <p>Giỏ hàng của bạn <strong>vẫn được giữ lại</strong> để tiếp tục mua sau. Hệ thống chưa ghi nhận đơn hàng đã thanh toán nào.</p>
      @if (paymentStarted()) {
        <p class="callout callout--warning">Nếu bạn <strong>đã chuyển tiền</strong>, đừng lo: đơn hàng vẫn được ghi nhận khi cổng thanh toán xác nhận. Thoát trang không hủy giao dịch.</p>
      }
      <div modal-actions>
        <button type="button" class="btn btn--secondary" (click)="keepCheckout()">Tiếp tục đặt hàng</button>
        <button type="button" class="btn btn--danger" (click)="confirmExitCheckout()">Thoát đặt hàng</button>
      </div>
    </aims-modal>`,
})
export class ConfirmExitDialog {
  readonly paymentStarted = input(false);
  private readonly modal = viewChild.required(Modal);
  private readonly router = inject(Router);

  showExitConfirmation() { this.modal().open(); }
  keepCheckout() { this.modal().close(); }
  confirmExitCheckout() {
    this.modal().close();
    void this.router.navigate(['/']);
  }
}
