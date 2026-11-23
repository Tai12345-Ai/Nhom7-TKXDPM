import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Api, message } from './api';
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Stamp. Chỉ dùng totalQuantity từ CartData của Api.
 * - Data. Đọc notice, đề nghị Api.refreshCart và gửi chuỗi cho Api.setNotice. message chuyển lỗi
 *   thành văn bản.
 * - External. Dùng template Angular, RouterOutlet và RouterLink.
 *
 * Cohesion - Functional. Dựng khung giao diện chung, hiển thị badge giỏ và thông báo ứng dụng.
 */
@Component({ selector: 'aims-root', standalone: true, imports: [RouterLink, RouterLinkActive, RouterOutlet], template: `
  <header class="site-header"><div class="header-inner">
    <a routerLink="/" class="brand" aria-label="AIMS trang chủ"><span class="brand-mark">A</span><span><strong>AIMS</strong><small>Internet Media Store</small></span></a>
    <nav aria-label="Điều hướng chính"><a routerLink="/" routerLinkActive="active" [routerLinkActiveOptions]="{exact:true}">Sản phẩm</a><a routerLink="/cart" routerLinkActive="active">Giỏ hàng <span class="cart-badge">{{ api.cart().totalQuantity }}</span></a></nav>
  </div></header>
  @if (api.notice()) { <div class="toast" role="status">{{ api.notice() }}<button type="button" (click)="api.setNotice('')" aria-label="Đóng thông báo">×</button></div> }
  <main class="container"><router-outlet /></main>
  <footer class="site-footer">AIMS · Sách, âm nhạc, điện ảnh và báo chí. <a routerLink="/staff">Nhân viên</a></footer>` })
export class AppComponent {
  readonly api = inject(Api);
  constructor() { void this.api.refreshCart().catch(error => this.api.setNotice(message(error))); }
}
