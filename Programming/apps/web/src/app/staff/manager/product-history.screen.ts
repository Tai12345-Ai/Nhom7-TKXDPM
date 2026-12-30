import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { DateTimePipe, formatVnd } from '../../core/format';
import { MediaCategory, ProductHistory, StockAdjustment } from '../../core/models';
import { SUBTYPE_FIELDS } from '../../core/product-fields';
import { StatusBadge } from '../../ui/status-badge';
import { ProductManagementClient } from '../data/product-management.client';
import { StaffErrors } from '../staff-access';

interface Change { field: string; before: string; after: string }
interface HistoryEntry extends ProductHistory { summary: string; changes: Change[] }

const FIELD_LABELS: Record<string, string> = {
  title: 'Tên', category: 'Loại', description: 'Mô tả', barcode: 'Mã vạch', originalValue: 'Giá trị gốc', currentPrice: 'Giá bán',
  stockQuantity: 'Tồn kho', height: 'Cao', width: 'Rộng', length: 'Dài', weight: 'Khối lượng', status: 'Trạng thái',
};
const LIST_LABELS: Record<string, string> = { authors: 'Tác giả', artists: 'Nghệ sĩ', tracks: 'Bài hát', sections: 'Chuyên mục' };
const NUMBER_FIELDS = new Set(['originalValue', 'currentPrice', 'stockQuantity', 'height', 'width', 'length', 'weight']);

/**
 * ProductHistoryScreen (UC13 Query Product History): displayHistory. Tra theo mã – kể cả sản phẩm đã xóa vĩnh viễn,
 * vì lịch sử lưu productIdSnapshot (DAT-01).
 *
 * Lab 11 - Cohesion Functional: hiển thị lịch sử một sản phẩm. Coupling Data: productId từ URL (?id=).
 */
@Component({
  selector: 'aims-product-history',
  imports: [FormsModule, StatusBadge, DateTimePipe],
  template: `
    <header class="page-head">
      <h1>Lịch sử sản phẩm</h1>
      <p class="muted">Xem ai đã thêm, sửa, ngừng bán hoặc xóa sản phẩm và vào lúc nào. Tra được cả sản phẩm đã bị xóa.</p>
    </header>
    <form class="card search-row" (ngSubmit)="lookup()">
      <label for="history-id">Mã sản phẩm</label>
      <input id="history-id" name="id" type="number" inputmode="numeric" autocomplete="off" min="1" [(ngModel)]="productId" placeholder="Ví dụ: 12" required>
      <button type="submit" class="btn btn--primary" [disabled]="!productId || loading()">Tra cứu</button>
    </form>

    @if (loading()) {
      <div class="card skeleton-block" role="status">Đang tải lịch sử…</div>
    } @else if (searched() !== null) {
      @if (!entries().length) {
        <div class="empty card"><h2>Chưa có lịch sử cho sản phẩm #{{ searched() }}</h2><p class="muted">Kiểm tra lại mã sản phẩm.</p></div>
      } @else {
        <section class="card">
          <h2>Sản phẩm #{{ searched() }} · {{ entries().length }} thao tác</h2>
          <ol class="timeline">
            @for (e of entries(); track e.historyId) {
              <li class="timeline__item">
                <div class="timeline__head">
                  <aims-status [status]="e.operationType" scope="HISTORY" />
                  <strong>{{ e.summary }}</strong>
                  <span class="caption">{{ e.changedAt | dateTime }} · nhân viên #{{ e.userId }}</span>
                </div>
                @if (e.changes.length) {
                  <table class="table table--compact">
                    <thead><tr><th>Trường</th><th>Trước</th><th>Sau</th></tr></thead>
                    <tbody>@for (c of e.changes; track c.field) { <tr><td>{{ c.field }}</td><td class="muted">{{ c.before }}</td><td>{{ c.after }}</td></tr> }</tbody>
                  </table>
                }
              </li>
            }
          </ol>
        </section>
      }
      @if (adjustments().length) {
        <section class="card">
          <h2>Điều chỉnh tồn kho · {{ adjustments().length }} lần gần nhất</h2>
          <div class="table-wrap"><table class="table table--compact">
            <thead><tr><th>Thời gian</th><th class="num">Thay đổi</th><th>Lý do</th><th>Người thực hiện</th></tr></thead>
            <tbody>@for (a of adjustments(); track a.adjustmentId) {
              <tr><td>{{ a.adjustedAt | dateTime }}</td><td class="num">{{ a.quantityChange > 0 ? '+' : '' }}{{ a.quantityChange }}</td><td>{{ a.reason }}</td><td>{{ a.changedBy ?? '—' }}</td></tr>
            }</tbody>
          </table></div>
        </section>
      }
    }`,
})
export class ProductHistoryScreen {
  private readonly client = inject(ProductManagementClient);
  private readonly errors = inject(StaffErrors);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected productId: number | null = null;
  protected readonly searched = signal<number | null>(null);
  protected readonly entries = signal<HistoryEntry[]>([]);
  protected readonly adjustments = signal<StockAdjustment[]>([]);
  protected readonly loading = signal(false);

