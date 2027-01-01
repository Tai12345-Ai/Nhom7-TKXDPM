import { Component, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { CATEGORIES, CATEGORY_LABELS, CategoryPipe, VndPipe } from '../core/format';
import { errorMessage } from '../core/http-error';
import { CatalogCriteria, CatalogSort, MediaCategory, MediaProduct } from '../core/models';
import { NoticeService } from '../core/notice.service';
import { Icon } from '../ui/icon';
import { pageWindow } from '../ui/page-window';
import { QuantityStepper } from '../ui/quantity-stepper';
import { ProductCover } from './product-cover';
import { CartStore } from './data/cart.store';
import { catalogSearchParams } from './data/catalog-navigation';
import { ProductCatalogClient } from './data/product-catalog.client';
import { ProductDetailDialog } from './product-detail.dialog';

const PAGE_SIZE = 20;
const PRICE_RANGES = [
  { key: '', label: 'Mọi mức giá' },
  // URL cũ giữ nguyên. API dùng hai cận đóng, giá tính bằng VND nguyên.
  { key: '0-100000', label: 'Dưới 100,000 VND', maxPrice: 99_999 },
  { key: '100000-300000', label: '100,000 – 300,000 VND' },
  { key: '300000-500000', label: '300,000 – 500,000 VND' },
  { key: '500000-', label: 'Trên 500,000 VND', minPrice: 500_001 },
];
const SORTS: { key: CatalogSort; label: string }[] = [
  { key: 'random', label: 'Gợi ý ngẫu nhiên' },
  { key: 'price-asc', label: 'Giá: thấp → cao' },
  { key: 'price-desc', label: 'Giá: cao → thấp' },
  { key: 'title', label: 'Tên: A → Z' },
];

/** Mẫu xáo trộn cố định trong phiên trình duyệt để "20 sản phẩm ngẫu nhiên" không nhảy khi phân trang (UC01). */
function sessionSample() {
  const saved = sessionStorage.getItem('aims.sample');
  if (saved) return saved;
  const created = crypto.randomUUID();
  sessionStorage.setItem('aims.sample', created);
  return created;
}

/**
 * S01 – CustomerHomePage (UC01 Browse, UC02 Search, UC03 Filter, mở UC04/UC05):
 * displayProducts / searchProducts / applyFilters / sortProducts / openProductDetails / requestAddToCart / openCart.
 *
 * URL lưu lượt tìm (mode=search), từ khóa, bộ lọc, thứ tự và trang để khôi phục kết quả.
 * UC03 khả dụng khi lượt tìm UC02 hiện tại đã tải kết quả.
 *
 * Lab 11 - Cohesion Communicational: mọi thao tác cùng làm việc trên một tập kết quả danh mục.
 * Lab 11 - Coupling Data: CatalogCriteria → ProductCatalogClient; productId → ProductDetailDialog/CartStore.
 */
@Component({
  selector: 'aims-customer-home',
  imports: [ProductCover, ProductDetailDialog, Icon, QuantityStepper, VndPipe, CategoryPipe, RouterLink],
  template: `
    @if (landing()) {
      <section class="hero" aria-labelledby="hero-title">
        <div class="hero__copy">
          <h1 id="hero-title">Sách, đĩa nhạc, phim và báo cho cả kệ nhà bạn</h1>
          <p>Chọn món bạn thích, thêm vào giỏ và đặt hàng ngay, không cần tạo tài khoản. Thanh toán bằng VietQR hoặc PayPal.</p>
          <div class="hero__actions">
            <a class="btn btn--light btn--lg" href="#catalog">Xem sản phẩm</a>
            <button type="button" class="btn btn--outline-light btn--lg" (click)="searchProducts(labels.BOOK)">Tìm sách</button>
          </div>
        </div>
        <div class="shelf" aria-label="Sản phẩm nổi bật">
          <div class="shelf__items">
            @for (p of featured(); track p.productId; let i = $index) {
              <button type="button" class="shelf__item" [attr.data-category]="p.category" [style.--i]="i"
                      (click)="openProductDetails(p.productId)" [attr.aria-label]="'Xem nhanh ' + p.title">
                <aims-cover [title]="p.title" [category]="p.category" size="bare" />
              </button>
            }
          </div>
          <div class="shelf__plank" aria-hidden="true"></div>
        </div>
      </section>
    }

    <div class="catalog" id="catalog" [class.catalog--without-filters]="!searchReady()">
      @if (searchReady()) {
      <aside class="filters" id="filters" [class.is-open]="filtersOpen()" aria-label="Bộ lọc">
        <div class="filters__head"><h2>Bộ lọc</h2>
          @if (hasFilters()) { <button type="button" class="link-btn" (click)="clearFilters()">Bỏ lọc</button> }
        </div>
        <fieldset>
          <legend>Loại sản phẩm</legend>
          <div class="chips">
            <button type="button" class="chip" [class.is-on]="!criteria().category" (click)="applyFilters({ category: '' })">Tất cả</button>
            @for (c of categories; track c) {
              <button type="button" class="chip" [class.is-on]="criteria().category === c" [attr.aria-pressed]="criteria().category === c"
                      (click)="applyFilters({ category: c })">{{ labels[c] }}</button>
            }
          </div>
        </fieldset>
        <fieldset>
          <legend>Khoảng giá (chưa VAT)</legend>
          @for (r of priceRanges; track r.key) {
            <label class="radio"><input type="radio" name="price" [checked]="price() === r.key" (change)="applyFilters({ price: r.key })"> {{ r.label }}</label>
          }
        </fieldset>
      </aside>
      }

      <section class="catalog__results" aria-labelledby="results-title" aria-live="polite">
        <div class="toolbar">
          <div>
            <h2 id="results-title" class="toolbar__title">{{ resultsTitle() }}</h2>
            <p class="toolbar__count">@if (loading()) { Đang tải… } @else { {{ total() }} sản phẩm }</p>
          </div>
          @if (searchReady()) {
          <button type="button" class="btn btn--ghost btn--sm toolbar__filter" aria-controls="filters" [attr.aria-expanded]="filtersOpen()"
                  (click)="filtersOpen.set(!filtersOpen())">Bộ lọc @if (activeChips().length) { ({{ activeChips().length }}) }</button>
          }
          <label class="toolbar__sort">Sắp xếp
            <select [value]="criteria().sort" (change)="sortProducts($any($event.target).value)">
              @for (s of sorts; track s.key) { <option [value]="s.key">{{ s.label }}</option> }
            </select>
          </label>
        </div>

        @if (!isSearch()) {
          <p class="muted">Bấm Tìm để lọc kết quả theo loại hoặc giá.</p>
        }

        @if (searchReady() && activeChips().length) {
          <div class="active-filters">
            @for (chip of activeChips(); track chip.key) {
              <button type="button" class="chip chip--removable" (click)="applyFilters(chip.reset)" [attr.aria-label]="'Bỏ lọc ' + chip.label">
                {{ chip.label }} <aims-icon name="close" [size]="14" />
              </button>
            }
          </div>
        }

        @if (error()) {
          <div class="callout callout--danger" role="alert">{{ error() }} <button class="link-btn" (click)="reload()">Thử lại</button></div>
          @if (hasFilters() && !searchReady()) {
            <button type="button" class="btn btn--secondary" (click)="clearFilters()">Bỏ lọc</button>
          }
        } @else if (loading()) {
          <div class="grid">@for (i of skeleton; track i) { <div class="product product--skeleton"></div> }</div>
        } @else if (!products().length && total() && criteria().page > pages()) {
          <div class="empty card">
            <h2>Trang {{ criteria().page }} không tồn tại</h2>
            <p class="muted">Kết quả hiện chỉ có {{ pages() }} trang.</p>
            <button type="button" class="btn btn--secondary" (click)="goToPage(1)">Về trang đầu</button>
          </div>
        } @else if (!products().length) {
          <div class="empty card">
            <span class="empty__icon"><aims-icon name="search" [size]="32" /></span>
            @if (isSearch()) {
              <h2>Không tìm thấy sản phẩm phù hợp</h2>
              <p class="muted">Thử từ khóa khác (ví dụ “sách”, “CD”) hoặc bỏ bớt bộ lọc.</p>
              @if (hasFilters()) {
                <button type="button" class="btn btn--secondary" (click)="clearFilters()">Bỏ lọc</button>
              } @else {
                <a class="btn btn--secondary" routerLink="/">Xem tất cả sản phẩm</a>
              }
            } @else {
              <h2>Chưa có sản phẩm</h2>
            }
          </div>
        } @else {
          <div class="grid">
            @for (p of products(); track p.productId) {
              <article class="product" [class.is-out]="!p.availableStockQuantity" data-testid="product-card">
                <button type="button" class="product__stage" (click)="openProductDetails(p.productId)" [attr.aria-label]="'Xem chi tiết ' + p.title">
                  <aims-cover [title]="p.title" [category]="p.category" />
                  @if (!p.availableStockQuantity) { <span class="product__flag">{{ p.stockQuantity ? 'Đang được giữ' : 'Hết hàng' }}</span> }
                </button>
                <div class="product__body">
                  <span class="product__kind" [attr.data-category]="p.category">{{ p.category | category }}</span>
                  <h3 class="product__title"><button type="button" (click)="openProductDetails(p.productId)">{{ p.title }}</button></h3>
                  <div class="product__meta">
                    <strong class="price">{{ p.currentPrice | vnd }}</strong>
                    @if (p.availableStockQuantity) { <span class="stock">Còn {{ p.availableStockQuantity }}</span> }
                  </div>
                  @if (p.availableStockQuantity) {
                    <aims-quantity class="product__qty" [value]="quantityOf(p)" [max]="maxQuantity(p)" [disabled]="adding() === p.productId"
                                   [label]="'Số lượng ' + p.title" (changed)="selectQuantity(p.productId, $event)" />
                  }
                  <button type="button" class="btn btn--add btn--block" [disabled]="!p.availableStockQuantity || adding() === p.productId"
                          (click)="requestAddToCart(p)" [attr.aria-label]="'Thêm ' + p.title + ' vào giỏ'">
                    <aims-icon name="cart" [size]="18" />
                    {{ !p.availableStockQuantity ? 'Hết hàng' : adding() === p.productId ? 'Đang thêm…' : 'Thêm vào giỏ' }}
                  </button>
                </div>
              </article>
            }
          </div>
          @if (pages() > 1) {
            <nav class="pager" aria-label="Phân trang">
              <button type="button" class="btn btn--ghost btn--sm" [disabled]="criteria().page <= 1" (click)="goToPage(criteria().page - 1)">‹ Trước</button>
              @for (n of pageNumbers(); track $index) {
                @if (n === null) { <span class="pager__gap" aria-hidden="true">…</span> } @else {
                <button type="button" class="pager__num" [class.is-on]="n === criteria().page" [attr.aria-current]="n === criteria().page ? 'page' : null" (click)="goToPage(n)">{{ n }}</button>
                }
              }
              <button type="button" class="btn btn--ghost btn--sm" [disabled]="criteria().page >= pages()" (click)="goToPage(criteria().page + 1)">Sau ›</button>
            </nav>
          }
        }
      </section>
    </div>
    <aims-product-detail />`,
})
export class CustomerHomePage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly catalog = inject(ProductCatalogClient);
  private readonly cart = inject(CartStore);
  private readonly notices = inject(NoticeService);
  private readonly detailDialog = viewChild.required(ProductDetailDialog);
  private readonly sample = sessionSample();
  private readonly query = toSignal(this.route.queryParamMap, { requireSync: true });
  private revision = 0;

  protected readonly categories = CATEGORIES;
  protected readonly labels = CATEGORY_LABELS;
  protected readonly priceRanges = PRICE_RANGES;
  protected readonly sorts = SORTS;
  protected readonly skeleton = Array.from({ length: 8 }, (_, i) => i);

  protected readonly products = signal<MediaProduct[]>([]);
  protected readonly total = signal(0);
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  protected readonly adding = signal<number | null>(null);
  /** Số lượng khách chọn cho từng sản phẩm trên danh sách (mặc định 1). */
  private readonly quantities = signal<Record<number, number>>({});
  /** Trên màn hình hẹp, bộ lọc được thu gọn sau nút "Bộ lọc". */
  protected readonly filtersOpen = signal(false);

  private readonly keyword = computed(() => this.query().get('q')?.trim() ?? '');
  protected readonly isSearch = computed(() => this.query().get('mode') === 'search' || !!this.keyword());
  private readonly completedSearch = signal<string | null>(null);
  protected readonly searchReady = computed(() => this.isSearch() && this.completedSearch() === this.keyword());
  protected readonly price = computed(() => this.isSearch() ? this.query().get('price') ?? '' : '');
  /** Tiêu chí tìm kiếm suy ra từ URL - nguồn sự thật duy nhất. */
  protected readonly criteria = computed<CatalogCriteria>(() => {
    const q = this.query();
    const range = PRICE_RANGES.find(r => r.key === this.price());
    const [min, max] = this.price().split('-');
    const category = this.isSearch() ? q.get('category') as MediaCategory | null : null;
    const sort = q.get('sort') as CatalogSort | null;
    return {
      q: this.keyword(),
      category: category && CATEGORIES.includes(category) ? category : '',
      minPrice: range?.minPrice ?? (min ? Number(min) : undefined),
      maxPrice: range?.maxPrice ?? (max ? Number(max) : undefined),
      sort: sort && SORTS.some(s => s.key === sort) ? sort : 'random',
      page: Math.min(100_000, Math.max(1, Math.trunc(Number(q.get('page'))) || 1)),
      sample: this.sample,
    };
  });
  protected readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / PAGE_SIZE)));
  protected readonly pageNumbers = computed(() => pageWindow(this.criteria().page, this.pages()));
  protected readonly hasFilters = computed(() => !!(this.criteria().category || this.price()));
  /** Trang chủ "sạch" (chưa tìm/lọc, trang 1): hiện khối giới thiệu và kệ sản phẩm nổi bật. */
  protected readonly landing = computed(() => !this.isSearch() && this.criteria().page === 1);
  /** Mỗi loại media một sản phẩm còn hàng, lấy từ trang kết quả hiện tại, để bày lên kệ. */
  protected readonly featured = computed(() => {
    const picks: MediaProduct[] = [];
    for (const category of ['BOOK', 'CD', 'DVD', 'NEWSPAPER'] as MediaCategory[]) {
      const product = this.products().find(p => p.category === category && p.availableStockQuantity > 0);
      if (product) picks.push(product);
    }
    return picks;
  });
  protected readonly resultsTitle = computed(() => {
    const c = this.criteria();
    if (c.q) return `Kết quả cho “${c.q}”`;
    return this.isSearch() ? 'Kết quả tìm kiếm' : 'Gợi ý cho bạn';
  });
  protected readonly activeChips = computed(() => {
    const c = this.criteria(), chips: { key: string; label: string; reset: Partial<Record<'category' | 'price', string>> }[] = [];
    if (c.category) chips.push({ key: 'category', label: CATEGORY_LABELS[c.category], reset: { category: '' } });
    if (this.price()) chips.push({ key: 'price', label: PRICE_RANGES.find(r => r.key === this.price())?.label ?? this.price(), reset: { price: '' } });
    return chips;
  });

  constructor() {
    effect(() => {
      const criteria = this.criteria();
      untracked(() => void this.displayProducts(criteria));
    });
  }

  /** UC03 giữ lượt tìm và thứ tự rồi tải lại từ trang 1. */
  applyFilters(change: Partial<Record<'category' | 'price', string>>) {
    if (!this.searchReady()) return;
    const queryParams: Record<string, string | null> = { page: null };
    for (const [key, value] of Object.entries(change)) queryParams[key] = value || null;
    void this.router.navigate([], { relativeTo: this.route, queryParams, queryParamsHandling: 'merge' });
  }
  searchProducts(keyword: string) {
    void this.router.navigate(['/'], { queryParams: catalogSearchParams(keyword) });
  }
  sortProducts(option: CatalogSort) {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { sort: option === 'random' ? null : option, page: null }, queryParamsHandling: 'merge' });
  }
  goToPage(page: number) {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { page: page > 1 ? page : null }, queryParamsHandling: 'merge' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  clearFilters() {
    if (!this.isSearch() || !this.hasFilters()) return;
    void this.router.navigate([], { relativeTo: this.route, queryParams: { category: null, price: null, page: null }, queryParamsHandling: 'merge' });
  }
  reload() { void this.displayProducts(this.criteria()); }

  openProductDetails(productId: number) { void this.detailDialog().open(productId); }

  protected maxQuantity(product: MediaProduct) { return Math.min(99, product.availableStockQuantity); }
  protected quantityOf(product: MediaProduct) { return Math.min(this.quantities()[product.productId] ?? 1, this.maxQuantity(product)); }
  protected selectQuantity(productId: number, quantity: number) { this.quantities.update(all => ({ ...all, [productId]: quantity })); }

  async requestAddToCart(product: MediaProduct) {
    const quantity = this.quantityOf(product);
    this.adding.set(product.productId);
    try {
      await this.cart.addItem(product.productId, quantity);
      this.notices.success(`Đã thêm ${quantity} × “${product.title}” vào giỏ hàng.`);
      this.selectQuantity(product.productId, 1);
    } catch (error) {
      this.notices.error(errorMessage(error));
    } finally {
      this.adding.set(null);
    }
  }

  openCart() { void this.router.navigate(['/cart']); }

  private async displayProducts(criteria: CatalogCriteria) {
    const revision = ++this.revision;
    const search = this.isSearch() ? this.keyword() : null;
    if (this.completedSearch() !== search || search === null) {
      this.completedSearch.set(null);
      this.filtersOpen.set(false);
    }
    this.loading.set(true);
    this.error.set('');
    try {
      const page = await this.catalog.searchProducts(criteria);
      if (revision !== this.revision) return;
      this.products.set(page.items);
      this.total.set(page.total ?? page.items.length);
      this.completedSearch.set(search);
    } catch (error) {
      if (revision === this.revision) this.error.set(errorMessage(error));
    } finally {
      if (revision === this.revision) this.loading.set(false);
    }
  }
}
