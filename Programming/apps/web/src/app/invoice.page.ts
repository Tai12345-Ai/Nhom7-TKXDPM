import { Component, DestroyRef, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { toDataURL } from 'qrcode';
import { Api, Gateway, Invoice, message, PaymentMethods, PaymentStatus } from './api';
import { TotalsCard, Vnd } from './shared';
import { ExitCheckout } from './exit-checkout';
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Control. pay gửi Gateway qua Api. refresh(showError) quyết định hiển thị lỗi khi polling và
 *   phân nhánh theo trạng thái trả về.
 * - Stamp. Dùng một phần PaymentMethods, PaymentStatus/PaymentAttempt, Invoice và truyền Totals cho
 *   TotalsCard.
 * - Data. Api.invoice/paymentStatus/testVietQR nhận invoiceId. Vnd, TotalsCard và ExitCheckout nhận
 *   dữ liệu hiển thị.
 * - External. Dùng form route của Angular, timer, URL duyệt PayPal và thư viện qrcode.
 *
 * Cohesion - Procedural. Tải hóa đơn và phương thức, kiểm tra trạng thái định kỳ, sau đó cập nhật
 * QR, hóa đơn và giỏ tùy kết quả.
 */
@Component({ standalone: true, imports: [RouterLink, TotalsCard, Vnd, DatePipe, ExitCheckout], template: `
  <p class="eyebrow">GIỎ HÀNG → GIAO HÀNG → <strong>HÓA ĐƠN</strong></p>
  @if (loading()) { <p role="status">Đang tải hóa đơn…</p> }
  @if (error()) { <p class="alert" role="alert">{{ error() }}</p><a routerLink="/cart">Về giỏ hàng</a> }
  @if (invoice(); as bill) {
    <div class="page-heading"><div><h1>Hóa đơn #{{ bill.invoiceId }}</h1><p class="intro">Thông tin và giá được lưu tại thời điểm tạo hóa đơn.</p></div><span class="status-pill">{{ bill.status === 'PENDING' ? 'Chờ thanh toán' : bill.status === 'CANCELLED' ? 'Đã hủy' : bill.status }}</span></div>
    @if (bill.status === 'CANCELLED') { <p class="alert">Hóa đơn này đã được thay thế bởi một hóa đơn mới. Vui lòng kiểm tra lại giỏ hàng.</p> }
    @if (payment()?.finalizationState === 'COMPLETED' && payment()?.invoiceStatus === 'PAID') {
      <section class="panel" role="status"><h2>Đặt hàng thành công</h2><p>Hóa đơn đã thanh toán. Đơn hàng #{{ payment()?.order?.orderId }}: <strong>Pending Processing</strong>.</p>
      <p>Mã giao dịch: {{ payment()?.transaction?.providerTransactionId }}</p><p>Nội dung: {{ payment()?.transaction?.content }}</p><p>Thời gian: {{ payment()?.transaction?.transactionDateTime | date:'dd/MM/yyyy HH:mm' }}</p>
      <p>{{ payment()?.emailState === 'SENT' ? 'Email hóa đơn và thông tin giao dịch đã được gửi.' : payment()?.emailState === 'FAILED' ? 'Email chưa gửi được; hệ thống sẽ thử lại.' : 'Email hóa đơn và thông tin giao dịch đang chờ gửi.' }}</p><a routerLink="/" class="button">Tiếp tục mua sắm</a></section>
    }
    @if (payment()?.finalizationState === 'NEEDS_REVIEW') { <p class="alert" role="status">Đã ghi nhận thanh toán; đơn hàng cần đối soát. Vui lòng không thanh toán lại.</p> }
    <div class="checkout-grid"><div class="stack"><section class="panel"><h2>Sản phẩm</h2>@for (item of bill.items; track item.productId) { <div class="invoice-line"><div><strong>{{ item.title }}</strong><p>{{ item.unitPriceExVAT | vnd }} × {{ item.quantity }} · Chưa VAT</p></div><strong>{{ item.lineAmount | vnd }}</strong></div> }</section>
    <section class="panel"><h2>Giao đến</h2><p><strong>{{ bill.delivery.receiverName }}</strong> · {{ bill.delivery.phoneNumber }}</p><p>{{ bill.delivery.address }}, {{ bill.delivery.province }}</p><p>{{ bill.delivery.email }}</p>@if (bill.delivery.shippingInstructions) { <p class="hint">Ghi chú: {{ bill.delivery.shippingInstructions }}</p> }</section>
    @if (bill.status === 'PENDING') {
    <section class="panel"><h2>Phương thức thanh toán</h2><p>VietQR là phương thức mặc định. Bạn có thể chọn PayPal để thanh toán qua giao diện của cổng thanh toán.</p>
      <div class="payment-options"><button [disabled]="busy() || !methods()?.vietqr?.enabled" (click)="pay('VIETQR')">VietQR</button><button [disabled]="busy() || !methods()?.paypal?.enabled" (click)="pay('PAYPAL')">PayPal</button></div>
      @if (!methods()?.vietqr?.enabled) { <p class="hint">VietQR hiện chưa sẵn sàng.</p> }
      @if (!methods()?.paypal?.enabled) { <p class="hint">PayPal hiện chưa sẵn sàng hoặc chưa có báo giá USD hợp lệ.</p> }
      @if (busy()) { <p role="status">Đang xử lý yêu cầu thanh toán…</p> }
      @if (payment()?.attempt; as attempt) {
        @if (attempt.state === 'UNKNOWN' || attempt.state === 'INITIATING') { <p class="alert" role="status">Đang chờ xác nhận kết quả. Không thanh toán thêm khi chưa xác định được giao dịch trước.</p> }
        @if (attempt.state === 'FAILED') { <p class="alert">Thanh toán chưa thành công. Giỏ hàng được giữ lại; bạn có thể thử lại, sửa giao hàng, sửa giỏ hoặc thoát.</p> }
        @if (attempt.gateway === 'VIETQR' && attempt.state === 'PENDING' && qrImage()) {
          <h3>Quét mã VietQR</h3><img class="payment-qr" [src]="qrImage()" alt="Mã QR thanh toán VietQR"><p>Số tiền: <strong>{{ attempt.amountVnd | vnd }}</strong></p><p>Tài khoản: {{ attempt.bankAccount }}</p><p>Nội dung: <strong>{{ attempt.content }}</strong></p>
          @if (methods()?.sandboxTestCallback) { <button class="button secondary" [disabled]="busy()" (click)="simulate()">Giả lập thanh toán Sandbox</button> }
        }
        @if (attempt.gateway === 'PAYPAL' && attempt.state === 'PENDING' && attempt.approvalUrl) {
          <h3>Xác nhận số tiền PayPal</h3><p>Hóa đơn: {{ attempt.amountVnd | vnd }}. Số tiền PayPal: <strong>{{ attempt.providerAmount }} {{ attempt.currency }}</strong>.</p>
          <p>Tỷ giá: {{ attempt.vndPerUnit }} VND/USD; nguồn: {{ attempt.quoteSource }}; thời điểm: {{ attempt.quotedAt | date:'dd/MM/yyyy HH:mm' }}. Tiền USD được làm tròn đến cent.</p>
          <a class="button" [href]="attempt.approvalUrl">Đồng ý số tiền và tiếp tục PayPal</a>
        }
      }
      <div class="form-actions"><button type="button" class="button secondary" [disabled]="busy()" (click)="refresh()">Kiểm tra kết quả</button><a routerLink="/checkout">Sửa giao hàng</a><aims-exit-checkout [paymentPending]="!!payment()?.attempt"/></div>
    </section> }
    <a routerLink="/cart" class="back-link">← Về giỏ hàng</a></div><aside class="panel summary"><h2>Tổng hóa đơn</h2><aims-totals [totals]="bill.totals"/></aside></div>
  }
` })
export class InvoicePage {
  private api = inject(Api); private route = inject(ActivatedRoute); private destroy = inject(DestroyRef);
  invoice = signal<Invoice | null>(null); error = signal(''); loading = signal(true); busy = signal(false);
  methods = signal<PaymentMethods | null>(null); payment = signal<PaymentStatus | null>(null); qrImage = signal('');
  private readonly id = Number(this.route.snapshot.paramMap.get('id')); private qrPayload = ''; private refreshing = false;
  constructor() {
    void Promise.all([this.api.invoice(this.id), this.api.methods()]).then(([bill, methods]) => { this.invoice.set(bill); this.methods.set(methods); return this.refresh(); }).catch(e => this.error.set(message(e))).finally(() => this.loading.set(false));
    const timer = setInterval(() => { if (this.payment()?.finalizationState !== 'COMPLETED') void this.refresh(false); }, 5000);
    this.destroy.onDestroy(() => clearInterval(timer));
  }
  async refresh(showError = true) {
    if (this.refreshing) return; this.refreshing = true;
    try {
      const status = await this.api.paymentStatus(this.id); this.payment.set(status);
      if (status.attempt?.qrCode && status.attempt.qrCode !== this.qrPayload) { this.qrPayload = status.attempt.qrCode; this.qrImage.set(await toDataURL(this.qrPayload, { width: 280, margin: 2 })); }
      if (status.invoiceStatus === 'PAID') { this.invoice.set(await this.api.invoice(this.id)); await this.api.refreshCart(); }
    } catch (e) { if (showError) this.error.set(message(e)); }
    finally { this.refreshing = false; }
  }
  async pay(gateway: Gateway) {
    if (this.busy()) return; this.busy.set(true); this.error.set('');
    try { await this.api.initiatePayment(this.id, gateway); await this.refresh(); }
    catch (e) { this.error.set(message(e)); await this.refresh(false); }
    finally { this.busy.set(false); }
  }
  async simulate() {
    this.busy.set(true); this.error.set('');
    try { await this.api.testVietQR(this.id); await this.refresh(); } catch (e) { this.error.set(message(e)); } finally { this.busy.set(false); }
  }
}
