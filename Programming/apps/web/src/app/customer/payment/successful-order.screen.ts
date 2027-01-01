import { Component, DestroyRef, inject, signal } from '@angular/core';
import { Icon } from '../../ui/icon';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { DateTimePipe, VndPipe } from '../../core/format';
import { errorMessage } from '../../core/http-error';
import { Invoice, PaymentStatus } from '../../core/models';
import { StatusBadge } from '../../ui/status-badge';
import { CheckoutSteps } from '../checkout/checkout-ui';
import { CartStore } from '../data/cart.store';
import { PayOrderClient, classifyPayment } from '../data/pay-order.client';
import { PlaceOrderClient } from '../data/place-order.client';

const PAYMENT_POLL_MS = 5000;
const ORDER_REVIEW_POLL_MS = 10000;

/**
 * S09 – SuccessfulOrderScreen (UC08 bước 10–14): displayOrderConfirmation / continueShopping.
 * Hiển thị mã đơn, giao dịch, quyết định của cửa hàng, hóa đơn đã thanh toán và trạng thái email.
 * Nếu đơn cần đối soát (NEEDS_REVIEW – thiếu hàng sau khi đã thu tiền) thì báo rõ, không bảo khách trả lại tiền.
 *
 * Lab 11 - Cohesion Functional; Coupling Data (invoiceId).
 */
