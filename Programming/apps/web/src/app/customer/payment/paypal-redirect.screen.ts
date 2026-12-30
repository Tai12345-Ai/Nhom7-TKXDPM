import { Component, inject, signal, viewChild } from '@angular/core';
import { Icon } from '../../ui/icon';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { DateTimePipe, VndPipe } from '../../core/format';
import { errorMessage } from '../../core/http-error';
import { Invoice, PaymentAttempt } from '../../core/models';
import { CheckoutSteps, InvoiceSummaryCard } from '../checkout/checkout-ui';
import { PayOrderClient, classifyPayment } from '../data/pay-order.client';
import { PlaceOrderClient } from '../data/place-order.client';
import { PaymentFailureDialog } from './payment-failure.dialog';

/**
 * S07 – PayPalRedirectScreen, phần trước khi rời AIMS (UC10): hiển thị số tiền USD đã quy đổi kèm nguồn tỷ giá
 * (PayPal không hỗ trợ VND – TRC-04) rồi redirectToApproval(approvalUrl). Trang PayPal là giao diện bên ngoài,
 * dùng màu "external" tím để phân biệt (ScreenStandardization §4.2).
 *
 * Lab 11 - Cohesion Functional; Coupling Data (invoiceId → PayOrderClient.startPayPalPayment).
 */
@Component({
  selector: 'aims-paypal-redirect',
  imports: [Icon, CheckoutSteps, InvoiceSummaryCard, PaymentFailureDialog, VndPipe, DateTimePipe],
  template: `
    <aims-checkout-steps current="payment" />
    <header class="page-head">
      <h1>Thanh toán qua PayPal</h1>
      <p class="muted">Bạn sẽ được chuyển sang trang PayPal để đăng nhập và xác nhận. Sau khi xong, PayPal đưa bạn quay lại AIMS.</p>
    </header>
    <div class="split">
      <section class="card card--external">
        @if (attempt(); as a) {
          <h2>Xác nhận số tiền</h2>
          <dl class="totals">
            <div><dt>Tổng hóa đơn</dt><dd>{{ a.amountVnd | vnd }}</dd></div>
            <div class="totals__grand totals__grand--external"><dt>Số tiền thanh toán qua PayPal</dt><dd>{{ a.providerAmount }} {{ a.currency }}</dd></div>
          </dl>
          <p class="caption">Tỷ giá {{ a.vndPerUnit }} VND/{{ a.currency }} · nguồn {{ a.quoteSource }} · lúc {{ a.quotedAt | dateTime }}. Số tiền USD được làm tròn tới cent.</p>
          @if (a.state === 'UNKNOWN') {
            <div class="callout callout--warning">Giao dịch PayPal trước đó đang được đối soát. Vui lòng không thanh toán lại để tránh bị trừ tiền hai lần.</div>
          }
          <div class="form-actions">
            <button type="button" class="btn btn--ghost" (click)="backToInvoice()"><aims-icon name="back" [size]="18" /> Về hóa đơn</button>
            <button type="button" class="btn btn--external btn--lg" [disabled]="!a.approvalUrl || a.state === 'UNKNOWN'" (click)="redirectToApproval(a.approvalUrl!)">Đồng ý và tiếp tục với PayPal →</button>
          </div>
        } @else if (busy()) {
          <div class="skeleton-block" role="status">Đang tạo giao dịch PayPal…</div>
        } @else {
          <div class="callout callout--warning">Chưa tạo được giao dịch PayPal.</div>
          <div class="form-actions">
            <button type="button" class="btn btn--ghost" (click)="backToInvoice()"><aims-icon name="back" [size]="18" /> Về hóa đơn</button>
            <button type="button" class="btn btn--external" (click)="start()">Thử lại</button>
          </div>
        }
      </section>
      @if (invoice(); as bill) { <aims-invoice-summary [invoice]="bill" heading="Tóm tắt thanh toán" /> }
    </div>
    <aims-payment-failure [invoiceId]="invoiceId" (retry)="start()" />`,
})
export class PayPalRedirectScreen {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly payOrder = inject(PayOrderClient);
  private readonly placeOrder = inject(PlaceOrderClient);
  private readonly failureDialog = viewChild.required(PaymentFailureDialog);
  protected readonly invoiceId = Number(this.route.snapshot.paramMap.get('id'));
  protected readonly invoice = signal<Invoice | null>(null);
  protected readonly attempt = signal<PaymentAttempt | null>(null);
  protected readonly busy = signal(false);

  constructor() {
    void this.placeOrder.getInvoice(this.invoiceId).then(invoice => this.invoice.set(invoice)).catch(() => undefined);
    void this.start();
  }

