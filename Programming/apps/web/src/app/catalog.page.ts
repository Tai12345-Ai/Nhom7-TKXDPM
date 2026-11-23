import { Component, ElementRef, ViewChild, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Api, Product, message } from './api';
import { Vnd } from './shared';
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Control. sort từ trang ảnh hưởng cách Catalog.list sắp xếp qua Api.
 * - Stamp. open(product) chỉ dùng productId từ Product. add dùng productId và title để gửi yêu cầu
 *   và hiển thị thông báo.
 * - Data. Gọi Api.catalog với bộ lọc, Api.details/add với ID và số lượng, Api.setNotice với text.
 *   Vnd định dạng tiền.
 * - External. Dùng sessionStorage cho mẫu xáo trộn, form Angular và dialog DOM.
 *
 * Cohesion - Communicational. Tìm kiếm, phân trang, xem chi tiết và thêm hàng dựa trên dữ liệu danh
 * mục được hiển thị.
 */
@Component({ standalone: true, imports: [FormsModule, RouterLink, Vnd], template: `
  <section class="page-heading"><div><p class="eyebrow">BỘ SƯU TẬP AIMS</p><h1>Khám phá thế giới media</h1><p class="muted">Một cuốn sách hay, một album yêu thích, một bộ phim đáng nhớ.</p></div></section>
  <div class="catalog-layout">
    <aside class="panel filters"><h2>Bộ lọc</h2><form (ngSubmit)="apply()">
      <label for="search">Tên hoặc loại sản phẩm</label><input id="search" type="search" name="search" [(ngModel)]="q" placeholder="Bạn muốn tìm gì?">
      <label for="category">Loại media</label><select id="category" name="category" [(ngModel)]="category"><option value="">Tất cả</option><option value="BOOK">Sách</option><option value="NEWSPAPER">Báo chí</option><option value="CD">CD</option><option value="DVD">DVD</option></select>
      <label for="price">Khoảng giá</label><select id="price" name="price" [(ngModel)]="price"><option value="">Tất cả mức giá</option><option value="0:100000">Dưới 100,000 VND</option><option value="100000:300000">100,000 – 300,000 VND</option><option value="300000:500000">300,000 – 500,000 VND</option><option value="500000:">Trên 500,000 VND</option></select>
      <button class="button full" type="submit" [disabled]="loading()">Áp dụng bộ lọc</button><button class="text-button full" type="button" (click)="reset()">Xóa bộ lọc</button>
    </form></aside>
    <section aria-label="Danh sách sản phẩm"><div class="catalog-toolbar"><span class="muted">{{ total() }} sản phẩm</span><label class="sort-label">Sắp xếp <select name="sort" [(ngModel)]="sort" (ngModelChange)="apply()"><option value="random">Khám phá ngẫu nhiên</option><option value="price-asc">Giá thấp đến cao</option><option value="price-desc">Giá cao đến thấp</option><option value="title">Tên A–Z</option></select></label></div>
      @if (error()) { <div class="alert error" role="alert">{{ error() }} <button class="text-button" (click)="load()">Thử lại</button></div> }
      @if (loading()) { <div class="empty-state" role="status">Đang tải bộ sưu tập…</div> }
      @else if (!items().length && !error()) { <div class="panel empty-state"><h2>Chưa có sản phẩm phù hợp</h2><p>Thử đổi từ khóa hoặc khoảng giá.</p><button class="button secondary" (click)="reset()">Xem tất cả</button></div> }
      @else { <div class="product-grid">@for (p of items(); track p.productId) { <article class="product-card">
        <button type="button" class="cover" [attr.data-category]="p.category" (click)="open(p)" [attr.aria-label]="'Xem chi tiết '+p.title"><small>{{ p.category }}</small><span>{{ p.title }}</span><i>AIMS COLLECTION</i></button>
        <div class="card-body"><span class="category-tag">{{ labels[p.category] }}</span><h2><button type="button" class="title-button" (click)="open(p)">{{ p.title }}</button></h2><strong class="price">{{ p.currentPrice | vnd }}</strong><small class="stock" [class.out]="p.stockQuantity === 0">{{ p.stockQuantity ? 'Còn '+p.stockQuantity+' sản phẩm' : 'Hết hàng' }}</small><button type="button" class="button secondary full" [disabled]="busy() || p.stockQuantity === 0 || p.status !== 'AVAILABLE'" (click)="add(p)" [attr.aria-label]="'Thêm '+p.title+' vào giỏ'">{{ p.stockQuantity ? 'Thêm vào giỏ' : 'Hết hàng' }}</button></div>
      </article> }</div> }
      @if (total() > 20) { <nav class="pagination" aria-label="Phân trang"><button class="button secondary" [disabled]="page() === 1 || loading()" (click)="changePage(-1)">Trang trước</button><span>Trang {{ page() }} / {{ pages() }}</span><button class="button secondary" [disabled]="page() >= pages() || loading()" (click)="changePage(1)">Trang sau</button></nav> }
    </section>
  </div>
  <dialog #details aria-labelledby="product-title" (close)="selected.set(null)" (click)="closeOutside($event)">
    @if (selected(); as p) { <div class="dialog-heading"><h2 id="product-title">{{ p.title }}</h2><button class="icon-button" type="button" aria-label="Đóng chi tiết" (click)="details.close()">×</button></div><div class="detail-layout"><div class="cover detail-cover" [attr.data-category]="p.category"><small>{{ p.category }}</small><span>{{ p.title }}</span><i>AIMS COLLECTION</i></div><div><strong class="detail-price">{{ p.currentPrice | vnd }}</strong><p>{{ p.description }}</p><dl class="details-list"><dt>Loại media</dt><dd>{{ labels[p.category] }}</dd><dt>Khối lượng</dt><dd>{{ p.weight }} kg</dd><dt>Mã sản phẩm</dt><dd>{{ p.barcode }}</dd>@if (p.authors?.length) { <dt>Tác giả</dt><dd>{{ p.authors?.join(', ') }}</dd> }@if (p.artists?.length) { <dt>Nghệ sĩ</dt><dd>{{ p.artists?.join(', ') }}</dd> }@for (entry of detailEntries(p); track entry[0]) { <dt>{{ detailLabels[entry[0]] || entry[0] }}</dt><dd>{{ entry[1] }}</dd> }</dl><div class="detail-actions"><label>Số lượng <input type="number" min="1" [max]="p.stockQuantity" [(ngModel)]="quantity" [disabled]="!p.stockQuantity"></label><button class="button" [disabled]="busy() || !p.stockQuantity" (click)="add(p, quantity)">Thêm vào giỏ</button><a routerLink="/cart" class="button secondary" (click)="details.close()">Xem giỏ hàng</a></div></div></div> }
  </dialog>` })
