import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { MediaProduct, Page, ProductHistory, ProductInput, StockAdjustment } from '../../core/models';

/**
 * Proxy phía client của ProductManagementController (UC11 CRUD, UC12 Adjust Stock, UC13 Product History).
 * Lab 11 - Cohesion Communicational (cùng dữ liệu sản phẩm); Coupling Data.
 */
@Injectable({ providedIn: 'root' })
export class ProductManagementClient {
  private readonly http = inject(HttpClient);
  listProducts(page: number, q = '') { return firstValueFrom(this.http.get<Page<MediaProduct>>('/api/staff/products', { params: { page, q } })); }
  getProduct(productId: number) { return firstValueFrom(this.http.get<MediaProduct>(`/api/staff/products/${productId}`)); }
  addProduct(input: ProductInput) { return firstValueFrom(this.http.post<{ productId: number }>('/api/staff/products', input)); }
  updateProduct(productId: number, input: ProductInput) { return firstValueFrom(this.http.put<{ productId: number }>(`/api/staff/products/${productId}`, input)); }
  removeProducts(ids: number[]) { return firstValueFrom(this.http.delete<{ deleted: number[]; deactivated: number[] }>('/api/staff/products', { body: { ids } })); }
  reactivateProduct(productId: number) { return firstValueFrom(this.http.post<{ productId: number; status: string }>(`/api/staff/products/${productId}/reactivate`, {})); }
  adjustStock(productId: number, change: number, reason: string) {
    return firstValueFrom(this.http.patch<{ productId: number; stockQuantity: number }>(`/api/staff/products/${productId}/stock`, { change, reason }));
  }
  listStockAdjustments(productId: number) { return firstValueFrom(this.http.get<StockAdjustment[]>(`/api/staff/products/${productId}/stock-adjustments`)); }
  getProductHistory(productId: number) { return firstValueFrom(this.http.get<ProductHistory[]>(`/api/staff/products/${productId}/history`)); }
}
