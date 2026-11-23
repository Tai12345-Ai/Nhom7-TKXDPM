import { Component, ElementRef, Input, ViewChild, inject } from '@angular/core';
import { Router } from '@angular/router';
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. DeliveryPage và InvoicePage nhúng dialog, truyền label khi cần.
 * - External. Dùng Angular Router và HTMLDialogElement.
 *
 * Cohesion - Functional. Hiển thị xác nhận và điều hướng khi người dùng rời checkout.
 */
@Component({ selector: 'aims-exit-checkout', standalone: true, template: `
  <button class="text-button" type="button" (click)="dialog.showModal()">Thoát đặt hàng</button>
  <dialog #dialog aria-labelledby="exit-title"><div class="dialog-heading"><h2 id="exit-title">Thoát đặt hàng?</h2><button type="button" class="icon-button" aria-label="Đóng xác nhận" (click)="dialog.close()">×</button></div>
    <p>Giỏ hàng được giữ lại để bạn có thể tiếp tục mua sau.</p>
    @if (paymentPending) { <p>Nếu đã thanh toán, đơn hàng vẫn được ghi nhận khi có xác nhận từ cổng thanh toán. Thoát trang không hủy giao dịch chuyển tiền.</p> }
    @else { <p>Chưa thanh toán sẽ chưa tạo đơn hàng đã trả tiền.</p> }
    <div class="form-actions"><button type="button" class="button secondary" (click)="dialog.close()">Tiếp tục đặt hàng</button><button type="button" (click)="exit()">Xác nhận thoát</button></div>
  </dialog>` })
export class ExitCheckout {
  @Input() paymentPending = false;
  @ViewChild('dialog', { static: true }) dialog!: ElementRef<HTMLDialogElement>;
  private router = inject(Router);
  exit() { this.dialog.nativeElement.close(); void this.router.navigate(['/']); }
}