@Component({
  selector: 'aims-successful-order',
  imports: [Icon, RouterLink, CheckoutSteps, StatusBadge, VndPipe, DateTimePipe],
  host: { '(document:visibilitychange)': 'onVisibilityChange()' },
  template: `
    <aims-checkout-steps current="complete" />
    @if (error()) {
      <div class="callout callout--danger" role="alert">{{ error() }}</div>
    } @else if (!status()) {
      <div class="card skeleton-block" role="status">Đang tải kết quả…</div>
    } @else if (status(); as s) {
      @if (outcome() === 'SUCCESS') {
        <section class="card success-hero" role="status">
          <span class="success-hero__icon"><aims-icon name="check" [size]="30" /></span>
          <div>
            <h1>Cảm ơn bạn! Đơn hàng <span class="mono">#{{ s.order?.orderId }}</span> đã được ghi nhận</h1>
            @switch (s.order?.status) {
              @case ('PENDING') {
                <p class="muted">Đơn đang ở trạng thái <strong>Chờ xử lý (Pending Processing)</strong>. Cửa hàng sẽ duyệt và gửi email thông báo cho bạn.</p>
              }
              @case ('APPROVED') {
                <p class="muted">Trạng thái đơn hiện tại là <strong>Đã duyệt</strong>.</p>
              }
              @case ('REJECTED') {
                <p class="muted">Trạng thái đơn hiện tại là <strong>Đã từ chối</strong>. Bạn có thể kiểm tra email để biết thêm chi tiết.</p>
              }
            }
          </div>
        </section>
      } @else if (outcome() === 'NEEDS_REVIEW') {
        <section class="card callout callout--warning" role="status">
          <h1>Đã nhận thanh toán – đơn hàng đang được đối soát</h1>
          @if (s.refundState === 'SUCCESS') {
            <p>Cửa hàng không thể giao đơn này và <strong>đã hoàn tiền đầy đủ</strong> cho bạn qua PayPal.</p>
          } @else if (s.refundState) {
            <p>Cửa hàng không thể giao đơn này và <strong>đang hoàn tiền</strong> cho bạn qua PayPal. Bạn không cần làm gì thêm.</p>
          } @else {
            <p>Một số sản phẩm có thể vừa hết hàng trong lúc bạn thanh toán. Cửa hàng sẽ kiểm tra và liên hệ qua email; nếu không thể giao, bạn được hoàn tiền đầy đủ. <strong>Vui lòng không thanh toán lại.</strong></p>
          }
        </section>
      } @else {
        <section class="card callout callout--info" role="status">
          <h1>Đang hoàn tất đơn hàng…</h1>
          <p>Thanh toán đang được xác nhận. Trang sẽ tự cập nhật.</p>
        </section>
      }

      <div class="split">
        <div class="stack">
          <section class="card">
            <h2>Thông tin giao dịch</h2>
            <dl class="spec-list">
              <div><dt>Hóa đơn</dt><dd><span class="mono">#{{ invoiceId }}</span> <aims-status [status]="s.invoiceStatus" scope="INVOICE" /></dd></div>
              @if (s.order) { <div><dt>Đơn hàng</dt><dd><span class="mono">#{{ s.order.orderId }}</span> <aims-status [status]="s.order.status" scope="ORDER" /></dd></div> }
              <div><dt>Phương thức</dt><dd>{{ s.attempt?.gateway === 'PAYPAL' ? 'PayPal' : 'VietQR' }}</dd></div>
              @if (s.transaction; as t) {
                <div><dt>Mã giao dịch</dt><dd class="mono">{{ t.providerTransactionId }}</dd></div>
                <div><dt>Nội dung</dt><dd class="mono">{{ t.content }}</dd></div>
                <div><dt>Thời gian</dt><dd>{{ t.transactionDateTime | dateTime }}</dd></div>
              }
              <div><dt>{{ outcome() === 'NEEDS_REVIEW' ? 'Email thông báo' : 'Email xác nhận' }}</dt><dd>{{ emailLabel(s.emailState) }}</dd></div>
            </dl>
          </section>
          @if (invoice(); as bill) {
            <section class="card">
              <h2>Giao đến</h2>
              <p><strong>{{ bill.delivery.receiverName }}</strong> · <span class="mono">{{ bill.delivery.phoneNumber }}</span></p>
              <p>{{ bill.delivery.address }}, {{ bill.delivery.province }}</p>
              <p class="muted">{{ bill.delivery.email }}</p>
            </section>
          }
        </div>
        @if (invoice(); as bill) {
          <aside class="card summary">
            <h2>Đã thanh toán</h2>
            <ul class="mini-lines">
              @for (item of bill.items; track item.productId) {
                <li><span>{{ item.title }} <small>× {{ item.quantity }}</small></span><strong>{{ item.lineAmount | vnd }}</strong></li>
              }
            </ul>
            <dl class="totals"><div class="totals__grand"><dt>Tổng thanh toán</dt><dd>{{ bill.totals.totalAmount | vnd }}</dd></div></dl>
            <button type="button" class="btn btn--primary btn--block" (click)="continueShopping()">Tiếp tục mua sắm</button>
          </aside>
        }
      </div>
    }
    @if (!invoice() && !error()) { <a routerLink="/" class="back-link"><aims-icon name="back" [size]="18" /> Về trang sản phẩm</a> }`,
})
export class SuccessfulOrderScreen {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly payOrder = inject(PayOrderClient);
  private readonly placeOrder = inject(PlaceOrderClient);
  private readonly cart = inject(CartStore);
  protected readonly invoiceId = Number(this.route.snapshot.paramMap.get('id'));
  protected readonly status = signal<PaymentStatus | null>(null);
  protected readonly invoice = signal<Invoice | null>(null);
  protected readonly outcome = signal<ReturnType<typeof classifyPayment>>('WAITING');
  protected readonly error = signal('');
  private timer: ReturnType<typeof setTimeout> | undefined;
  private polls = 0;
  private refreshing = false;
  private destroyed = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      clearTimeout(this.timer);
    });
    void this.placeOrder.getInvoice(this.invoiceId).then(invoice => this.invoice.set(invoice)).catch(() => undefined);
    void this.refresh();
  }

  displayOrderConfirmation(status: PaymentStatus) {
    this.status.set(status);
    this.outcome.set(classifyPayment(status));
  }

  continueShopping() { void this.router.navigate(['/']); }

  protected emailLabel(state: PaymentStatus['emailState']) {
    const sent = this.outcome() === 'NEEDS_REVIEW' ? 'Đã gửi email báo đơn đang được đối soát' : 'Đã gửi email hóa đơn và thông tin giao dịch';
    return { SENT: sent, ABANDONED: 'Không gửi được. Bạn hãy lưu lại mã hóa đơn và mã giao dịch ở trang này', FAILED: 'Chưa gửi được – hệ thống sẽ tự gửi lại', NOT_QUEUED: 'Đang chuẩn bị gửi' }[state as string] ?? 'Đang chờ gửi';
  }

  protected onVisibilityChange() {
    clearTimeout(this.timer);
    if (!document.hidden) void this.refresh();
  }

  private scheduleRefresh(status: PaymentStatus) {
    if (document.hidden) return;
    if ((this.outcome() === 'WAITING' || !['SENT', 'ABANDONED'].includes(status.emailState)) && this.polls < 23) {
      this.polls++;
      this.timer = setTimeout(() => void this.refresh(), PAYMENT_POLL_MS);
    } else if (status.order?.status === 'PENDING') {
      this.timer = setTimeout(() => void this.refresh(), ORDER_REVIEW_POLL_MS);
    }
  }

  private async refresh() {
    if (this.refreshing || this.destroyed) return;
    this.refreshing = true;
    try {
      const status = await this.payOrder.checkPaymentStatus(this.invoiceId);
      if (this.destroyed) return;
      if (status.invoiceStatus !== 'PAID') {
        await this.router.navigate(['/checkout/invoices', this.invoiceId], { replaceUrl: true });
        return;
      }
      const previous = this.status();
      this.error.set('');
      this.displayOrderConfirmation(status);
      if (!previous || previous.order?.orderId !== status.order?.orderId) {
        void this.cart.refresh().catch(() => undefined);
      }
      this.scheduleRefresh(status);
    } catch (error) {
      if (this.destroyed) return;
      const previous = this.status();
      if (previous?.order?.status === 'PENDING') this.scheduleRefresh(previous);
      else this.error.set(errorMessage(error));
    } finally {
      this.refreshing = false;
    }
  }
}