export class CatalogPage {
  readonly api = inject(Api);
  @ViewChild('details', { static: true }) dialog!: ElementRef<HTMLDialogElement>;
  readonly items = signal<Product[]>([]); readonly selected = signal<Product | null>(null);
  readonly loading = signal(true); readonly busy = signal(false); readonly error = signal(''); readonly total = signal(0); readonly page = signal(1);
  q = ''; category = ''; price = ''; sort = 'random'; quantity = 1;
  private revision = 0;
  private readonly sample = sessionStorage.getItem('aims_sample') ?? crypto.randomUUID();
  readonly labels: Record<string, string> = { BOOK: 'Sách', CD: 'CD', DVD: 'DVD', NEWSPAPER: 'Báo chí' };
  readonly detailLabels: Record<string, string> = { coverType: 'Loại bìa', publisher: 'Nhà xuất bản', publicationDate: 'Ngày xuất bản', numberOfPages: 'Số trang', language: 'Ngôn ngữ', genre: 'Thể loại', recordLabel: 'Hãng thu âm', releaseDate: 'Ngày phát hành', director: 'Đạo diễn', runtime: 'Thời lượng (phút)', studio: 'Hãng phim', subtitles: 'Phụ đề', discType: 'Loại đĩa', editorInChief: 'Tổng biên tập', issueNumber: 'Số kỳ', publicationFrequency: 'Tần suất' };
  constructor() { sessionStorage.setItem('aims_sample', this.sample); void this.load(); }
  pages() { return Math.ceil(this.total() / 20); }
  detailEntries(product: Product) {
    const details = Object.entries(product.details ?? {}).filter(([key, value]) => key !== 'productId' && value !== null && value !== '');
    return [...details.map(([key, value]) => [key, typeof value === 'string' && /^\d{4}-\d\d-\d\d/.test(value) ? value.slice(8, 10) + '/' + value.slice(5, 7) + '/' + value.slice(0, 4) : value] as const),
      ['Giá trị gốc (chưa VAT)', new Intl.NumberFormat('en-US').format(product.originalValue) + ' VND'],
      ['Kích thước (cm)', `${product.height} × ${product.width} × ${product.length}`],
      ...(product.tracks?.length ? [['Danh sách track', product.tracks.map(t => `${t.title} (${t.length} giây)`).join('; ')]] : []),
      ...(product.sections?.length ? [['Mục báo', product.sections.join(', ')]] : [])];
  }
  async load() {
    const revision = ++this.revision; this.loading.set(true); this.error.set('');
    const query: Record<string, string | number> = { page: this.page(), sort: this.sort, sample: this.sample };
    if (this.q.trim()) query['q'] = this.q.trim(); if (this.category) query['category'] = this.category;
    if (this.price) { const [min, max] = this.price.split(':'); if (min) query['minPrice'] = Number(min); if (max) query['maxPrice'] = Number(max); }
    try { const data = await this.api.catalog(query); if (revision === this.revision) { this.items.set(data.items); this.total.set(data.total); } }
    catch (error) { if (revision === this.revision) this.error.set(message(error)); }
    finally { if (revision === this.revision) this.loading.set(false); }
  }
  apply() { this.page.set(1); void this.load(); }
  reset() { this.q = ''; this.category = ''; this.price = ''; this.sort = 'random'; this.apply(); }
  changePage(delta: number) { this.page.update(value => value + delta); void this.load(); }
  async open(product: Product) { try { this.selected.set(await this.api.details(product.productId)); this.quantity = 1; setTimeout(() => this.dialog.nativeElement.showModal()); } catch (error) { this.api.setNotice(message(error)); } }
  closeOutside(event: MouseEvent) { if (event.target === this.dialog.nativeElement) this.dialog.nativeElement.close(); }
  async add(product: Product, quantity = 1) { this.busy.set(true); try { await this.api.add(product.productId, Number(quantity)); this.api.setNotice('Đã thêm '+product.title+' vào giỏ hàng.'); } catch (error) { this.api.setNotice(message(error)); } finally { this.busy.set(false); } }
}
