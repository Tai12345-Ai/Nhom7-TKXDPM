import { Component, ElementRef, computed, inject, output, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  AbstractControl, FormBuilder, FormControl, FormRecord, ReactiveFormsModule, ValidationErrors, Validators,
} from '@angular/forms';
import { CATEGORIES, CATEGORY_LABELS, VndPipe } from '../../core/format';
import { MediaCategory, MediaProduct, ProductInput } from '../../core/models';
import { NoticeService } from '../../core/notice.service';
import { SUBTYPE_FIELDS } from '../../core/product-fields';
import { Modal } from '../../ui/modal';
import { focusFirstInvalid, showError, splitNames } from '../../ui/form-helpers';
import { ProductManagementClient } from '../data/product-management.client';
import { StaffErrors } from '../staff-access';

/** Quy tắc OTH-06/07: giá hiện tại (chưa VAT) trong khoảng 60%–120% giá trị gốc. */
function priceWithinRange(group: AbstractControl): ValidationErrors | null {
  const original = Number(group.get('originalValue')?.value), price = Number(group.get('currentPrice')?.value);
  if (!original || Number.isNaN(price)) return null;
  return price * 100 < original * 60 || price * 100 > original * 120 ? { priceRange: true } : null;
}
const INTEGER = Validators.pattern(/^\d+$/);
const positive = [Validators.required, Validators.min(0.001)];

/**
 * ProductFormDialog (UC11 CRUD Products – thêm hoặc sửa MỘT sản phẩm mỗi lần): submitProduct.
 * Trường riêng theo loại sinh từ SUBTYPE_FIELDS; tồn kho chỉ nhập khi tạo mới – thay đổi sau đó phải
 * dùng StockAdjustmentDialog kèm lý do (UC12).
 *
 * Lab 11 - Cohesion Functional: nhập và gửi một ProductInput hợp lệ.
 * Lab 11 - Coupling Data: open(product?) nhận dữ liệu cần sửa; phát `saved(productId)` cho màn hình cha.
 */
/**
 * Lab 12 - SOLID · OCP-02 · PIC: Vũ Tuấn Minh (UC11)
 * [OCP-02] VI PHẠM. Template, rebuildDetails() và toProductInput() rẽ nhánh theo category (BOOK|CD → credits,
 *   CD → tracks, NEWSPAPER → sections). SUBTYPE_FIELDS đã là bảng dữ liệu, nhưng thêm loại media vẫn phải
 *   sửa dialog. → Cải tiến: MediaFormDescriptor theo loại {fields, credits?, tracks?, sections?, toInput()}.
 * [SRP][LSP][ISP][DIP] Không vi phạm đáng kể; dữ liệu đi qua ProductManagementClient được inject.
 */
