import { Component, DestroyRef, ElementRef, inject, signal, viewChild } from '@angular/core';
import { Icon } from '../../ui/icon';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { debounceTime } from 'rxjs';
import { VndPipe } from '../../core/format';
import { errorMessage } from '../../core/http-error';
import { DeliveryInfo, InvoiceTotals } from '../../core/models';
import { focusFirstInvalid, showError } from '../../ui/form-helpers';
import { CartStore } from '../data/cart.store';
import { DeliveryDraftStore } from '../data/delivery-draft.store';
import { PlaceOrderClient } from '../data/place-order.client';
import { CheckoutSteps, TotalsCard } from './checkout-ui';
import { ConfirmExitDialog } from './confirm-exit.dialog';

/** SRS UC08 Table 7: đúng 10 chữ số, bắt đầu bằng 0, tối đa một loại dấu phân cách (giống DeliveryInput phía server). */
const PHONE_PATTERN = /^(?=(?:[ .-]*\d){10}$)0\d*(?:([ .-])\d+(?:\1\d+)*)?$/;
const NOT_BLANK = /\S/;

/**
 * S04 – DeliveryInfoForm (UC08 Place Order, trạng thái S04A lỗi nhập liệu):
 * displayDeliveryForm / submitDeliveryInfo / showValidationErrors / displayDeliveryFee / backToCart / requestExitCheckout.
 *
 * Lab 11 - Cohesion Sequential: dữ liệu form → báo phí → lập hóa đơn → điều hướng tới hóa đơn.
 * Lab 11 - Coupling Data: chỉ trao đổi DeliveryInfo và idempotency key với PlaceOrderClient.
 */
@Component({
  selector: 'aims-delivery-form',
  imports: [Icon, ReactiveFormsModule, RouterLink, CheckoutSteps, TotalsCard, ConfirmExitDialog, VndPipe],
  template: `
    <aims-checkout-steps current="delivery" />
    <header class="page-head">
      <h1>Thông tin giao hàng</h1>
      <p class="muted">Nhập thông tin người nhận. Phí giao hàng và tổng tiền được tính ngay khi thông tin hợp lệ.</p>
    </header>

    @if (error()) { <div class="callout callout--danger" role="alert">{{ error() }}</div> }

    @if (cart.loaded() && cart.isEmpty()) {
      <section class="empty card">
        <h2>Giỏ hàng đang trống</h2>
        <p class="muted">Bạn cần có sản phẩm trong giỏ trước khi đặt hàng.</p>
        <a routerLink="/" class="btn btn--primary">Chọn sản phẩm</a>
      </section>
    } @else {
      <div class="split">
        <form #formEl class="card form" [formGroup]="form" (ngSubmit)="submitDeliveryInfo()" novalidate>
          <h2>Người nhận</h2>
          <p class="caption">Trường có dấu <span class="req">*</span> là bắt buộc.</p>
          <div class="form-grid">
            <div class="field">
              <label for="receiverName">Họ và tên <span class="req">*</span></label>
              <input id="receiverName" formControlName="receiverName" autocomplete="shipping name" maxlength="100"
                     placeholder="Nguyễn Văn An" [attr.aria-invalid]="invalid('receiverName')" aria-describedby="receiverName-err">
              @if (invalid('receiverName')) { <p id="receiverName-err" class="field-error">Nhập họ tên người nhận.</p> }
            </div>
            <div class="field">
              <label for="phoneNumber">Số điện thoại <span class="req">*</span></label>
              <input id="phoneNumber" formControlName="phoneNumber" autocomplete="shipping tel" inputmode="tel" spellcheck="false" maxlength="20"
                     placeholder="0987 654 321" [attr.aria-invalid]="invalid('phoneNumber')" aria-describedby="phoneNumber-err">
              @if (invalid('phoneNumber')) { <p id="phoneNumber-err" class="field-error">Gồm 10 chữ số, bắt đầu bằng 0; có thể cách nhóm bằng một loại dấu (khoảng trắng, “.” hoặc “-”).</p> }
            </div>
          </div>
          <div class="field">
            <label for="email">Email nhận hóa đơn <span class="req">*</span></label>
            <input id="email" type="email" formControlName="email" autocomplete="email" spellcheck="false" maxlength="254"
                   placeholder="ban@example.com" [attr.aria-invalid]="invalid('email')" aria-describedby="email-err">
            @if (invalid('email')) { <p id="email-err" class="field-error">Nhập email hợp lệ, ví dụ ban&#64;example.com.</p> }
          </div>

          <h2>Địa chỉ</h2>
          <div class="field">
            <label for="province">Tỉnh / thành phố <span class="req">*</span></label>
            <select id="province" formControlName="province" [attr.aria-invalid]="invalid('province')" aria-describedby="province-err">
              <option value="">— Chọn tỉnh / thành phố —</option>
              @for (location of locations(); track location) { <option [value]="location">{{ location }}</option> }
            </select>
            @if (invalid('province')) { <p id="province-err" class="field-error">Chọn tỉnh / thành phố nhận hàng.</p> }
            <p class="caption">Nội thành Hà Nội, TP. Hồ Chí Minh: 22,500 VND cho 3 kg đầu. Tỉnh khác: 40,000 VND cho 1.5 kg đầu. Mỗi 0.5 kg tiếp theo +3,500 VND.</p>
          </div>
          <div class="field">
            <label for="address">Địa chỉ chi tiết <span class="req">*</span></label>
            <input id="address" formControlName="address" autocomplete="shipping street-address" maxlength="255"
                   placeholder="Số nhà, đường, phường / xã" [attr.aria-invalid]="invalid('address')" aria-describedby="address-err">
            @if (invalid('address')) { <p id="address-err" class="field-error">Nhập địa chỉ nhận hàng.</p> }
          </div>
          <div class="field">
            <label for="shippingInstructions">Ghi chú giao hàng <span class="muted">(không bắt buộc)</span></label>
            <textarea id="shippingInstructions" formControlName="shippingInstructions" rows="3" maxlength="500"
                      placeholder="Ví dụ: gọi trước khi giao, giao giờ hành chính"></textarea>
          </div>

          <div class="form-actions">
            <a routerLink="/cart" class="btn btn--ghost"><aims-icon name="back" [size]="18" /> Về giỏ hàng</a>
            <button type="button" class="btn btn--ghost" (click)="exitDialog().showExitConfirmation()">Thoát đặt hàng</button>
            <button type="submit" class="btn btn--primary btn--lg" [disabled]="saving() || cart.cart().hasStockIssue">
              {{ saving() ? 'Đang lập hóa đơn…' : 'Xem hóa đơn' }}
            </button>
          </div>
          <p class="caption align-end">Bước này lưu hóa đơn chờ thanh toán, chưa thu tiền.</p>
        </form>

        <aside class="card summary" aria-label="Đơn hàng của bạn">
          <h2>Đơn hàng của bạn</h2>
          <ul class="mini-lines">
            @for (item of cart.cart().items; track item.productId) {
              <li><span>{{ item.title }} <small>× {{ item.quantity }}</small></span><strong>{{ item.lineAmount | vnd }}</strong></li>
            }
          </ul>
          @if (cart.cart().hasStockIssue) {
            <p class="callout callout--danger">Giỏ có sản phẩm thiếu hàng. <a routerLink="/cart">Sửa giỏ hàng</a></p>
          }
          @if (quoting()) {
            <p class="callout callout--info" role="status">Đang tính phí giao hàng…</p>
          } @else if (displayedTotals(); as totals) {
            <aims-totals [totals]="totals" />
          } @else {
            <p class="callout callout--info">Nhập đủ thông tin hợp lệ để xem VAT, phí giao hàng và tổng tiền.</p>
          }
        </aside>
      </div>
    }
    <aims-confirm-exit />`,
})
export class DeliveryInfoForm {
  protected readonly cart = inject(CartStore);
  private readonly placeOrder = inject(PlaceOrderClient);
  private readonly drafts = inject(DeliveryDraftStore);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly formEl = viewChild<ElementRef<HTMLFormElement>>('formEl');
  protected readonly exitDialog = viewChild.required(ConfirmExitDialog);

