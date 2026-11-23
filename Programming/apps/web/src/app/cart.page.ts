import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Api, message } from './api';
import { Vnd } from './shared';
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Stamp. Template và update dùng tập con của CartLine/CartData mà Api trả.
 * - Data. Gọi Api.refreshCart/update/remove bằng ID và số lượng. Vnd nhận giá trị tiền.
 * - External. Dùng routing, sự kiện input HTML và Angular template.
 *
 * Cohesion - Communicational. Hiển thị, sửa và xóa trên các dòng giỏ hàng của cùng phiên.
 */
@Component({ standalone: true, imports: [RouterLink, Vnd], template: `
  <p class="eyebrow">GIỎ HÀNG → GIAO HÀNG → HÓA ĐƠN</p><h1>Giỏ hàng của bạn</h1>
  @if (error()) { <p class="alert" role="alert">{{ error() }}</p> }
  @if (loading()) { <p role="status">Đang tải giỏ hàng…</p> }
  @else if (!api.cart().items.length) { <section class="empty panel"><h2>Giỏ hàng đang trống</h2><p>Chọn một cuốn sách, album hoặc bộ phim cho hôm nay.</p><a class="button" routerLink="/">Khám phá sản phẩm</a></section> }
  @else { <div class="checkout-grid"><section class="panel cart-list">
    @for (item of api.cart().items; track item.productId) {
      <article class="cart-line"><div class="mini-cover" [attr.data-category]="item.category">{{ item.category }}</div><div class="line-content"><h2>{{ item.title }}</h2><p>{{ item.unitPriceExVAT | vnd }} / sản phẩm · Chưa VAT</p>
        @if (!item.available) { <p class="error-text">Hiện có {{ item.availableStockQuantity }} đơn vị có thể mua; thiếu {{ shortage(item.quantity, item.availableStockQuantity) }} đơn vị so với yêu cầu. Vui lòng kiểm tra tình trạng và cập nhật giỏ.</p> }
        <div class="quantity-actions"><label>Số lượng <input type="number" min="1" max="99" [value]="item.quantity" [disabled]="busy()" (change)="update(item.productId, $event)"></label><button class="text-button" [disabled]="busy()" (click)="remove(item.productId)">Xóa</button></div>
      </div><strong>{{ item.lineAmount | vnd }}</strong></article>
    }
    <a routerLink="/" class="back-link">← Tiếp tục mua sắm</a>
    </section><aside class="panel summary"><h2>Tóm tắt giỏ hàng</h2><div class="totals"><div><span>Số sản phẩm</span><strong>{{ api.cart().totalQuantity }}</strong></div><div><span>Tiền hàng chưa VAT</span><strong>{{ api.cart().subtotalExVAT | vnd }}</strong></div></div><p class="hint">VAT và phí giao hàng sẽ được tính sau khi nhập địa chỉ nhận hàng.</p>
      <a class="button full" routerLink="/checkout" [class.disabled]="busy() || api.cart().hasStockIssue" [attr.aria-disabled]="busy() || api.cart().hasStockIssue" (click)="(busy() || api.cart().hasStockIssue) && $event.preventDefault()">Thông tin giao hàng →</a>
    </aside></div> }
` })
export class CartPage {
  shortage(requested: number, available: number) { return Math.max(0, requested - available); }
  readonly api = inject(Api); loading = signal(true); busy = signal(false); error = signal('');
  constructor() { void this.api.refreshCart().catch(e => this.error.set(message(e))).finally(() => this.loading.set(false)); }
  async update(id: number, event: Event) {
    const input = event.target as HTMLInputElement; const quantity = Number(input.value);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) { this.error.set('Số lượng phải từ 1 đến 99.'); input.value = String(this.api.cart().items.find(i => i.productId === id)?.quantity ?? 1); return; }
    await this.change(() => this.api.update(id, quantity));
    input.value = String(this.api.cart().items.find(i => i.productId === id)?.quantity ?? 1);
  }
  remove(id: number) { return this.change(() => this.api.remove(id)); }
  private async change(action: () => Promise<void>) { this.busy.set(true); this.error.set(''); try { await action(); } catch (e) { this.error.set(message(e)); } finally { this.busy.set(false); } }
}