  constructor() {
    this.route.queryParamMap.subscribe(params => {
      const id = Number(params.get('id'));
      if (id > 0) { this.productId = id; void this.displayHistory(id); }
    });
  }

  lookup() {
    if (this.productId && this.productId > 0) void this.router.navigate([], { queryParams: { id: this.productId } });
  }

  async displayHistory(productId: number) {
    this.loading.set(true);
    try {
      // Sản phẩm đã xóa hẳn không còn sổ điều chỉnh tồn kho; lịch sử thao tác vẫn xem được.
      const [rows, adjustments] = await Promise.all([this.client.getProductHistory(productId), this.client.listStockAdjustments(productId).catch(() => [])]);
      this.adjustments.set(adjustments);
      this.entries.set(rows.map(row => describe(row)));
      this.searched.set(productId);
    } catch (error) {
      this.errors.handle(error);
    } finally {
      this.loading.set(false);
    }
  }
}

const MONEY_FIELDS = new Set(['originalValue', 'currentPrice']);
/** Định dạng giá trị theo chuẩn hiển thị (tiền: #,##0 VND). */
function show(key: string, value: unknown) {
  if (value === null || value === undefined || value === '') return '—';
  return MONEY_FIELDS.has(key) && Number.isFinite(Number(value)) ? formatVnd(Number(value)) : String(value);
}

/** Khác biệt ở thuộc tính riêng theo loại và các danh sách. Bản ghi cũ chưa lưu giá trị trước thì bỏ qua. */
function subtypeChanges(before: any, after: any): Change[] {
  if (!before.details) return [];
  const fields = new Map([before.category, after.category].flatMap(c => SUBTYPE_FIELDS[c as MediaCategory] ?? []).map(f => [f.key, f.label]));
  const rows = [...fields].map(([key, label]) => ({ field: label, before: show(key, before.details[key]), after: show(key, after.details?.[key]) }));
  for (const [key, label] of Object.entries(LIST_LABELS)) rows.push({ field: label, before: list(before[key]), after: list(after[key]) });
  return rows.filter(row => row.before !== row.after);
}
function list(values: (string | { title: string; length: number })[] | undefined) {
  return values?.map(v => typeof v === 'string' ? v : `${v.title} (${v.length} giây)`).join('; ') || '—';
}

/** Tóm tắt một bản ghi lịch sử; với EDIT, liệt kê các trường đã đổi (before/after). */
function describe(row: ProductHistory): HistoryEntry {
  let details: any = null;
  try { details = row.changeDetails ? JSON.parse(row.changeDetails) : null; } catch { /* dữ liệu cũ dạng văn bản */ }
  let changes: Change[] = [];
  if (row.operationType === 'EDIT' && details?.before && details?.after) {
    for (const key of Object.keys(FIELD_LABELS)) {
      if (!(key in details.after)) continue;
      const before = details.before[key], after = details.after[key];
      const same = NUMBER_FIELDS.has(key) ? Number(before) === Number(after) : String(before ?? '') === String(after ?? '');
      if (!same) changes.push({ field: FIELD_LABELS[key], before: show(key, before), after: show(key, after) });
    }
    changes = changes.concat(subtypeChanges(details.before, details.after));
  }
  const title = details?.after?.title ?? details?.title ?? '';
  const summary = { ADD: 'Thêm sản phẩm', EDIT: changes.length ? `Sửa ${changes.length} trường` : details?.before?.details ? 'Lưu lại, không đổi gì' : 'Sửa thông tin riêng', REACTIVATE: 'Bán lại', DELETE: 'Xóa vĩnh viễn', DEACTIVATE: 'Ngừng bán' }[row.operationType] ?? row.operationType;
  return { ...row, summary: title ? `${summary} – ${title}` : summary, changes };
}
