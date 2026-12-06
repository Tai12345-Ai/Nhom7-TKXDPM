import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, firstValueFrom } from 'rxjs';
import { Cart } from '../../core/models';
import { CustomerSessionService } from './customer-session.service';

const EMPTY_CART: Cart = { items: [], subtotalExVAT: 0, totalQuantity: 0, hasStockIssue: false };

/**
 * Proxy phía client của CartController (UC05–UC07) và là nguồn sự thật duy nhất của giỏ trên giao diện.
 *
 * Lab 11 - Cohesion Communicational: mọi operation cùng làm việc trên một giỏ hàng.
 * Lab 11 - Coupling Data: addItem/updateQuantity/removeItem nhận productId, quantity như class design;
 *   màn hình chỉ đọc signal chỉ-đọc `cart`/`totalQuantity` (không sửa trạng thái trực tiếp).
 */
@Injectable({ providedIn: 'root' })
export class CartStore {
  private readonly http = inject(HttpClient);
  private readonly session = inject(CustomerSessionService);
  private readonly state = signal<Cart>(EMPTY_CART);
  private readonly loadedState = signal(false);

  readonly cart = this.state.asReadonly();
  readonly loaded = this.loadedState.asReadonly();
  readonly totalQuantity = computed(() => this.state().totalQuantity);
  readonly isEmpty = computed(() => this.state().items.length === 0);

  async refresh(): Promise<Cart> {
    await this.session.ensure();
    return this.apply(this.http.get<Cart>('/api/cart'));
  }

  async addItem(productId: number, quantity: number): Promise<Cart> {
    await this.session.ensure();
    return this.apply(this.http.post<Cart>('/api/cart/items', { productId, quantity }));
  }

  async updateQuantity(productId: number, quantity: number): Promise<Cart> {
    await this.session.ensure();
    return this.apply(this.http.patch<Cart>(`/api/cart/items/${productId}`, { quantity }));
  }

  async removeItem(productId: number): Promise<Cart> {
    await this.session.ensure();
    return this.apply(this.http.delete<Cart>(`/api/cart/items/${productId}`));
  }

  private async apply(request: Observable<Cart>): Promise<Cart> {
    const cart = await firstValueFrom(request);
    this.state.set(cart);
    this.loadedState.set(true);
    return cart;
  }
}
