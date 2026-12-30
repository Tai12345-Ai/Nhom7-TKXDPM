import { Component, inject, signal, viewChild } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { VndPipe } from '../../core/format';
import { errorMessage } from '../../core/http-error';
import { Invoice, PaymentMethods, PaymentStatus } from '../../core/models';
import { StatusBadge } from '../../ui/status-badge';
import { PayOrderClient, classifyPayment } from '../data/pay-order.client';
import { PlaceOrderClient } from '../data/place-order.client';
import { CheckoutSteps, InvoiceSummaryCard } from './checkout-ui';
import { ConfirmExitDialog } from './confirm-exit.dialog';

/**
 * S05 – InvoiceScreen (UC08 bước xem hóa đơn → UC09/UC10):
 * displayInvoice / selectVietQR / selectPayPal / editCart / editDelivery / requestExitCheckout.
 * Hóa đơn là ảnh chụp giá và địa chỉ tại thời điểm lập; VietQR là phương thức mặc định (OTH-16/17).
 *
 * Lab 11 - Cohesion Functional: trình bày hóa đơn và cho chọn phương thức thanh toán.
 * Lab 11 - Coupling Data: chỉ truyền invoiceId sang màn hình thanh toán qua route; không tự gọi cổng thanh toán.
 */
/**
 * Lab 12 - SOLID · OCP-01 · PIC: Trần Hoài Nam (UC09), Ngô Vũ Minh (UC10)
 * [OCP-01] VI PHẠM nhẹ. Template cố định hai nút VietQR/PayPal và biểu thức gateway === 'VIETQR' ? ... : ....
 *   Thêm phương thức thanh toán phải sửa màn hình. → Cải tiến: render danh sách từ getPaymentMethods()
 *   (mỗi phần tử có gateway, nhãn, route), khi backend áp dụng PaymentMethodStrategy.
 * [SRP][LSP][ISP][DIP] Không vi phạm đáng kể.
 */
@Component({
  selector: 'aims-invoice-screen',
  imports: [RouterLink, CheckoutSteps, InvoiceSummaryCard, ConfirmExitDialog, StatusBadge, VndPipe],
  template: `
    <aims-checkout-steps current="review" />
    @if (loading()) {
      <div class="card skeleton-block" role="status">Đang tải hóa đơn…</div>
    } @else if (error()) {
      <div class="callout callout--danger" role="alert">{{ error() }}</div>
      <a routerLink="/cart" class="btn btn--secondary">Về giỏ hàng</a>
    } @else if (displayedInvoice(); as bill) {
      <header class="page-head page-head--row">
        <div>
          <h1>Xem lại hóa đơn <span class="mono">#{{ bill.invoiceId }}</span></h1>
          <p class="muted">Kiểm tra sản phẩm, địa chỉ, VAT và phí giao hàng trước khi thanh toán.</p>
        </div>
        <aims-status [status]="bill.status" scope="INVOICE" />
      </header>

      @if (bill.status === 'CANCELLED') {
        <div class="callout callout--warning" role="alert">
          Hóa đơn này không còn hiệu lực vì giỏ hàng hoặc thông tin giao hàng đã thay đổi.
          <a routerLink="/checkout/delivery">Lập hóa đơn mới</a>
        </div>
      }
      @if (resumable(); as gateway) {
        <div class="callout callout--info">
          Bạn đang có một giao dịch {{ gateway === 'VIETQR' ? 'VietQR' : 'PayPal' }} chờ thanh toán.
          <button type="button" class="link-btn" (click)="gateway === 'VIETQR' ? selectVietQR() : selectPayPal()">Tiếp tục thanh toán</button>
        </div>
      }

      <div class="split">
        <div class="stack">
          <section class="card">
            <h2>Sản phẩm</h2>
            <ul class="lines lines--compact">
              @for (item of bill.items; track item.productId) {
                <li class="invoice-line">
                  <div><strong>{{ item.title }}</strong><p class="caption">{{ item.unitPriceExVAT | vnd }} × {{ item.quantity }} · chưa VAT</p></div>
                  <strong>{{ item.lineAmount | vnd }}</strong>
                </li>
              }
            </ul>
          </section>
          <section class="card">
            <div class="card__head"><h2>Giao đến</h2>
              @if (bill.status === 'PENDING') { <button type="button" class="link-btn" (click)="editDelivery()">Sửa</button> }
            </div>
            <p><strong>{{ bill.delivery.receiverName }}</strong> · <span class="mono">{{ bill.delivery.phoneNumber }}</span></p>
            <p>{{ bill.delivery.address }}, {{ bill.delivery.province }}</p>
            <p class="muted">{{ bill.delivery.email }}@if (bill.delivery.shippingInstructions) { · {{ bill.delivery.shippingInstructions }} }</p>
          </section>

          @if (bill.status === 'PENDING') {
            <section class="card">
              <h2>Chọn phương thức thanh toán</h2>
              <div class="pay-options">
                <button type="button" class="pay-option" [disabled]="!methods()?.vietqr?.enabled" (click)="selectVietQR()">
                  <span class="pay-option__title">VietQR <span class="badge badge--success">Mặc định</span></span>
                  <span class="caption">Quét mã QR bằng ứng dụng ngân hàng. Thanh toán bằng VND.</span>
                  @if (!methods()?.vietqr?.enabled) { <span class="caption field-error">Cổng thanh toán VietQR hiện tạm chưa khả dụng.</span> }
                </button>
                <button type="button" class="pay-option pay-option--external" [disabled]="!methods()?.paypal?.enabled" (click)="selectPayPal()">
                  <span class="pay-option__title">PayPal / Thẻ tín dụng</span>
                  <span class="caption">Chuyển sang trang PayPal. Số tiền được quy đổi sang USD và hiển thị trước khi xác nhận.</span>
                  @if (!methods()?.paypal?.enabled) {
                    <span class="caption field-error">{{ payPalUnavailable() }}</span>
                  }
                </button>
              </div>
              <div class="form-actions">
                <button type="button" class="btn btn--ghost" (click)="editCart()">Sửa giỏ hàng</button>
                <button type="button" class="btn btn--ghost" (click)="editDelivery()">Sửa giao hàng</button>
                <button type="button" class="btn btn--ghost" (click)="requestExitCheckout()">Thoát đặt hàng</button>
              </div>
            </section>
          }
        </div>
        <aims-invoice-summary [invoice]="bill" />
      </div>
    }
    <aims-confirm-exit [paymentStarted]="!!resumable()" />`,
})
export class InvoiceScreen {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly placeOrder = inject(PlaceOrderClient);
  private readonly payOrder = inject(PayOrderClient);
  private readonly exitDialog = viewChild.required(ConfirmExitDialog);
  private readonly invoiceId = Number(this.route.snapshot.paramMap.get('id'));

