import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { CategoryPipe, VndPipe } from '../../core/format';
import { MediaProduct } from '../../core/models';
import { NoticeService } from '../../core/notice.service';
import { Modal } from '../../ui/modal';
import { StatusBadge } from '../../ui/status-badge';
import { ProductManagementClient } from '../data/product-management.client';
import { StaffErrors } from '../staff-access';
import { ProductFormDialog } from './product-form.dialog';
import { StockAdjustmentDialog } from './stock-adjustment.dialog';

const MAX_DELETE_PER_REQUEST = 10;
const PAGE_SIZE = 20;

/**
 * ProductListScreen (UC11 CRUD Products, mở UC12/UC13): requestDelete(productIds).
 * Xóa tối đa 10 sản phẩm mỗi lần, 20 sản phẩm/ngày; sản phẩm hết hàng bị xóa hẳn, còn hàng thì ngừng bán (FUN-05/06).
 *
 * Lab 11 - Cohesion Communicational: các thao tác trên cùng danh sách sản phẩm.
 * Lab 11 - Coupling Data: truyền MediaProduct/ID cho ProductFormDialog, StockAdjustmentDialog; nhận sự kiện saved/adjusted.
 */
@Component({
  selector: 'aims-product-list',
  imports: [ProductFormDialog, StockAdjustmentDialog, Modal, StatusBadge, VndPipe, CategoryPipe],
  template: `
    <header class="page-head page-head--row">
      <div>
        <h1>Sản phẩm &amp; tồn kho</h1>
        <p class="muted">Thêm/sửa từng sản phẩm, điều chỉnh tồn kho có lý do, xóa tối đa {{ maxDelete }} sản phẩm mỗi lần (20/ngày).</p>
      </div>
      <button type="button" class="btn btn--primary" (click)="form().open()">+ Thêm sản phẩm</button>
    </header>

    <div class="card">
      <div class="table-toolbar">
        <input type="search" class="table-toolbar__search" placeholder="Lọc nhanh trong trang theo tên hoặc mã…" aria-label="Lọc sản phẩm"
               [value]="filter()" (input)="filter.set($any($event.target).value)">
        <div class="table-toolbar__bulk" aria-live="polite">
          @if (selected().size) {
            <span>Đã chọn <strong>{{ selected().size }}</strong>/{{ maxDelete }}</span>
            <button type="button" class="link-btn" (click)="selected.set(emptySet())">Bỏ chọn</button>
            <button type="button" class="btn btn--danger btn--sm" (click)="confirmDialog().open()">Xóa / ngừng bán</button>
          }
        </div>
      </div>

      <div class="table-wrap">
        <table class="table">
          <thead><tr>
            <th class="col-check"><span class="sr-only">Chọn</span></th>
            <th>Mã</th><th>Sản phẩm</th><th class="num">Giá (chưa VAT)</th><th class="num">Tồn kho</th><th>Trạng thái</th><th class="col-actions">Thao tác</th>
          </tr></thead>
          <tbody>
            @if (loading()) { <tr><td colspan="7" class="table__empty">Đang tải…</td></tr> }
            @for (p of visible(); track p.productId) {
              <tr [class.is-selected]="selected().has(p.productId)">
                <td class="col-check"><input type="checkbox" [checked]="selected().has(p.productId)"
                    [disabled]="!selected().has(p.productId) && selected().size >= maxDelete"
                    (change)="toggle(p.productId)" [attr.aria-label]="'Chọn ' + p.title"></td>
                <td class="mono">#{{ p.productId }}</td>
                <td><strong>{{ p.title }}</strong><br><span class="caption">{{ p.category | category }} · {{ p.barcode }}</span></td>
                <td class="num">{{ p.currentPrice | vnd }}</td>
                <td class="num" [class.text-warning]="p.stockQuantity === 0">{{ p.stockQuantity }}</td>
                <td><aims-status [status]="p.status" /></td>
                <td class="col-actions">
                  <button type="button" class="btn btn--ghost btn--sm" (click)="edit(p.productId)">Sửa</button>
                  <button type="button" class="btn btn--ghost btn--sm" (click)="stock().open(p)" [disabled]="p.status === 'DEACTIVATED'">Tồn kho</button>
                  <button type="button" class="btn btn--ghost btn--sm" (click)="history(p.productId)">Lịch sử</button>
                </td>
              </tr>
            } @empty {
              @if (!loading()) { <tr><td colspan="7" class="table__empty">Không có sản phẩm nào.</td></tr> }
            }
          </tbody>
        </table>
      </div>
      <nav class="pager" aria-label="Phân trang sản phẩm">
        <button type="button" class="btn btn--ghost btn--sm" [disabled]="page() === 1 || loading()" (click)="goTo(page() - 1)">‹ Trước</button>
        <span>Trang {{ page() }}</span>
        <button type="button" class="btn btn--ghost btn--sm" [disabled]="items().length < pageSize || loading()" (click)="goTo(page() + 1)">Sau ›</button>
      </nav>
    </div>

    <aims-product-form (saved)="load()" />
    <aims-stock-adjustment (adjusted)="load()" />
    <aims-modal heading="Xóa / ngừng bán sản phẩm?" eyebrow="XÁC NHẬN" size="sm">
      <p>Bạn sắp xử lý <strong>{{ selected().size }}</strong> sản phẩm:</p>
      <ul class="bullets">
        <li><strong>{{ selectedStats().zero }}</strong> sản phẩm hết hàng sẽ bị <strong>xóa vĩnh viễn</strong>.</li>
        <li><strong>{{ selectedStats().inStock }}</strong> sản phẩm còn hàng sẽ được <strong>ngừng bán</strong> (ẩn với khách, vẫn giữ dữ liệu).</li>
      </ul>
      <p class="caption">Lịch sử thao tác được lưu lại. Giới hạn: {{ maxDelete }} sản phẩm/lần, 20 sản phẩm/ngày.</p>
      <div modal-actions>
        <button type="button" class="btn btn--ghost" (click)="confirmDialog().close()">Hủy</button>
        <button type="button" class="btn btn--danger" [disabled]="busy()" (click)="requestDelete()">Xác nhận</button>
      </div>
    </aims-modal>`,
})
export class ProductListScreen {
  private readonly products = inject(ProductManagementClient);
  private readonly errors = inject(StaffErrors);
  private readonly notices = inject(NoticeService);
  private readonly router = inject(Router);
  protected readonly form = viewChild.required(ProductFormDialog);
  protected readonly stock = viewChild.required(StockAdjustmentDialog);
  protected readonly confirmDialog = viewChild.required(Modal);

