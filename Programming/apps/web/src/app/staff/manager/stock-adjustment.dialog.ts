import { Component, computed, inject, output, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MediaProduct } from '../../core/models';
import { NoticeService } from '../../core/notice.service';
import { Modal } from '../../ui/modal';
import { showError } from '../../ui/form-helpers';
import { ProductManagementClient } from '../data/product-management.client';
import { StaffErrors } from '../staff-access';

const REASONS = ['Nhập thêm hàng', 'Kiểm kê chênh lệch', 'Hàng hư hỏng', 'Hàng thất lạc', 'Khách trả hàng'];

/**
 * StockAdjustmentDialog (UC12 Adjust Stock): submitAdjustment. Mọi điều chỉnh thủ công phải có lý do (FUN-08)
 * và không được giảm dưới số lượng đang giữ chỗ cho khách đang thanh toán (máy chủ kiểm tra).
 *
 * Lab 11 - Cohesion Functional; Coupling Data (productId, change, reason).
 */
@Component({
  selector: 'aims-stock-adjustment',
  imports: [Modal, ReactiveFormsModule],
  template: `
    <aims-modal heading="Điều chỉnh tồn kho" [eyebrow]="product() ? 'SẢN PHẨM #' + product()!.productId : ''" size="sm" [dirty]="form.dirty">
      @if (product(); as p) {
        <p><strong>{{ p.title }}</strong></p>
        <form id="stock-form" class="form" [formGroup]="form" (ngSubmit)="submitAdjustment()" novalidate>
          <div class="segmented" role="radiogroup" aria-label="Loại điều chỉnh">
            <label><input type="radio" formControlName="direction" value="in"> Nhập thêm (+)</label>
            <label><input type="radio" formControlName="direction" value="out"> Xuất bớt (−)</label>
          </div>
          <div class="field">
            <label for="sa-qty">Số lượng <span class="req">*</span></label>
            <input id="sa-qty" type="number" min="1" step="1" formControlName="quantity">
            @if (invalid('quantity')) { <p class="field-error">Nhập số nguyên lớn hơn 0.</p> }
          </div>
          <div class="stock-preview">
            <span>Hiện tại <strong>{{ p.stockQuantity }}</strong></span><span aria-hidden="true">→</span>
            <span>Sau điều chỉnh <strong [class.field-error]="after() < 0">{{ after() }}</strong></span>
          </div>
          @if (after() < 0) { <p class="field-error">Tồn kho không thể âm.</p> }
          <div class="field">
            <label for="sa-reason">Lý do <span class="req">*</span></label>
            <input id="sa-reason" formControlName="reason" maxlength="255" list="stock-reasons" placeholder="Chọn hoặc nhập lý do">
            <datalist id="stock-reasons">@for (r of reasons; track r) { <option [value]="r"></option> }</datalist>
            @if (invalid('reason')) { <p class="field-error">Bắt buộc ghi lý do điều chỉnh.</p> }
          </div>
        </form>
      }
      <div modal-actions>
        <button type="button" class="btn btn--ghost" (click)="modal().requestClose()">Hủy</button>
        <button type="submit" form="stock-form" class="btn btn--primary" [disabled]="busy() || after() < 0">Ghi điều chỉnh</button>
      </div>
    </aims-modal>`,
})
export class StockAdjustmentDialog {
  readonly adjusted = output<void>();
  protected readonly modal = viewChild.required(Modal);
  private readonly products = inject(ProductManagementClient);
  private readonly errors = inject(StaffErrors);
  private readonly notices = inject(NoticeService);
  protected readonly reasons = REASONS;
  protected readonly product = signal<MediaProduct | null>(null);
  protected readonly busy = signal(false);
  protected readonly form = inject(FormBuilder).nonNullable.group({
    direction: ['in' as 'in' | 'out'],
    quantity: [1, [Validators.required, Validators.min(1), Validators.pattern(/^\d+$/)]],
    reason: ['', [Validators.required, Validators.maxLength(255), Validators.pattern(/\S/)]],
  });
  private readonly value = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });
  private readonly change = computed(() => (this.value().direction === 'out' ? -1 : 1) * (Number(this.value().quantity) || 0));
  protected readonly after = computed(() => (this.product()?.stockQuantity ?? 0) + this.change());

  open(product: MediaProduct) {
    this.product.set(product);
    this.form.reset();
    this.modal().open();
  }

  protected invalid(name: 'quantity' | 'reason') { return showError(this.form.controls[name]); }

  async submitAdjustment() {
    this.form.markAllAsTouched();
    const product = this.product();
    if (!product || this.form.invalid || this.after() < 0 || this.busy()) return;
    this.busy.set(true);
    try {
      const result = await this.products.adjustStock(product.productId, this.change(), this.form.getRawValue().reason.trim());
      this.notices.success(`Tồn kho “${product.title}” giờ là ${result.stockQuantity}.`);
      this.modal().close();
      this.adjusted.emit();
    } catch (error) {
      this.errors.handle(error);
    } finally {
      this.busy.set(false);
    }
  }
}
