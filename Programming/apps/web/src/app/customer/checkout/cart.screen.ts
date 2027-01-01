import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { CategoryPipe, VndPipe } from '../../core/format';
import { errorMessage } from '../../core/http-error';
import { CartItem } from '../../core/models';
import { NoticeService } from '../../core/notice.service';
import { Icon } from '../../ui/icon';
import { QuantityStepper } from '../../ui/quantity-stepper';
import { CartStore } from '../data/cart.store';
import { ProductCover } from '../product-cover';
import { CheckoutSteps } from './checkout-ui';

/**
 * S03 – CartScreen (UC06 View Cart, UC07 Update Cart; trạng thái S03A thiếu hàng):
 * displayCart / requestQuantityChange / requestItemRemoval / showStockIssue / requestPlaceOrder / continueShopping.
 *
 * Lab 11 - Cohesion Communicational: mọi thao tác trên dòng của cùng một giỏ.
 * Lab 11 - Coupling Data: chỉ truyền productId/quantity cho CartStore; đọc giỏ qua signal chỉ-đọc.
 */
@Component({
  selector: 'aims-cart-screen',
  imports: [RouterLink, Icon, QuantityStepper, CheckoutSteps, ProductCover, VndPipe, CategoryPipe],
  template: `
    <aims-checkout-steps current="cart" />
    <header class="page-head">
      <h1>Giỏ hàng</h1>
      <p class="muted">Giá hiển thị chưa gồm VAT. VAT 10% và phí giao hàng được tính ở bước tiếp theo.</p>
    </header>

    @if (loadError()) {
      <section class="empty card">
        <p role="alert">{{ loadError() }}</p>
        <button type="button" class="btn btn--primary" (click)="displayCart()">Thử lại</button>
      </section>
    } @else if (!cart.loaded() && loading()) {
      <div class="card skeleton-block" role="status">Đang tải giỏ hàng…</div>
    } @else if (cart.isEmpty()) {
      <section class="empty card">
        <span class="empty__icon"><aims-icon name="cart" [size]="34" /></span>
        <h2>Giỏ hàng đang trống</h2>
        <p class="muted">Hãy chọn một cuốn sách, album hay bộ phim bạn thích.</p>
        <a class="btn btn--primary" routerLink="/">Khám phá sản phẩm</a>
      </section>
    } @else {
      @if (cart.cart().hasStockIssue) {
        <div class="callout callout--danger" role="alert">
          <strong>Một số sản phẩm không đủ hàng.</strong> Vui lòng kiểm tra các dòng được đánh dấu trước khi đặt hàng.
        </div>
      }
      <div class="split">
        <section class="card" aria-label="Sản phẩm trong giỏ">
          <ul class="lines">
            @for (item of cart.cart().items; track item.productId) {
              <li class="line" [class.has-issue]="!item.available" data-testid="cart-line">
                <aims-cover [title]="item.title" [category]="item.category" size="sm" />
                <div class="line__main">
                  <span class="tag">{{ item.category | category }}</span>
                  <h2 class="line__title">{{ item.title }}</h2>
                  <p class="caption">{{ item.unitPriceExVAT | vnd }} / sản phẩm</p>
                  @if (!item.available) {
                    <p class="field-error" role="alert">{{ showStockIssue(item) }}</p>
                  }
                  <div class="line__actions">
                    <aims-quantity [value]="item.quantity" [max]="99" [disabled]="busy().has(item.productId)"
                                   [rejectInvalid]="true" (rejected)="showQuantityLimit(item)"
                                   [label]="'Số lượng ' + item.title" (changed)="requestQuantityChange(item.productId, $event)" />
                    @if (!item.available && item.availableStockQuantity > 0 && item.status === 'AVAILABLE') {
                      <button type="button" class="link-btn" [disabled]="busy().has(item.productId)" (click)="requestQuantityChange(item.productId, item.availableStockQuantity)">
                        Đặt về {{ item.availableStockQuantity }}
                      </button>
                    }
                    <button type="button" class="link-btn link-btn--danger" [disabled]="busy().has(item.productId)"
                            (click)="requestItemRemoval(item)">Xóa</button>
                  </div>
                </div>
                <strong class="line__amount">{{ item.lineAmount | vnd }}</strong>
              </li>
            }
          </ul>
          <a routerLink="/" class="back-link"><aims-icon name="back" [size]="18" /> Tiếp tục mua sắm</a>
        </section>

        <aside class="card summary" aria-label="Tóm tắt giỏ hàng">
          <h2>Tóm tắt</h2>
          <dl class="totals">
            <div><dt>Số sản phẩm</dt><dd>{{ cart.cart().totalQuantity }}</dd></div>
            <div class="totals__grand"><dt>Tạm tính (chưa VAT)</dt><dd>{{ cart.cart().subtotalExVAT | vnd }}</dd></div>
          </dl>
          @if (freeShippingGap() > 0) {
            <p class="callout callout--info">Mua thêm <strong>{{ freeShippingGap() | vnd }}</strong> (chưa VAT) để được hỗ trợ tới 25,000 VND phí giao hàng.</p>
          } @else {
            <p class="callout callout--success">Đơn của bạn đủ điều kiện hỗ trợ phí giao hàng (tối đa 25,000 VND).</p>
          }
          <button type="button" class="btn btn--primary btn--block btn--lg" [disabled]="cart.cart().hasStockIssue || loading() || busy().size > 0"
                  (click)="requestPlaceOrder()">Đặt hàng</button>
          @if (cart.cart().hasStockIssue) { <p class="caption">Sửa các dòng thiếu hàng để tiếp tục.</p> }
        </aside>
      </div>
    }`,
})
export class CartScreen {
  protected readonly cart = inject(CartStore);
  private readonly router = inject(Router);
  private readonly notices = inject(NoticeService);
  protected readonly loading = signal(true);
  protected readonly loadError = signal('');
  protected readonly busy = signal<ReadonlySet<number>>(new Set());
  protected readonly freeShippingGap = computed(() => Math.max(0, 200_001 - this.cart.cart().subtotalExVAT));

