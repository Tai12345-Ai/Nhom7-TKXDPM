import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter } from 'rxjs';
import { CATEGORIES, CATEGORY_LABELS } from '../core/format';
import { errorMessage } from '../core/http-error';
import { MediaCategory } from '../core/models';
import { NoticeService } from '../core/notice.service';
import { Icon } from '../ui/icon';
import { CartStore } from './data/cart.store';
import { catalogSearchParams } from './data/catalog-navigation';

/**
 * Khung ứng dụng cho mọi màn hình khách hàng (ScreenStandardization §3 "Application shell"):
 * dải thông tin giao hàng, logo, ô tìm kiếm, giỏ hàng, thanh danh mục và chân trang.
 *
 * Lab 11 - Cohesion Functional: chỉ dựng khung và điều hướng.
 * Lab 11 - Coupling Data: ô tìm kiếm và lối tắt theo loại điều hướng tới trang kết quả UC02;
 *   CustomerHomePage tự đọc query (không gọi thẳng vào component con). Chỉ đọc `totalQuantity` từ CartStore.
 */
@Component({
  selector: 'aims-customer-layout',
  imports: [RouterOutlet, RouterLink, FormsModule, Icon],
  template: `
    <a class="skip-link" href="#main">Bỏ qua tới nội dung</a>
    <div class="announce">
      <div class="announce__inner">
        <span><aims-icon name="truck" [size]="16" />
          <span class="announce__long">Giao hàng toàn quốc. Đơn trên 200,000 VND được hỗ trợ tới 25,000 VND phí giao hàng.</span>
          <span class="announce__short">Hỗ trợ tới 25,000 VND phí giao hàng cho đơn trên 200,000 VND</span></span>
        <a routerLink="/staff" class="announce__staff">Khu vực nhân viên</a>
      </div>
    </div>
    <header class="topbar">
      <div class="topbar__inner">
        <a routerLink="/" class="brand" aria-label="AIMS – trang chủ">
          <span class="brand__mark" aria-hidden="true"><i></i><i></i><i></i></span>
          <span class="brand__text"><strong>AIMS</strong><small>Internet Media Store</small></span>
        </a>
        <form class="topbar__search" role="search" (ngSubmit)="search()">
          <aims-icon name="search" [size]="20" />
          <input type="search" name="q" autocomplete="off" [ngModel]="keyword()" (ngModelChange)="keyword.set($event)"
                 placeholder="Tìm sách, CD, DVD, báo…" aria-label="Tìm sản phẩm theo tên hoặc loại">
          <button type="submit" class="btn btn--primary">Tìm</button>
        </form>
        <a routerLink="/cart" class="cart-link" aria-label="Giỏ hàng">
          <span class="cart-link__icon"><aims-icon name="cart" [size]="24" />
            <span class="cart-link__count" [class.is-zero]="!cart.totalQuantity()" data-testid="cart-count">{{ cart.totalQuantity() }}</span></span>
          <span class="cart-link__text">Giỏ hàng</span>
        </a>
      </div>
    </header>
    @if (!inCheckout()) {
      <nav class="catnav" aria-label="Danh mục sản phẩm">
        <div class="catnav__inner">
          <a routerLink="/" [class.is-active]="browsing()" [attr.aria-current]="browsing() ? 'page' : null">Tất cả sản phẩm</a>
          @for (c of categories; track c) {
            <a routerLink="/" [queryParams]="{ mode: 'search', q: labels[c] }" [class.is-active]="category() === c"
               [attr.aria-current]="category() === c ? 'page' : null">{{ labels[c] }}</a>
          }
        </div>
      </nav>
    }
    <main id="main" class="page"><router-outlet /></main>
    <footer class="footer">
      <div class="footer__inner">
        <div class="footer__brand">
          <a routerLink="/" class="brand brand--light" aria-label="AIMS – trang chủ">
            <span class="brand__mark" aria-hidden="true"><i></i><i></i><i></i></span>
            <span class="brand__text"><strong>AIMS</strong><small>Internet Media Store</small></span>
          </a>
          <p>Sách, đĩa nhạc, phim và báo. Đặt hàng không cần tạo tài khoản.</p>
        </div>
        <nav aria-label="Danh mục ở chân trang">
          <h2>Danh mục</h2>
          @for (c of categories; track c) { <a routerLink="/" [queryParams]="{ mode: 'search', q: labels[c] }">{{ labels[c] }}</a> }
        </nav>
        <div>
          <h2>Mua hàng</h2>
          <p>Thanh toán bằng VietQR hoặc PayPal.</p>
          <p>Giá niêm yết chưa gồm VAT 10%.</p>
          <p>Phí giao hàng tính theo khối lượng và tỉnh nhận.</p>
        </div>
        <div>
          <h2>Nhân viên</h2>
          <a routerLink="/staff">Đăng nhập khu vực nhân viên</a>
        </div>
      </div>
      <p class="footer__bottom">© 2026 AIMS Internet Media Store</p>
    </footer>`,
})
export class CustomerLayout {
  protected readonly cart = inject(CartStore);
  private readonly router = inject(Router);
  private readonly notices = inject(NoticeService);
  protected readonly categories = CATEGORIES;
  protected readonly labels = CATEGORY_LABELS;
  protected readonly keyword = signal('');
  protected readonly category = signal<MediaCategory | ''>('');
  protected readonly browsing = signal(true);
  protected readonly inCheckout = signal(false);

  constructor() {
    const route = inject(ActivatedRoute);
    void this.cart.refresh().catch(error => {
      // S03 hiển thị lỗi và nút thử lại ngay trên màn hình cho cùng lượt đọc.
      if (route.firstChild?.snapshot.routeConfig?.path !== 'cart') this.notices.error(errorMessage(error));
    });
    // Giữ ô tìm kiếm và thanh danh mục đồng bộ với URL (Back/Forward, "Xóa bộ lọc").
    this.router.events.pipe(filter(e => e instanceof NavigationEnd), takeUntilDestroyed()).subscribe(() => {
      const tree = this.router.parseUrl(this.router.url);
      const segments = tree.root.children['primary']?.segments ?? [];
      const home = segments.length === 0;
      const keyword = String(tree.queryParams['q'] ?? '').trim();
      this.browsing.set(home && tree.queryParams['mode'] !== 'search' && !keyword);
      this.inCheckout.set(segments[0]?.path === 'checkout');
      this.keyword.set(keyword);
      this.category.set(home ? CATEGORIES.find(c => CATEGORY_LABELS[c] === keyword) ?? '' : '');
    });
  }

  /** Tìm từ đầu trang luôn là lượt tìm mới trên toàn bộ danh mục: bỏ bộ lọc cũ để không ẩn mất kết quả. */
  protected search() {
    void this.router.navigate(['/'], { queryParams: catalogSearchParams(this.keyword()) });
  }
}