  protected readonly locations = signal<string[]>([]);
  protected readonly displayedTotals = signal<InvoiceTotals | null>(null);
  protected readonly quoting = signal(false);
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  private revision = 0;
  private idempotencyKey = crypto.randomUUID();

  protected readonly form = inject(FormBuilder).nonNullable.group({
    receiverName: ['', [Validators.required, Validators.maxLength(100), Validators.pattern(NOT_BLANK)]],
    phoneNumber: ['', [Validators.required, Validators.pattern(PHONE_PATTERN)]],
    email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
    province: ['', Validators.required],
    address: ['', [Validators.required, Validators.maxLength(255), Validators.pattern(NOT_BLANK)]],
    shippingInstructions: ['', Validators.maxLength(500)],
  });

  constructor() {
    this.form.patchValue(this.drafts.read());
    this.form.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.onEdit());
    this.form.valueChanges.pipe(debounceTime(400), takeUntilDestroyed(this.destroyRef)).subscribe(() => void this.refreshQuote());
    void this.displayDeliveryForm();
  }

  async displayDeliveryForm() {
    try {
      const [, locations] = await Promise.all([this.cart.refresh(), this.placeOrder.deliveryLocations()]);
      this.locations.set(locations);
      await this.refreshQuote();
    } catch (error) {
      this.error.set(errorMessage(error));
    }
  }

  protected invalid(name: keyof typeof this.form.controls) { return showError(this.form.controls[name]); }

  async submitDeliveryInfo() {
    if (this.saving()) return;
    if (this.form.invalid) return this.showValidationErrors();
    this.saving.set(true);
    this.error.set('');
    try {
      const invoice = await this.placeOrder.prepareInvoice(this.deliveryInfo(), this.idempotencyKey);
      await this.router.navigate(['/checkout/invoices', invoice.invoiceId]);
    } catch (error) {
      this.error.set(errorMessage(error));
      await this.cart.refresh().catch(() => undefined);
    } finally {
      this.saving.set(false);
    }
  }

  showValidationErrors() {
    this.form.markAllAsTouched();
    focusFirstInvalid(this.formEl());
  }

  displayDeliveryFee(totals: InvoiceTotals) { this.displayedTotals.set(totals); }
  backToCart() { void this.router.navigate(['/cart']); }

  private deliveryInfo(): DeliveryInfo { return this.form.getRawValue(); }

  /** Mỗi lần sửa: hủy báo phí cũ, đổi idempotency key (nội dung khác = hóa đơn khác) và lưu nháp. */
  private onEdit() {
    this.revision++;
    this.displayedTotals.set(null);
    this.quoting.set(false);
    this.idempotencyKey = crypto.randomUUID();
    this.drafts.save(this.deliveryInfo());
  }

  private async refreshQuote() {
    if (this.form.invalid || this.cart.isEmpty()) return;
    const revision = ++this.revision;
    this.quoting.set(true);
    try {
      const totals = await this.placeOrder.calculateDeliveryFee(this.deliveryInfo());
      if (revision === this.revision) { this.displayDeliveryFee(totals); this.error.set(''); }
    } catch (error) {
      if (revision === this.revision) this.error.set(errorMessage(error));
    } finally {
      if (revision === this.revision) this.quoting.set(false);
    }
  }
}
