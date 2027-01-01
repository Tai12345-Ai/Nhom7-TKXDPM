import { Component, DestroyRef, computed, inject, signal, viewChild } from '@angular/core';
import { Icon } from '../../ui/icon';
import { ActivatedRoute, Router } from '@angular/router';
import { toDataURL } from 'qrcode';
import { VndPipe } from '../../core/format';
import { errorMessage } from '../../core/http-error';
import { Invoice, PaymentAttempt, PaymentMethods, PaymentStatus } from '../../core/models';
import { NoticeService } from '../../core/notice.service';
import { StatusBadge } from '../../ui/status-badge';
import { CheckoutSteps, InvoiceSummaryCard } from '../checkout/checkout-ui';
import { PayOrderClient, classifyPayment, isReplaced } from '../data/pay-order.client';
import { PlaceOrderClient } from '../data/place-order.client';
import { PaymentFailureDialog } from './payment-failure.dialog';

const POLL_MS = 4000;

/**
 * S06 – QRPaymentScreen (UC09 Pay Order bằng VietQR):
 * displayQRCode / displayPaymentStatus / switchToPayPal / backToInvoice.
 * Kết quả chỉ được coi là thành công khi máy chủ AIMS nhận transaction-sync hợp lệ từ VietQR
 * (SD CheckPaymentStatus) – màn hình chỉ hỏi trạng thái định kỳ, không tự kết luận.
 *
 * Lab 11 - Cohesion Functional: hiển thị mã QR và theo dõi kết quả của một lần thanh toán.
 * Lab 11 - Coupling Data: invoiceId → PayOrderClient; lỗi chuyển cho PaymentFailureDialog qua (method, message).
 */
@Component({
  selector: 'aims-qr-payment',
  imports: [Icon, CheckoutSteps, InvoiceSummaryCard, PaymentFailureDialog, StatusBadge, VndPipe],
  template: `
    <aims-checkout-steps current="payment" />
    <header class="page-head">
      <h1>Thanh toán bằng VietQR</h1>
      <p class="muted">Mở ứng dụng ngân hàng, quét mã và chuyển <strong>đúng số tiền và nội dung</strong> bên dưới. Trang tự cập nhật khi nhận được tiền.</p>
    </header>
    <div class="split">
      <section class="card qr-card" aria-live="polite">
        @if (replaced()) {
          <div class="callout callout--warning" role="status">
            <strong>Mã QR này đã được thay bằng một lần thanh toán khác.</strong> Đừng chuyển tiền theo mã cũ.
            Hãy tiếp tục ở tab kia, hoặc bấm “Tạo mã mới” để trả bằng VietQR tại đây.
          </div>
        } @else if (expired()) {
          <div class="callout callout--warning" role="status">
            <strong>Mã QR đã hết hạn.</strong> Hàng không còn được giữ cho bạn. Bấm “Tạo mã mới” để thanh toán tiếp.
            Nếu bạn vừa chuyển tiền bằng mã cũ, đừng chuyển lại: hãy bấm “Kiểm tra ngay”.
          </div>
        } @else if (qrImage(); as image) {
          <div class="qr-card__code">
            <img [src]="image" alt="Mã QR thanh toán VietQR" width="260" height="260">
            <aims-status status="WAITING" scope="PAYMENT" />
          </div>
          <div class="qr-card__info">
            <p class="label">Số tiền</p>
            <p class="amount">{{ attempt()!.amountVnd | vnd }}</p>
            <p class="label">Nội dung chuyển khoản</p>
            <div class="copy-field"><span class="mono">{{ attempt()!.content }}</span>
              <button type="button" class="btn btn--ghost btn--sm" (click)="copy(attempt()!.content ?? '')">Sao chép</button>
            </div>
            @if (methods()?.vietqr?.bankCode; as bankCode) {
              <p class="label">Ngân hàng</p>
              <p class="mono">{{ bankCode }}</p>
            }
            @if (methods()?.vietqr?.accountName; as accountName) {
              <p class="label">Chủ tài khoản</p>
              <p class="mono">{{ accountName }}</p>
            }
            @if (attempt()!.bankAccount) {
              <p class="label">Tài khoản nhận</p>
              <p class="mono">{{ attempt()!.bankAccount }}</p>
            }
            @if (remaining() !== null) {
              <p class="label">Mã còn hiệu lực</p>
              <p class="mono" data-testid="qr-countdown">{{ countdown() }}</p>
            }
            <p class="caption">Đang chờ xác nhận từ ngân hàng… (tự kiểm tra mỗi {{ pollSeconds }} giây)</p>
            @if (methods()?.sandboxTestCallback) {
              <button type="button" class="btn btn--primary btn--block" [disabled]="busy()" (click)="simulate()">Giả lập thanh toán thành công (Sandbox)</button>
              <p class="caption">Chỉ dùng cho môi trường thử nghiệm của môn học.</p>
            }
          </div>
        } @else if (busy()) {
          <div class="skeleton-block" role="status">Đang tạo mã QR…</div>
        } @else {
          <div class="callout callout--warning" role="status">Chưa có mã QR. Bấm “Thử lại” hoặc chọn phương thức khác.</div>
        }
        <div class="form-actions">
          <button type="button" class="btn btn--ghost" [disabled]="busy()" (click)="backToInvoice()"><aims-icon name="back" [size]="18" /> Về hóa đơn</button>
          <button type="button" class="btn btn--ghost" [disabled]="busy()" (click)="checkNow()">Kiểm tra ngay</button>
          @if (!busy() && (expired() || !qrImage())) {
            <button type="button" class="btn btn--primary" (click)="start()">{{ expired() ? 'Tạo mã mới' : 'Thử lại' }}</button>
          }
          @if (methods()?.paypal?.enabled) {
            <button type="button" class="btn btn--external" (click)="switchToPayPal()">Dùng PayPal thay thế</button>
          }
        </div>
      </section>
      @if (invoice(); as bill) { <aims-invoice-summary [invoice]="bill" heading="Tóm tắt thanh toán" /> }
    </div>
    <aims-payment-failure [invoiceId]="invoiceId" (retry)="start()" />`,
})
export class QRPaymentScreen {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly payOrder = inject(PayOrderClient);
  private readonly placeOrder = inject(PlaceOrderClient);
  private readonly notices = inject(NoticeService);
  private readonly failureDialog = viewChild.required(PaymentFailureDialog);
  protected readonly invoiceId = Number(this.route.snapshot.paramMap.get('id'));
  private timer: ReturnType<typeof setInterval> | undefined;
  private polling = false;
  protected readonly pollSeconds = POLL_MS / 1000;

