import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { OrderDetails, OrderStatus, OrderSummary, Page } from '../../core/models';

/**
 * Proxy phía client của PendingOrderController (UC14–UC17; UC18 hoàn tiền được kích hoạt khi từ chối đơn PayPal).
 * Lab 11 - Coupling Data: approveOrder/rejectOrder là hai operation riêng (không truyền cờ quyết định).
 */
@Injectable({ providedIn: 'root' })
export class PendingOrderClient {
  private readonly http = inject(HttpClient);
  listOrders(page: number, status: OrderStatus | 'ALL') { return firstValueFrom(this.http.get<Page<OrderSummary>>('/api/staff/orders', { params: { page, status } })); }
  viewOrderDetails(orderId: number) { return firstValueFrom(this.http.get<OrderDetails>(`/api/staff/orders/${orderId}`)); }
  approveOrder(orderId: number) { return firstValueFrom(this.http.post<{ orderId: number; status: string }>(`/api/staff/orders/${orderId}/approve`, {})); }
  rejectOrder(orderId: number, reason: string) { return firstValueFrom(this.http.post<{ orderId: number; status: string }>(`/api/staff/orders/${orderId}/reject`, { reason })); }
  retryRefund(orderId: number) { return firstValueFrom(this.http.post<{ orderId: number; status: string }>(`/api/staff/orders/${orderId}/retry-refund`, {})); }
}
