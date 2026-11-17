import { Injectable, inject, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
export interface Product { productId: number; title: string; category: string; description: string; currentPrice: number; originalValue: number; stockQuantity: number; status: string; height: number; width: number; length: number; weight: number; barcode: string; authors?: string[]; artists?: string[]; sections?: string[]; details?: Record<string, string | number | null>; tracks?: { title: string; length: number }[] }
export interface CartLine extends Product { quantity: number; lineAmount: number; unitPriceExVAT: number; available: boolean; availableStockQuantity: number }
export interface CartData { items: CartLine[]; subtotalExVAT: number; totalQuantity: number; hasStockIssue: boolean }
export interface Delivery { receiverName: string; phoneNumber: string; province: string; address: string; email: string; shippingInstructions: string }
export interface Totals { subtotalExVAT: number; vatAmount: number; subtotalIncVAT: number; baseDeliveryFee: number; shippingPromotion: number; deliveryFee: number; totalAmount: number; weight: number }
export interface Invoice { invoiceId: number; status: string; finalizationState: string; delivery: Delivery; totals: Totals; items: { title: string; productId: number; quantity: number; unitPriceExVAT: number; lineAmount: number }[] }
export type Gateway = 'VIETQR' | 'PAYPAL';
export interface PaymentMethods { vietqr: { enabled: boolean; state: string }; paypal: { enabled: boolean; state: string }; sandboxTestCallback: boolean }
export interface PaymentAttempt { state: string; paymentReference: string; gateway: Gateway; providerOrderId?: string; approvalUrl?: string; qrCode?: string; content?: string; bankAccount?: string; amountVnd: number; providerAmount: string; currency: string; quoteSource: string; vndPerUnit: string; quotedAt: string }
export interface PaymentStatus { state: string; invoiceStatus: string; finalizationState: string; attempt: PaymentAttempt | null; transaction: { providerTransactionId: string; content: string; transactionDateTime: string } | null; order: { orderId: number; status: string } | null; emailState: string }
export interface StaffUser { userId: number; email: string; roleName: 'ADMIN' | 'PRODUCT_MANAGER' }
export function message(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    const detail = error.error?.message;
    if (Array.isArray(detail)) return detail.join(' ');
    if (typeof detail === 'string') return detail;
    if (error.status === 0 || error.status >= 500) return 'Chưa kết nối được dịch vụ. Vui lòng thử lại sau.';
  }
  return 'Không thể hoàn tất thao tác. Vui lòng thử lại.';
}
@Injectable({ providedIn: 'root' })
export class Api {
  private readonly http = inject(HttpClient);
  private session: Promise<unknown> | undefined;
  readonly cart = signal<CartData>({ items: [], subtotalExVAT: 0, totalQuantity: 0, hasStockIssue: false });
  readonly notice = signal('');
  draft: Partial<Delivery> = {};
  private async ready() {
    if (!this.session) this.session = firstValueFrom(this.http.post('/api/session', {})).catch(error => { this.session = undefined; throw error; });
    await this.session;
  }
  catalog(query: Record<string, string | number>) { return firstValueFrom(this.http.get<{ items: Product[]; total: number; page: number; pageSize: number }>('/api/products', { params: new HttpParams({ fromObject: query }) })); }
  details(id: number) { return firstValueFrom(this.http.get<Product>('/api/products/' + id)); }
  async refreshCart() { await this.ready(); const cart = await firstValueFrom(this.http.get<CartData>('/api/cart')); this.cart.set(cart); return cart; }
  async add(id: number, quantity = 1) { await this.ready(); const cart = await firstValueFrom(this.http.post<CartData>('/api/cart/items', { productId: id, quantity })); this.cart.set(cart); }
  async update(id: number, quantity: number) { await this.ready(); this.cart.set(await firstValueFrom(this.http.patch<CartData>('/api/cart/items/' + id, { quantity }))); }
  async remove(id: number) { await this.ready(); this.cart.set(await firstValueFrom(this.http.delete<CartData>('/api/cart/items/' + id))); }
  async quote(delivery: Delivery) { await this.ready(); return firstValueFrom(this.http.post<Totals>('/api/checkout/quote', delivery)); }
  async createInvoice(delivery: Delivery, key: string) { await this.ready(); return firstValueFrom(this.http.post<Invoice>('/api/checkout/invoices', delivery, { headers: { 'Idempotency-Key': key } })); }
  async invoice(id: number) { await this.ready(); return firstValueFrom(this.http.get<Invoice>('/api/checkout/invoices/' + id)); }
  locations() { return firstValueFrom(this.http.get<string[]>('/api/delivery-locations')); }
  methods() { return firstValueFrom(this.http.get<PaymentMethods>('/api/payments/methods')); }
  async initiatePayment(id: number, gateway: Gateway) { await this.ready(); return firstValueFrom(this.http.post<PaymentAttempt>(`/api/payments/invoices/${id}/initiate`, { gateway })); }
  async paymentStatus(id: number) { await this.ready(); return firstValueFrom(this.http.get<PaymentStatus>(`/api/payments/invoices/${id}/status`)); }
  async capturePayment(id: number, providerOrderId: string, state: string) { await this.ready(); return firstValueFrom(this.http.post<PaymentStatus>(`/api/payments/invoices/${id}/paypal/capture`, { providerOrderId, state })); }
  async testVietQR(id: number) { await this.ready(); return firstValueFrom(this.http.post(`/api/payments/invoices/${id}/vietqr/test-callback`, {})); }
  staff<T>(method: string, path: string, body?: unknown) { return firstValueFrom(this.http.request<T>(method, '/api/' + path, { body })); }
}