  protected readonly invoice = signal<Invoice | null>(null);
  protected readonly methods = signal<PaymentMethods | null>(null);
  protected readonly attempt = signal<PaymentAttempt | null>(null);
  protected readonly qrImage = signal('');
  protected readonly busy = signal(false);
  private clock: ReturnType<typeof setInterval> | undefined;
  /** Số giây còn lại của mã QR; null khi máy chủ không trả hạn giữ hàng. */
  protected readonly remaining = signal<number | null>(null);
  protected readonly expired = signal(false);
  protected readonly replaced = signal(false);
  /** Tăng mỗi lần xin mã; câu trả lời của lần hỏi trạng thái thuộc lượt trước bị bỏ qua. */
  private round = 0;
  protected readonly countdown = computed(() => {
    const seconds = this.remaining() ?? 0;
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => { this.stopPolling(); clearInterval(this.clock); });
    void Promise.all([this.placeOrder.getInvoice(this.invoiceId), this.payOrder.paymentMethods()])
      .then(([invoice, methods]) => { this.invoice.set(invoice); this.methods.set(methods); })
      .catch(error => this.notices.error(errorMessage(error)));
    void this.start();
  }

  /** generateQRCode là idempotent: nếu đã có giao dịch VietQR đang chờ thì máy chủ trả lại đúng mã cũ. */
  async start() {
    this.stopPolling();
    this.round++;
    this.busy.set(true);
    try {
      await this.displayQRCode(await this.payOrder.generateQRCode(this.invoiceId));
      this.startPolling();
    } catch (error) {
      if (this.attempt()) this.startPolling();
      await this.handleError(error);
    } finally {
      this.busy.set(false);
    }
  }

