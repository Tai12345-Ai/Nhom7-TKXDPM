import { Component, DestroyRef, computed, inject, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { CategoryPipe, VndPipe } from '../../core/format';
import { MediaProduct } from '../../core/models';
import { NoticeService } from '../../core/notice.service';
import { Modal } from '../../ui/modal';
import { Pager } from '../../ui/pager';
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
  imports: [Pager, ProductFormDialog, StockAdjustmentDialog, Modal, StatusBadge, VndPipe, CategoryPipe],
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
        <input type="search" class="table-toolbar__search" placeholder="Tìm theo tên, mã hoặc mã vạch…" aria-label="Tìm sản phẩm" maxlength="100"
               (input)="search($any($event.target).value)">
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
            @for (p of items(); track p.productId) {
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
                  @if (p.status === 'DEACTIVATED') {
                    <button type="button" class="btn btn--secondary btn--sm" [disabled]="busy()" (click)="requestReactivate(p)">Bán lại</button>
                  } @else {
                    <button type="button" class="btn btn--ghost btn--sm" (click)="stock().open(p)">Tồn kho</button>
                  }
                  <button type="button" class="btn btn--ghost btn--sm" (click)="history(p.productId)">Lịch sử</button>
                </td>
              </tr>
            } @empty {
              @if (!loading()) { <tr><td colspan="7" class="table__empty">{{ keyword() ? 'Không có sản phẩm nào khớp “' + keyword() + '”.' : 'Không có sản phẩm nào.' }}</td></tr> }
            }
          </tbody>
        </table>
      </div>
      <aims-pager [page]="page()" [total]="total()" [pageSize]="pageSize" [busy]="loading()" unit="sản phẩm" (go)="goTo($event)" />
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
  protected readonly keyword = signal('');
  protected readonly total = signal(0);
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  private revision = 0;
  protected readonly selected = signal(new Set<number>());
  protected readonly selectedStats = computed(() => {
    const chosen = this.items().filter(p => this.selected().has(p.productId));
    return { zero: chosen.filter(p => p.stockQuantity === 0).length, inStock: chosen.filter(p => p.stockQuantity > 0).length };
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.searchTimer));
    void this.load();
  }

  protected emptySet() { return new Set<number>(); }

  async load() {
    const revision = ++this.revision;
    this.loading.set(true);
    try {
      const result = await this.products.listProducts(this.page(), this.keyword());
      if (revision !== this.revision) return;
      this.total.set(result.total ?? result.items.length);
      const lastPage = Math.max(1, Math.ceil(this.total() / PAGE_SIZE));
      if (this.page() > lastPage) { this.goTo(lastPage); return; }
      this.items.set(result.items.map(p => ({ ...p, currentPrice: Number(p.currentPrice), originalValue: Number(p.originalValue) })));
    } catch (error) {
      this.errors.handle(error);
    } finally {
      if (revision === this.revision) this.loading.set(false);
    }
  }

  /** Tìm trên toàn bộ danh mục ở máy chủ, chờ người dùng gõ xong. */
  search(text: string) {
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => { this.keyword.set(text.trim().replace(/^#(?=\d+$)/, '')); this.goTo(1); }, 300);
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

  async requestReactivate(product: MediaProduct) {
    this.busy.set(true);
    try {
      const { status } = await this.products.reactivateProduct(product.productId);
      this.notices.success(status === 'OUT_OF_STOCK' ? `“${product.title}” đã được bán lại nhưng đang hết hàng.` : `Đã bán lại “${product.title}”.`);
      await this.load();
    } catch (error) {
      this.errors.handle(error);
    } finally {
      this.busy.set(false);
    }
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