  protected readonly maxDelete = MAX_DELETE_PER_REQUEST;
  protected readonly pageSize = PAGE_SIZE;
  protected readonly items = signal<MediaProduct[]>([]);
  protected readonly page = signal(1);
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly filter = signal('');
  protected readonly selected = signal(new Set<number>());
  protected readonly visible = computed(() => {
    const term = this.filter().trim().toLowerCase();
    return term ? this.items().filter(p => p.title.toLowerCase().includes(term) || String(p.productId) === term.replace('#', '')) : this.items();
  });
  protected readonly selectedStats = computed(() => {
    const chosen = this.items().filter(p => this.selected().has(p.productId));
    return { zero: chosen.filter(p => p.stockQuantity === 0).length, inStock: chosen.filter(p => p.stockQuantity > 0).length };
  });

  constructor() { void this.load(); }

  protected emptySet() { return new Set<number>(); }

  async load() {
    this.loading.set(true);
    try {
      const result = await this.products.listProducts(this.page());
      this.items.set(result.items.map(p => ({ ...p, currentPrice: Number(p.currentPrice), originalValue: Number(p.originalValue) })));
    } catch (error) {
      this.errors.handle(error);
    } finally {
      this.loading.set(false);
    }
  }

  goTo(page: number) { this.page.set(page); this.selected.set(new Set()); void this.load(); }

  toggle(productId: number) {
    this.selected.update(set => {
      const next = new Set(set);
      if (next.has(productId)) next.delete(productId); else if (next.size < MAX_DELETE_PER_REQUEST) next.add(productId);
      return next;
    });
  }

  async edit(productId: number) {
    try { this.form().open(await this.products.getProduct(productId)); }
    catch (error) { this.errors.handle(error); }
  }

  history(productId: number) { void this.router.navigate(['/staff/history'], { queryParams: { id: productId } }); }

  async requestDelete() {
    const ids = [...this.selected()];
    if (!ids.length || ids.length > MAX_DELETE_PER_REQUEST) return;
    this.busy.set(true);
    try {
      const result = await this.products.removeProducts(ids);
      this.notices.success(`Đã xóa ${result.deleted.length} và ngừng bán ${result.deactivated.length} sản phẩm.`);
      this.confirmDialog().close();
      this.selected.set(new Set());
      await this.load();
    } catch (error) {
      this.errors.handle(error);
    } finally {
      this.busy.set(false);
    }
  }
}