  async displayQRCode(attempt: PaymentAttempt) {
    this.attempt.set(attempt);
    this.expired.set(false);
    this.replaced.set(false);
    this.startCountdown(attempt.holdSecondsLeft);
    this.qrImage.set(attempt.qrCode ? await toDataURL(attempt.qrCode, { width: 260, margin: 1 }) : '');
  }

  /** Đếm theo số giây máy chủ trả về nên không sai khi đồng hồ máy khách lệch giờ. */
  private startCountdown(secondsLeft: number | null | undefined) {
    clearInterval(this.clock);
    this.remaining.set(null);
    if (secondsLeft === null || secondsLeft === undefined) return;
    const deadline = Date.now() + secondsLeft * 1000;
    const tick = () => {
      const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      this.remaining.set(seconds);
      if (seconds === 0) this.showExpired();
    };
    tick();
    this.clock = setInterval(tick, 1000);
  }

  /** Hết giờ: ẩn mã để khách không quét nhầm; vẫn hỏi trạng thái vì tiền có thể đã chuyển ngay trước đó. */
  private showExpired() {
    clearInterval(this.clock);
    if (this.expired()) return;
    this.expired.set(true);
    this.qrImage.set('');
  }

  displayPaymentStatus(status: PaymentStatus) {
    const outcome = classifyPayment(status);
    if (outcome === 'SUCCESS' || outcome === 'NEEDS_REVIEW') {
      this.stopPolling();
      void this.router.navigate(['/checkout/invoices', this.invoiceId, 'complete'], { replaceUrl: true });
    } else if (isReplaced(this.attempt()?.paymentReference, status) || (outcome === 'NOT_STARTED' && status.attempt)) {
      this.stopPolling();
      this.replaced.set(true);
      this.showExpired();
    } else if (status.attempt?.state === 'EXPIRED') {
      this.showExpired();
    } else if (outcome === 'FAILED') {
      this.stopPolling();
      this.failureDialog().displayPaymentFailure('VietQR', 'Giao dịch không thành công.');
    }
  }

  switchToPayPal() { this.stopPolling(); void this.router.navigate(['/checkout/invoices', this.invoiceId, 'paypal']); }

  /** Rời màn hình QR là hủy mã đang chờ; nếu tiền vừa về thì chuyển sang màn hình kết quả. */
  async backToInvoice() {
    this.stopPolling();
    if (!this.replaced()) await this.payOrder.cancelQRPayment(this.invoiceId).catch(() => undefined);
    void this.router.navigate(['/checkout/invoices', this.invoiceId]);
  }

  async checkNow() { await this.poll(true); }

  async simulate() {
    this.busy.set(true);
    try {
      await this.payOrder.simulateSandboxPayment(this.invoiceId);
      this.notices.info('Đã gửi yêu cầu giả lập. Đang chờ VietQR gọi lại…');
      await this.poll(false);
    } catch (error) {
      this.notices.error(errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }

  protected async copy(text: string) {
    try { await navigator.clipboard.writeText(text); this.notices.success('Đã sao chép nội dung chuyển khoản.'); }
    catch { this.notices.error('Không sao chép được; vui lòng chép thủ công.'); }
  }

  private startPolling() {
    this.stopPolling();
    this.timer = setInterval(() => void this.poll(false), POLL_MS);
  }
  private stopPolling() { if (this.timer) clearInterval(this.timer); this.timer = undefined; }

  private async poll(showError: boolean) {
    if (this.polling) return;
    this.polling = true;
    const round = this.round;
    try {
      const status = await this.payOrder.checkPaymentStatus(this.invoiceId);
      if (round !== this.round) return;
      this.displayPaymentStatus(status);
    }
    catch (error) { if (showError) this.notices.error(errorMessage(error)); }
    finally { this.polling = false; }
    if (showError && this.expired() && !this.replaced()) this.notices.info('AIMS chưa nhận được khoản tiền nào cho hóa đơn này.');
  }

  private async handleError(error: unknown) {
    // Hóa đơn có thể vừa được thanh toán (ví dụ ở tab khác): kiểm tra trước khi báo lỗi.
    const status = await this.payOrder.checkPaymentStatus(this.invoiceId).catch(() => null);
    if (status && classifyPayment(status) !== 'FAILED' && status.invoiceStatus === 'PAID') return this.displayPaymentStatus(status);
    this.failureDialog().displayPaymentFailure('VietQR', errorMessage(error));
  }
}