  constructor() {
    // UC06: luôn đọc lại giỏ để thấy tồn kho mới nhất (sản phẩm có thể vừa hết hàng).
    this.displayCart();
  }

  displayCart() {
    this.loading.set(true);
    this.loadError.set('');
    void this.cart.refresh().catch(error => this.loadError.set(errorMessage(error))).finally(() => this.loading.set(false));
  }

  showStockIssue(item: CartItem): string {
    if (item.status === 'DEACTIVATED') return 'Sản phẩm đã ngừng bán, không thể mua. Vui lòng xóa khỏi giỏ.';
    const available = item.status === 'AVAILABLE' ? item.availableStockQuantity : 0;
    return `Chỉ còn ${available} sản phẩm có thể mua. Bạn chọn ${item.quantity}, thiếu ${item.quantity - available}.`;
  }

  protected showQuantityLimit(item: CartItem) {
    const max = Math.min(99, item.availableStockQuantity);
    this.notices.error(item.status === 'AVAILABLE' && max > 0
      ? `Vui lòng nhập số nguyên từ 1 đến ${max}. Giữ nguyên số lượng đã chọn.`
      : this.showStockIssue(item));
  }

  requestQuantityChange(productId: number, quantity: number) {
    return this.change(productId, () => this.cart.updateQuantity(productId, quantity));
  }

  requestItemRemoval(item: CartItem) {
    return this.change(item.productId, async () => {
      await this.cart.removeItem(item.productId);
      this.notices.info(`Đã xóa “${item.title}” khỏi giỏ.`);
    });
  }

  requestPlaceOrder() { void this.router.navigate(['/checkout/delivery']); }
  continueShopping() { void this.router.navigate(['/']); }

  private async change(productId: number, action: () => Promise<unknown>) {
    if (this.busy().has(productId)) return;
    this.busy.update(ids => new Set(ids).add(productId));
    try {
      await action();
    } catch (error) {
      this.notices.error(errorMessage(error));
      await this.cart.refresh().catch(error => this.loadError.set(errorMessage(error)));
    } finally {
      this.busy.update(ids => {
        const rest = new Set(ids);
        rest.delete(productId);
        return rest;
      });
    }
  }
}