@Component({
  selector: 'aims-product-form',
  imports: [Modal, ReactiveFormsModule, VndPipe],
  template: `
    <aims-modal [heading]="editingId() ? 'Sửa sản phẩm #' + editingId() : 'Thêm sản phẩm mới'" eyebrow="SẢN PHẨM" size="lg" [dirty]="form.dirty">
      <form #formEl id="product-form" class="form" [formGroup]="form" (ngSubmit)="submitProduct()" novalidate>
        <fieldset class="form-section">
          <legend>Thông tin chung</legend>
          <div class="form-grid">
            <div class="field field--wide">
              <label for="pf-title">Tên sản phẩm <span class="req">*</span></label>
              <input id="pf-title" formControlName="title" maxlength="255">
              @if (err('title')) { <p class="field-error">Nhập tên sản phẩm.</p> }
            </div>
            <div class="field">
              <label for="pf-category">Loại media <span class="req">*</span></label>
              <select id="pf-category" formControlName="category">
                @for (c of categories; track c) { <option [value]="c">{{ labels[c] }}</option> }
              </select>
              @if (editingId()) { <p class="caption">Đổi loại sẽ thay toàn bộ thuộc tính riêng.</p> }
            </div>
            <div class="field">
              <label for="pf-barcode">Mã vạch <span class="req">*</span></label>
              <input id="pf-barcode" formControlName="barcode" maxlength="50">
              @if (err('barcode')) { <p class="field-error">Nhập mã vạch.</p> }
            </div>
            <div class="field field--wide">
              <label for="pf-desc">Mô tả <span class="req">*</span></label>
              <textarea id="pf-desc" formControlName="description" rows="3"></textarea>
              @if (err('description')) { <p class="field-error">Nhập mô tả sản phẩm.</p> }
            </div>
          </div>
        </fieldset>

        <fieldset class="form-section">
          <legend>Giá và tồn kho (VND, chưa VAT)</legend>
          <div class="form-grid form-grid--3">
            <div class="field">
              <label for="pf-original">Giá trị gốc <span class="req">*</span></label>
              <input id="pf-original" type="number" min="1" step="1" formControlName="originalValue">
              @if (err('originalValue')) { <p class="field-error">Giá trị gốc là số nguyên dương (VND không có số lẻ).</p> }
            </div>
            <div class="field">
              <label for="pf-price">Giá bán hiện tại <span class="req">*</span></label>
              <input id="pf-price" type="number" min="0" step="1" formControlName="currentPrice"
                     [attr.aria-invalid]="form.hasError('priceRange')">
              @if (priceRange(); as r) { <p class="caption">Cho phép: {{ r.min | vnd }} – {{ r.max | vnd }}</p> }
              @if (err('currentPrice')) { <p class="field-error">Giá bán là số nguyên không âm (VND không có số lẻ).</p> }
              @if (form.hasError('priceRange') && form.controls.currentPrice.dirty) { <p class="field-error">Giá phải từ 60% đến 120% giá trị gốc.</p> }
            </div>
            <div class="field">
              <label for="pf-stock">Tồn kho {{ editingId() ? '' : 'ban đầu' }} <span class="req">*</span></label>
              <input id="pf-stock" type="number" min="0" step="1" formControlName="stockQuantity" [readonly]="!!editingId()">
              @if (err('stockQuantity')) { <p class="field-error">Tồn kho là số nguyên không âm.</p> }
              @if (editingId()) { <p class="caption">Dùng “Điều chỉnh tồn kho” để thay đổi (cần ghi lý do).</p> }
            </div>
          </div>
        </fieldset>

        <fieldset class="form-section">
          <legend>Kích thước và khối lượng (dùng tính phí giao hàng)</legend>
          <div class="form-grid form-grid--4">
            <div class="field"><label for="pf-h">Cao (cm) <span class="req">*</span></label><input id="pf-h" type="number" step="any" min="0.001" formControlName="height"></div>
            <div class="field"><label for="pf-w">Rộng (cm) <span class="req">*</span></label><input id="pf-w" type="number" step="any" min="0.001" formControlName="width"></div>
            <div class="field"><label for="pf-l">Dài (cm) <span class="req">*</span></label><input id="pf-l" type="number" step="any" min="0.001" formControlName="length"></div>
            <div class="field"><label for="pf-kg">Khối lượng (kg) <span class="req">*</span></label><input id="pf-kg" type="number" step="any" min="0.001" formControlName="weight"></div>
          </div>
          @if (err('height') || err('width') || err('length') || err('weight')) { <p class="field-error">Kích thước và khối lượng phải lớn hơn 0.</p> }
        </fieldset>

        <fieldset class="form-section">
          <legend>Thông tin riêng – {{ labels[category()] }}</legend>
          <div class="form-grid" formGroupName="details">
            @for (field of fields(); track field.key) {
              <div class="field">
                <label [for]="'pf-d-' + field.key">{{ field.label }} @if (field.required) { <span class="req">*</span> } @else { <span class="muted">(tùy chọn)</span> }</label>
                @if (field.type === 'select') {
                  <select [id]="'pf-d-' + field.key" [formControlName]="field.key">
                    <option value="">— Chọn —</option>
                    @for (o of field.options; track o.value) { <option [value]="o.value">{{ o.label }}</option> }
                  </select>
                } @else {
                  <input [id]="'pf-d-' + field.key" [type]="field.type" [formControlName]="field.key" [attr.maxlength]="field.maxLength ?? null"
                         [attr.min]="field.type === 'number' ? 1 : null" [attr.step]="field.type === 'number' ? 1 : null">
                }
                @if (detailErr(field.key)) { <p class="field-error">Trường này bắt buộc.</p> }
              </div>
            }
          </div>
          @if (category() === 'BOOK' || category() === 'CD') {
            <div class="field">
              <label for="pf-credits">{{ category() === 'BOOK' ? 'Tác giả' : 'Nghệ sĩ' }} <span class="req">*</span></label>
              <textarea id="pf-credits" formControlName="credits" rows="2" placeholder="Mỗi người một dòng (hoặc cách nhau bằng dấu ;)"></textarea>
              @if (err('credits')) { <p class="field-error">Cần ít nhất một {{ category() === 'BOOK' ? 'tác giả' : 'nghệ sĩ' }}.</p> }
            </div>
          }
          @if (category() === 'CD') {
            <div class="field">
              <span class="label">Danh sách bài hát <span class="req">*</span></span>
              <div formArrayName="tracks" class="track-editor">
                @for (t of tracks.controls; track t; let i = $index) {
                  <div class="track-editor__row" [formGroupName]="i">
                    <span class="track-editor__no">{{ i + 1 }}</span>
                    <input formControlName="title" placeholder="Tên bài hát" [attr.aria-label]="'Tên bài ' + (i + 1)" maxlength="150">
                    <input type="number" min="1" step="1" formControlName="length" placeholder="Giây" [attr.aria-label]="'Thời lượng bài ' + (i + 1) + ' (giây)'">
                    <button type="button" class="icon-btn" (click)="removeTrack(i)" [disabled]="tracks.length === 1" [attr.aria-label]="'Xóa bài ' + (i + 1)">✕</button>
                  </div>
                }
              </div>
              <button type="button" class="btn btn--ghost btn--sm" (click)="addTrack()">+ Thêm bài hát</button>
              @if (tracks.invalid && tracks.touched) { <p class="field-error">Mỗi bài cần tên và thời lượng (giây) lớn hơn 0.</p> }
            </div>
          }
          @if (category() === 'NEWSPAPER') {
            <div class="field">
              <label for="pf-sections">Chuyên mục <span class="muted">(tùy chọn)</span></label>
              <textarea id="pf-sections" formControlName="sections" rows="2" placeholder="Mỗi chuyên mục một dòng"></textarea>
            </div>
          }
        </fieldset>
      </form>
      <div modal-actions>
        <button type="button" class="btn btn--ghost" (click)="modal().requestClose()">Hủy</button>
        <button type="submit" form="product-form" class="btn btn--primary" [disabled]="busy()">
          {{ busy() ? 'Đang lưu…' : editingId() ? 'Lưu thay đổi' : 'Thêm sản phẩm' }}
        </button>
      </div>
    </aims-modal>`,
})
export class ProductFormDialog {
  readonly saved = output<number>();
  protected readonly modal = viewChild.required(Modal);
  private readonly formEl = viewChild<ElementRef<HTMLFormElement>>('formEl');
  private readonly products = inject(ProductManagementClient);
  private readonly errors = inject(StaffErrors);
  private readonly notices = inject(NoticeService);
  private readonly fb = inject(FormBuilder).nonNullable;

