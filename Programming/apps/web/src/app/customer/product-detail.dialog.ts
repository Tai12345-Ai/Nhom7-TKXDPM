import { Component, DestroyRef, computed, inject, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { CategoryPipe, VndPipe, formatDateTime } from '../core/format';
import { errorMessage } from '../core/http-error';
import { MediaProduct } from '../core/models';
import { NoticeService } from '../core/notice.service';
import { SUBTYPE_FIELDS } from '../core/product-fields';
import { Modal } from '../ui/modal';
import { QuantityStepper } from '../ui/quantity-stepper';
import { ProductCover } from './product-cover';
import { CartStore } from './data/cart.store';
import { ProductCatalogClient } from './data/product-catalog.client';

/**
 * S02 – ProductDetailDialog (UC04 View Product Details, UC05 Add to Cart):
 * displayProductDetails / updateSelectedQuantity / requestAddToCart / viewCart / closeDialog.
 *
 * Lab 11 - Cohesion Functional: hiển thị chi tiết một sản phẩm và thêm nó vào giỏ.
 * Lab 11 - Coupling Data: open(productId); gọi ProductCatalogClient.getProductDetails và
 *   CartStore.addItem(productId, quantity). Nhãn thuộc tính lấy từ bảng SUBTYPE_FIELDS (dữ liệu).
 */
@Component({
  selector: 'aims-product-detail',
  imports: [Modal, QuantityStepper, ProductCover, VndPipe, CategoryPipe],
  template: `
    <aims-modal [heading]="displayedProduct()?.title ?? 'Chi tiết sản phẩm'" [eyebrow]="(displayedProduct()?.category ?? '') | category" size="lg">
      @if (loading()) { <div class="skeleton-block" role="status">Đang tải chi tiết…</div> }
      @if (displayedProduct(); as p) {
        <div class="detail">
          <aims-cover [title]="p.title" [category]="p.category" size="lg" />
          <div class="detail__info">
            <p class="detail__price">{{ p.currentPrice | vnd }} <small>chưa gồm VAT</small></p>
            <p class="detail__stock" [class.is-out]="!p.availableStockQuantity">
              {{ p.availableStockQuantity ? 'Còn ' + p.availableStockQuantity + ' sản phẩm' : p.stockQuantity ? 'Số còn lại đang được giữ cho khách khác thanh toán. Bạn thử lại sau ít phút.' : 'Tạm hết hàng' }}
            </p>
            <p class="detail__desc">{{ p.description }}</p>
            <dl class="spec-list">
              @for (row of specs(); track row.label) { <div><dt>{{ row.label }}</dt><dd>{{ row.value }}</dd></div> }
            </dl>
            @if (p.tracks?.length) {
              <h3 class="subhead">Danh sách bài hát</h3>
              <ol class="tracklist">
                @for (t of p.tracks; track $index) { <li><span>{{ t.title }}</span><span class="mono">{{ duration(t.length) }}</span></li> }
              </ol>
            }
          </div>
        </div>
      }
      <div modal-actions>
        <button type="button" class="btn btn--ghost" (click)="viewCart()">Xem giỏ hàng</button>
        @if (displayedProduct(); as p) {
          <aims-quantity [value]="selectedQuantity()" [max]="maxQuantity()" [disabled]="!p.availableStockQuantity || busy()"
                         (changed)="updateSelectedQuantity($event)" />
          <button type="button" class="btn btn--primary" [disabled]="!p.availableStockQuantity || busy()" (click)="requestAddToCart()">
            {{ busy() ? 'Đang thêm…' : 'Thêm vào giỏ' }}
          </button>
        }
      </div>
    </aims-modal>`,
})
export class ProductDetailDialog {
  private readonly modal = viewChild.required(Modal);
  private readonly catalog = inject(ProductCatalogClient);
  private readonly cart = inject(CartStore);
  private readonly notices = inject(NoticeService);
  private readonly router = inject(Router);
  private readonly lifecycle = inject(DestroyRef);
  private revision = 0;

  protected readonly displayedProduct = signal<MediaProduct | null>(null);
  protected readonly selectedQuantity = signal(1);
  protected readonly loading = signal(false);
  protected readonly busy = signal(false);
  protected readonly maxQuantity = computed(() => Math.min(99, this.displayedProduct()?.availableStockQuantity ?? 1));

  protected readonly specs = computed(() => {
    const p = this.displayedProduct();
    if (!p) return [];
    const rows: { label: string; value: string }[] = [];
    if (p.authors?.length) rows.push({ label: 'Tác giả', value: p.authors.join(', ') });
    if (p.artists?.length) rows.push({ label: 'Nghệ sĩ', value: p.artists.join(', ') });
    for (const field of SUBTYPE_FIELDS[p.category] ?? []) {
      const raw = p.details?.[field.key];
      if (raw === null || raw === undefined || raw === '') continue;
      const value = field.type === 'date' ? formatDateTime(String(raw).slice(0, 10))
        : field.options?.find(o => o.value.toLowerCase() === String(raw).toLowerCase())?.label ?? String(raw);
      rows.push({ label: field.label, value });
    }
    if (p.sections?.length) rows.push({ label: 'Chuyên mục', value: p.sections.join(', ') });
    rows.push({ label: 'Kích thước', value: `${p.height} × ${p.width} × ${p.length} cm` });
    rows.push({ label: 'Khối lượng', value: `${p.weight} kg` });
    rows.push({ label: 'Mã vạch', value: p.barcode });
    return rows;
  });

  async open(productId: number) {
    const revision = ++this.revision;
    this.busy.set(false);
    this.displayedProduct.set(null);
    this.selectedQuantity.set(1);
    this.loading.set(true);
    this.modal().open();
    try {
      const product = await this.catalog.getProductDetails(productId);
      if (this.isCurrent(revision)) this.displayProductDetails(product);
    } catch (error) {
      if (!this.isCurrent(revision)) return;
      this.closeDialog();
      this.notices.error(errorMessage(error));
    } finally {
      if (revision === this.revision) this.loading.set(false);
    }
  }

  // Esc và bấm nền đóng dialog ngay, còn sự kiện DOM "close" có thể tới sau lần mở kế tiếp.
  private isCurrent(revision: number) {
    return revision === this.revision && !this.lifecycle.destroyed && this.modal().isOpen();
  }

  displayProductDetails(product: MediaProduct) { this.displayedProduct.set(product); }
  updateSelectedQuantity(quantity: number) { this.selectedQuantity.set(quantity); }

  async requestAddToCart() {
    const product = this.displayedProduct();
    if (!product || this.busy()) return;
    const revision = this.revision, quantity = this.selectedQuantity();
    this.busy.set(true);
    try {
      await this.cart.addItem(product.productId, quantity);
      // Kết quả thêm hàng thuộc về giỏ, kể cả khi người dùng đã đóng hoặc đổi hộp thoại.
      this.notices.success(`Đã thêm ${quantity} × “${product.title}” vào giỏ.`);
      if (this.isCurrent(revision)) this.closeDialog();
    } catch (error) {
      this.notices.error(errorMessage(error));
    } finally {
      if (revision === this.revision) this.busy.set(false);
    }
  }

  viewCart() { this.closeDialog(); void this.router.navigate(['/cart']); }
  closeDialog() { this.modal().close(); }

  protected duration(seconds: number) {
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  }
}
