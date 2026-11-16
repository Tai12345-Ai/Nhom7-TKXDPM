import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Api, Invoice, message } from './api';
import { TotalsCard, Vnd } from './shared';
@Component({ standalone: true, imports: [RouterLink, TotalsCard, Vnd], template: `
  <p class="eyebrow">GIỎ HÀNG → GIAO HÀNG → <strong>HÓA ĐƠN</strong></p>
  @if (loading()) { <p role="status">Đang tải hóa đơn…</p> }
  @if (error()) { <p class="alert" role="alert">{{ error() }}</p><a routerLink="/cart">Về giỏ hàng</a> }
  @if (invoice(); as bill) {
    <div class="page-heading"><div><h1>Hóa đơn #{{ bill.invoiceId }}</h1><p class="intro">Thông tin và giá được lưu tại thời điểm tạo hóa đơn.</p></div><span class="status-pill">{{ bill.status === 'PENDING' ? 'Chờ thanh toán' : bill.status === 'CANCELLED' ? 'Đã hủy' : bill.status }}</span></div>
    @if (bill.status === 'CANCELLED') { <p class="alert">Hóa đơn này đã được thay thế bởi một hóa đơn mới. Vui lòng kiểm tra lại giỏ hàng.</p> }
    <div class="checkout-grid"><div class="stack"><section class="panel"><h2>Sản phẩm</h2>@for (item of bill.items; track item.productId) { <div class="invoice-line"><div><strong>{{ item.title }}</strong><p>{{ item.unitPriceExVAT | vnd }} × {{ item.quantity }} · Chưa VAT</p></div><strong>{{ item.lineAmount | vnd }}</strong></div> }</section>
    <section class="panel"><h2>Giao đến</h2><p><strong>{{ bill.delivery.receiverName }}</strong> · {{ bill.delivery.phoneNumber }}</p><p>{{ bill.delivery.address }}, {{ bill.delivery.province }}</p><p>{{ bill.delivery.email }}</p>@if (bill.delivery.shippingInstructions) { <p class="hint">Ghi chú: {{ bill.delivery.shippingInstructions }}</p> }</section>
    <section class="panel"><h2>Phương thức thanh toán</h2><p>Tích hợp VietQR và PayPal sẽ được bổ sung ở bước tiếp theo. Hóa đơn hiện chưa được thanh toán và chưa tạo đơn hàng.</p><div class="payment-options"><button disabled>VietQR · Sắp có</button><button disabled>PayPal · Sắp có</button></div><p class="hint">Email xác nhận chỉ được gửi khi luồng thanh toán và gửi email hoàn tất; hiện chưa gửi email.</p></section>
    <a routerLink="/cart" class="back-link">← Về giỏ hàng</a></div><aside class="panel summary"><h2>Tổng hóa đơn</h2><aims-totals [totals]="bill.totals"/></aside></div>
  }
` })
export class InvoicePage {
  private api = inject(Api); private route = inject(ActivatedRoute); invoice = signal<Invoice | null>(null); error = signal(''); loading = signal(true);
  constructor() { const id = Number(this.route.snapshot.paramMap.get('id')); void this.api.invoice(id).then(i => this.invoice.set(i)).catch(e => this.error.set(message(e))).finally(() => this.loading.set(false)); }
}