  protected readonly categories = CATEGORIES;
  protected readonly labels = CATEGORY_LABELS;
  protected readonly editingId = signal<number | null>(null);
  /** Phiên bản lúc mở form; máy chủ từ chối lưu nếu người khác đã sửa trong lúc đó. */
  private editingVersion: number | undefined;
  protected readonly busy = signal(false);

  /** Nhóm trường riêng theo loại – được dựng lại khi đổi loại media. */
  private readonly details = new FormRecord<FormControl<string | number | null>>({});
  protected readonly form = this.fb.group({
    title: ['', [Validators.required, Validators.maxLength(255), Validators.pattern(/\S/)]],
    category: this.fb.control<MediaCategory>('BOOK'),
    barcode: ['', [Validators.required, Validators.maxLength(50), Validators.pattern(/\S/)]],
    description: ['', [Validators.required, Validators.pattern(/\S/)]],
    originalValue: this.fb.control<number | null>(null, [Validators.required, Validators.min(1), INTEGER]),
    currentPrice: this.fb.control<number | null>(null, [Validators.required, Validators.min(0), INTEGER]),
    stockQuantity: this.fb.control<number | null>(0, [Validators.required, Validators.min(0), INTEGER]),
    height: this.fb.control<number | null>(null, positive),
    width: this.fb.control<number | null>(null, positive),
    length: this.fb.control<number | null>(null, positive),
    weight: this.fb.control<number | null>(null, positive),
    details: this.details,
    credits: [''],
    sections: [''],
    tracks: this.fb.array([this.trackGroup()]),
  }, { validators: priceWithinRange });