  protected readonly displayedInvoice = signal<Invoice | null>(null);
  protected readonly methods = signal<PaymentMethods | null>(null);
  protected readonly resumable = signal<'VIETQR' | 'PAYPAL' | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal('');

  constructor() { void this.load(); }

  displayInvoice(invoice: Invoice) { this.displayedInvoice.set(invoice); }
  selectVietQR() { void this.router.navigate(['/checkout/invoices', this.invoiceId, 'vietqr']); }
  selectPayPal() { void this.router.navigate(['/checkout/invoices', this.invoiceId, 'paypal']); }
  editCart() { void this.router.navigate(['/cart']); }
  editDelivery() { void this.router.navigate(['/checkout/delivery']); }
  requestExitCheckout() { this.exitDialog().showExitConfirmation(); }

  /** Lý do PayPal chưa dùng được, theo trạng thái máy chủ trả về. */
  protected payPalUnavailable() {
    const state = this.methods()?.paypal?.state;
    if (state === 'MISSING_CURRENCY_QUOTE') return 'Tạm chưa có tỷ giá quy đổi USD khả dụng cho PayPal.';
    if (state === 'EXPIRED_CURRENCY_QUOTE') return 'Tỷ giá USD của cửa hàng đã hết hạn. Bạn vui lòng thanh toán bằng VietQR hoặc quay lại sau.';
    return 'Cổng thanh toán PayPal hiện tạm chưa khả dụng.';
  }

  private async load() {
    try {
      const [invoice, methods, status] = await Promise.all([
        this.placeOrder.getInvoice(this.invoiceId), this.payOrder.paymentMethods(), this.payOrder.checkPaymentStatus(this.invoiceId),
      ]);
      if (this.redirectIfPaid(status)) return;
      this.displayInvoice(invoice);
      this.methods.set(methods);
      this.resumable.set(classifyPayment(status) === 'WAITING' && status.attempt ? status.attempt.gateway : null);
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.loading.set(false);
    }
  }

  /** Hóa đơn đã thanh toán thì không cho thanh toán lại: chuyển thẳng tới S09. */
  private redirectIfPaid(status: PaymentStatus) {
    if (status.invoiceStatus !== 'PAID') return false;
    void this.router.navigate(['/checkout/invoices', this.invoiceId, 'complete'], { replaceUrl: true });
    return true;
  }
}
