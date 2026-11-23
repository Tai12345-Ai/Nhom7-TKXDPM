import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Api, message } from './api';
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. Chuyển đúng invoiceId, token/order ID và state cho Api.capturePayment. message chuẩn hóa
 *   lỗi.
 * - External. Dựa trên query string trả về của PayPal và Angular Router.
 *
 * Cohesion - Procedural. Kiểm tra tham số quay về, chờ capture hoàn tất rồi điều hướng về hóa đơn.
 */
@Component({ standalone: true, imports: [RouterLink], template: `
  <section class="panel"><h1>Xác nhận thanh toán PayPal</h1>
  @if (busy()) { <p role="status">Đang xác nhận giao dịch với PayPal…</p> }
  @if (error()) { <p role="alert" class="alert">{{ error() }}</p> }
  @if (invoiceId) { <a [routerLink]="['/invoices', invoiceId]">Xem hóa đơn và kiểm tra kết quả</a> }
  <p class="hint">Thông tin trên đường dẫn trở về chưa xác nhận tiền đã được thu. Kết quả được kiểm tra tại máy chủ.</p></section>` })
export class PaymentReturnPage {
  private api = inject(Api); private route = inject(ActivatedRoute); private router = inject(Router);
  busy = signal(true); error = signal(''); invoiceId = Number(this.route.snapshot.queryParamMap.get('invoiceId'));
  constructor() { void this.complete(); }
  private async complete() {
    const token = this.route.snapshot.queryParamMap.get('token'), state = this.route.snapshot.queryParamMap.get('state');
    if (!Number.isInteger(this.invoiceId) || this.invoiceId <= 0 || !token || !state) { this.error.set('Thông tin quay về không đầy đủ.'); this.busy.set(false); return; }
    try { await this.api.capturePayment(this.invoiceId, token, state); await this.router.navigate(['/invoices', this.invoiceId], { replaceUrl: true }); }
    catch (e) { this.error.set(message(e)); } finally { this.busy.set(false); }
  }
}