  async start() {
    this.busy.set(true);
    try {
      const attempt = await this.payOrder.startPayPalPayment(this.invoiceId);
      if (attempt.state === 'SUCCESS') {
        await this.router.navigate(['/checkout/invoices', this.invoiceId, 'complete'], { replaceUrl: true });
        return;
      }
      this.attempt.set(attempt);
    } catch (error) {
      this.failureDialog().displayPaymentFailure('PayPal', errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }

  redirectToApproval(approvalUrl: string) { window.location.assign(approvalUrl); }
  async backToInvoice() {
    if (this.attempt()?.state === 'PENDING') {
      await this.payOrder.cancelPayPalPayment(this.invoiceId).catch(() => undefined);
    }
    void this.router.navigate(['/checkout/invoices', this.invoiceId]);
  }
}

/**
 * S07 – PayPalRedirectScreen, phần khi PayPal trả khách về AIMS: handleReturn (capture một lần ở máy chủ)
 * và handleCancel (quay lại hóa đơn để thử lại hoặc đổi phương thức). Tham số trên URL không chứng minh
 * tiền đã được thu – kết quả do máy chủ xác minh với PayPal.
 *
 * Tách thành component riêng vì đây là một route khác (vòng đời khác) – Cohesion Functional.
 * Lab 11 - Coupling Data: invoiceId, token (PayPal order id) và state → PayOrderClient.confirmPayPalPayment.
 */
@Component({
  selector: 'aims-paypal-return',
  imports: [RouterLink, CheckoutSteps, PaymentFailureDialog],
  template: `
    <aims-checkout-steps current="payment" />
    <section class="card center-card" aria-live="polite">
      @if (busy()) {
        <div class="spinner" aria-hidden="true"></div>
        <h1>Đang xác nhận thanh toán với PayPal…</h1>
        <p class="muted">Vui lòng không đóng trang hoặc thanh toán lại.</p>
      } @else if (message()) {
        <h1>{{ cancelled() ? 'Bạn đã hủy thanh toán PayPal' : 'Chưa xác nhận được thanh toán' }}</h1>
        <p class="muted">{{ message() }}</p>
        @if (invoiceId > 0) { <a class="btn btn--primary" [routerLink]="['/checkout/invoices', invoiceId]">Về hóa đơn để chọn lại</a> }
        @else { <a class="btn btn--primary" routerLink="/cart">Về giỏ hàng</a> }
      }
    </section>
    <aims-payment-failure [invoiceId]="invoiceId" (retry)="retry()" />`,
})
export class PayPalReturnScreen {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly payOrder = inject(PayOrderClient);
  private readonly failureDialog = viewChild.required(PaymentFailureDialog);
  protected readonly invoiceId = Number(this.route.snapshot.queryParamMap.get('invoiceId')) || 0;
  protected readonly busy = signal(true);
  protected readonly message = signal('');
  protected readonly cancelled = signal(false);

  constructor() {
    const query = this.route.snapshot.queryParamMap;
    if (query.get('cancelled')) this.handleCancel();
    else void this.handleReturn(query.get('token') ?? '', query.get('state') ?? '');
  }

  async handleReturn(paymentReference: string, state: string) {
    if (this.invoiceId <= 0 || !paymentReference || !state) {
      this.finish('Thông tin PayPal trả về không đầy đủ. Bạn có thể kiểm tra lại hóa đơn.');
      return;
    }
    try {
      let status = await this.payOrder.confirmPayPalPayment(this.invoiceId, paymentReference, state);
      let outcome = classifyPayment(status);
      for (let retry = 0; outcome === 'WAITING' && retry < 3; retry++) {
        await new Promise(resolve => setTimeout(resolve, 1500));
        status = await this.payOrder.checkPaymentStatus(this.invoiceId);
        outcome = classifyPayment(status);
      }
      if (outcome === 'SUCCESS' || outcome === 'NEEDS_REVIEW') {
        await this.router.navigate(['/checkout/invoices', this.invoiceId, 'complete'], { replaceUrl: true });
        return;
      }
      if (outcome === 'WAITING') {
        this.finish('Giao dịch PayPal đang được xác nhận. Vui lòng kiểm tra lại hóa đơn sau ít giây và không thanh toán lại.');
        return;
      }
      this.finish('PayPal chưa xác nhận giao dịch.');
      this.failureDialog().displayPaymentFailure('PayPal', 'PayPal chưa xác nhận giao dịch này.');
    } catch (error) {
      this.finish(errorMessage(error));
      this.failureDialog().displayPaymentFailure('PayPal', errorMessage(error));
    }
  }

  handleCancel() {
    this.cancelled.set(true);
    if (this.invoiceId > 0) {
      void this.payOrder.cancelPayPalPayment(this.invoiceId).catch(() => undefined);
    }
    this.finish('Chưa có khoản tiền nào bị trừ. Giỏ hàng và hóa đơn vẫn được giữ.');
  }

  protected retry() { void this.router.navigate(['/checkout/invoices', this.invoiceId, 'paypal']); }

  private finish(text: string) { this.message.set(text); this.busy.set(false); }
}
