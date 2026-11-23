import { Component, DestroyRef, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { debounceTime } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Api, Delivery, message, Totals } from './api';
import { TotalsCard, Vnd } from './shared';
import { ExitCheckout } from './exit-checkout';
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Stamp. Chỉ dùng các trường cần hiển thị hoặc kiểm tra trong CartData và Invoice. TotalsCard
 *   nhận Totals gồm cả weight.
 * - Data. Gọi Api với Delivery và idempotency key. Chuyển bản sao draft qua hợp đồng lưu/đọc.
 *   ExitCheckout, Vnd, TotalsCard hỗ trợ hiển thị.
 * - External. FormBuilder/Validators, RxJS debounce, Router và crypto.randomUUID phục vụ luồng nhập
 *   và báo phí.
 *
 * Cohesion - Sequential. Dữ liệu form sinh báo phí, kết quả hợp lệ cho phép tạo hóa đơn và
 * invoiceId điều hướng sang hóa đơn.
 */
@Component({ standalone: true, imports: [ReactiveFormsModule, RouterLink, TotalsCard, Vnd, ExitCheckout], template: `
  <p class="eyebrow">GIỎ HÀNG → <strong>GIAO HÀNG</strong> → HÓA ĐƠN</p><h1>Thông tin giao hàng</h1><p class="intro">Kiểm tra địa chỉ và tổng tiền trước khi tạo hóa đơn.</p>
  @if (error()) { <p class="alert" role="alert">{{ error() }}</p> }
  @if (loading()) { <p role="status">Đang tải…</p> }
  @else if (!api.cart().items.length) { <section class="panel empty"><h2>Giỏ hàng đang trống</h2><a routerLink="/" class="button">Chọn sản phẩm</a></section> }
  @else { <div class="checkout-grid"><form class="panel delivery-form" [formGroup]="form" (ngSubmit)="submit()">
    <h2>Người nhận hàng</h2><p class="hint">Các trường có dấu * là bắt buộc.</p>
    <div class="field-grid"><label>Họ và tên *<input formControlName="receiverName" autocomplete="shipping name" maxlength="100" [attr.aria-invalid]="invalid('receiverName')">@if (invalid('receiverName')) { <small class="error-text">Nhập họ tên người nhận.</small> }</label>
    <label>Số điện thoại *<input formControlName="phoneNumber" autocomplete="shipping tel" inputmode="tel" maxlength="20" placeholder="0901 234 567" [attr.aria-invalid]="invalid('phoneNumber')">@if (invalid('phoneNumber')) { <small class="error-text">Nhập số Việt Nam gồm 10 chữ số, bắt đầu bằng 0.</small> }</label></div>
    <label>Email nhận hóa đơn *<input type="email" formControlName="email" autocomplete="email" maxlength="254" [attr.aria-invalid]="invalid('email')">@if (invalid('email')) { <small class="error-text">Nhập địa chỉ email hợp lệ.</small> }</label>
    <label>Tỉnh / thành phố *<select formControlName="province" aria-label="Tỉnh / thành phố *"><option value="">Chọn tỉnh / thành phố</option>@for (location of locations(); track location) { <option [value]="location">{{ location }}</option> }</select>@if (invalid('province')) { <small class="error-text">Chọn tỉnh / thành phố.</small> }</label>
    <label>Địa chỉ chi tiết *<input formControlName="address" autocomplete="shipping street-address" maxlength="255" placeholder="Số nhà, đường, phường / xã" [attr.aria-invalid]="invalid('address')">@if (invalid('address')) { <small class="error-text">Nhập địa chỉ nhận hàng.</small> }</label>
    <label>Ghi chú giao hàng<textarea formControlName="shippingInstructions" rows="3" maxlength="500" placeholder="Không bắt buộc"></textarea></label>
    <div class="form-actions"><a routerLink="/cart" class="back-link">← Về giỏ hàng</a><button type="submit" [disabled]="saving() || quoting() || !totals() || api.cart().hasStockIssue">{{ saving() ? 'Đang tạo hóa đơn…' : 'Tạo hóa đơn →' }}</button></div>
    <p class="hint">Bước này lưu hóa đơn chờ thanh toán. Tiền chưa được thu.</p>
    <aims-exit-checkout/>
  </form><aside class="panel summary"><h2>Đơn hàng của bạn</h2>@for (item of api.cart().items; track item.productId) { <div class="order-line"><span>{{ item.title }} <small>× {{ item.quantity }}</small></span><strong>{{ item.lineAmount | vnd }}</strong></div> }
    <hr>@if (quoting()) { <p role="status">Đang tính phí giao hàng…</p> } @else if (totals(); as total) { <aims-totals [totals]="total"/> } @else { <p class="hint">Nhập đủ thông tin hợp lệ để xem tổng tiền chính xác.</p> }
  </aside></div> }
` })
export class DeliveryPage {
  readonly api = inject(Api); private router = inject(Router); private fb = inject(FormBuilder); private destroy = inject(DestroyRef);
  loading = signal(true); saving = signal(false); quoting = signal(false); error = signal(''); totals = signal<Totals | null>(null); locations = signal<string[]>([]);
  private revision = 0; private key = crypto.randomUUID();
  readonly form = this.fb.nonNullable.group({ receiverName: ['', [Validators.required, Validators.maxLength(100), Validators.pattern(/\S/)]], phoneNumber: ['', [Validators.required, Validators.pattern(/^(?=(?:[ .-]*\d){10}$)0\d*(?:([ .-])\d+(?:\1\d+)*)?$/)]], email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]], province: ['', Validators.required], address: ['', [Validators.required, Validators.maxLength(255), Validators.pattern(/\S/)]], shippingInstructions: ['', Validators.maxLength(500)] });
  constructor() {
    this.form.patchValue(this.api.getDeliveryDraft());
    this.form.valueChanges.pipe(takeUntilDestroyed(this.destroy)).subscribe(() => { this.invalidate(); });
    this.form.valueChanges.pipe(debounceTime(350), takeUntilDestroyed(this.destroy)).subscribe(() => { void this.quote(); });
    void Promise.all([this.api.refreshCart(), this.api.locations()]).then(([, locations]) => { this.locations.set(locations); return this.quote(); }).catch(e => this.error.set(message(e))).finally(() => this.loading.set(false));
  }
  invalid(name: keyof typeof this.form.controls) { const c = this.form.controls[name]; return c.touched && c.invalid; }
  private delivery(): Delivery { return this.form.getRawValue(); }
  private invalidate() { this.revision++; this.totals.set(null); this.quoting.set(false); this.key = crypto.randomUUID(); this.api.saveDeliveryDraft(this.delivery()); }
  private async quote() {
    if (this.form.invalid || !this.delivery().province || !this.api.cart().items.length) return;
    const current = ++this.revision; this.quoting.set(true); this.error.set('');
    try { const total = await this.api.quote(this.delivery()); if (current === this.revision) this.totals.set(total); }
    catch (e) { if (current === this.revision) { this.totals.set(null); this.error.set(message(e)); } }
    finally { if (current === this.revision) this.quoting.set(false); }
  }
  async submit() {
    this.form.markAllAsTouched(); if (this.form.invalid || !this.delivery().province || !this.totals() || this.saving() || this.quoting()) return;
    this.saving.set(true); this.error.set('');
    try { const invoice = await this.api.createInvoice(this.delivery(), this.key); await this.router.navigate(['/invoices', invoice.invoiceId]); }
    catch (e) { this.error.set(message(e)); } finally { this.saving.set(false); }
  }
}