  private readonly value = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });
  protected readonly category = computed(() => (this.value().category ?? 'BOOK') as MediaCategory);
  protected readonly fields = computed(() => SUBTYPE_FIELDS[this.category()]);
  protected readonly priceRange = computed(() => {
    const original = Number(this.value().originalValue);
    return original > 0 ? { min: Math.ceil(original * 0.6), max: Math.floor(original * 1.2) } : null;
  });

  get tracks() { return this.form.controls.tracks; }

  constructor() {
    this.rebuildDetails('BOOK');
    this.form.controls.category.valueChanges.subscribe(category => this.rebuildDetails(category));
  }

  /** Mở để thêm mới (không có tham số) hoặc để sửa sản phẩm đã tải đầy đủ chi tiết. */
  open(product?: MediaProduct) {
    this.editingId.set(product?.productId ?? null);
    this.editingVersion = product?.version;
    this.form.reset();
    this.tracks.clear();
    const tracks = product?.tracks?.length ? product.tracks : [{ title: '', length: 0 }];
    for (const t of tracks) this.tracks.push(this.trackGroup(t.title, t.length || null));
    if (product) {
      this.form.patchValue({
        title: product.title, category: product.category, barcode: product.barcode, description: product.description,
        originalValue: product.originalValue, currentPrice: product.currentPrice, stockQuantity: product.stockQuantity,
        height: Number(product.height), width: Number(product.width), length: Number(product.length), weight: Number(product.weight),
        credits: (product.category === 'BOOK' ? product.authors : product.artists)?.join('\n') ?? '',
        sections: product.sections?.join('\n') ?? '',
      });
      this.rebuildDetails(product.category, product.details ?? {});
    } else {
      this.rebuildDetails('BOOK');
    }
    this.modal().open();
  }

  async submitProduct() {
    this.form.markAllAsTouched();
    if (this.form.invalid) { focusFirstInvalid(this.formEl()); return; }
    if (this.busy()) return;
    this.busy.set(true);
    try {
      const input = { ...this.toProductInput(), version: this.editingVersion };
      const id = this.editingId();
      const result = id ? await this.products.updateProduct(id, input) : await this.products.addProduct(input);
      this.notices.success(id ? `Đã lưu sản phẩm #${id}.` : `Đã thêm sản phẩm #${result.productId}.`);
      this.modal().close();
      this.saved.emit(result.productId);
    } catch (error) {
      this.errors.handle(error);
    } finally {
      this.busy.set(false);
    }
  }

  protected err(name: keyof typeof this.form.controls) { return showError(this.form.controls[name]); }
  protected detailErr(key: string) { return showError(this.details.get(key)); }
  protected addTrack() { this.tracks.push(this.trackGroup()); }
  protected removeTrack(index: number) { this.tracks.removeAt(index); }

  private trackGroup(title = '', length: number | null = null) {
    return this.fb.group({
      title: [title, [Validators.required, Validators.maxLength(150), Validators.pattern(/\S/)]],
      length: this.fb.control<number | null>(length, [Validators.required, Validators.min(1)]),
    });
  }

  /**
   * Dựng lại nhóm trường riêng theo loại; giữ giá trị trùng khóa (ví dụ genre, language).
   * Control cùng khóa được tái sử dụng (không tạo mới) vì `@for … track field.key` giữ nguyên ô nhập
   * trên DOM – tạo control mới sẽ làm ô nhập gắn vào control đã bị gỡ.
   */
  private rebuildDetails(category: MediaCategory, values: Record<string, unknown> = {}) {
    const details = this.details;
    const fields = SUBTYPE_FIELDS[category];
    for (const key of Object.keys(details.controls)) {
      if (!fields.some(f => f.key === key)) details.removeControl(key, { emitEvent: false });
    }
    for (const field of fields) {
      const validators = field.required ? [Validators.required, Validators.pattern(/\S/)] : [];
      const existing = details.controls[field.key];
      const raw = values[field.key] ?? existing?.value ?? '';
      const value = field.type === 'date' && raw ? String(raw).slice(0, 10)
        : field.options?.find(o => o.value.toLowerCase() === String(raw).toLowerCase())?.value ?? raw as string | number;
      if (existing) {
        existing.setValidators(validators);
        existing.setValue(value, { emitEvent: false });
      } else {
        details.addControl(field.key, new FormControl<string | number | null>(value, validators), { emitEvent: false });
      }
    }
    const credits = this.form.controls.credits, tracks = this.tracks;
    credits.setValidators(category === 'BOOK' || category === 'CD' ? [Validators.required, Validators.pattern(/\S/)] : []);
    credits.updateValueAndValidity({ emitEvent: false });
    if (category === 'CD') tracks.enable({ emitEvent: false }); else tracks.disable({ emitEvent: false });
    details.updateValueAndValidity();
  }

  private toProductInput(): ProductInput {
    const v = this.form.getRawValue();
    const details: Record<string, string | number> = {};
    for (const field of SUBTYPE_FIELDS[v.category]) {
      const raw = v.details[field.key];
      if (raw === null || raw === undefined || String(raw).trim() === '') continue;
      details[field.key] = field.type === 'number' ? Number(raw) : String(raw).trim();
    }
    const input: ProductInput = {
      title: v.title.trim(), category: v.category, description: v.description.trim(), barcode: v.barcode.trim(),
      originalValue: Number(v.originalValue), currentPrice: Number(v.currentPrice), stockQuantity: Number(v.stockQuantity),
      height: Number(v.height), width: Number(v.width), length: Number(v.length), weight: Number(v.weight), details,
    };
    if (v.category === 'BOOK') input.authors = splitNames(v.credits);
    if (v.category === 'CD') {
      input.artists = splitNames(v.credits);
      input.tracks = v.tracks.map(t => ({ title: t.title.trim(), length: Number(t.length) }));
    }
    if (v.category === 'NEWSPAPER') input.sections = splitNames(v.sections);
    return input;
  }
}
