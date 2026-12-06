import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { CatalogCriteria, MediaProduct, Page } from '../../core/models';

/**
 * Proxy phía client của ProductCatalogController (UC01–UC04).
 *
 * Lab 11 - Cohesion Functional: chỉ đọc danh mục sản phẩm.
 * Lab 11 - Coupling Data: nhận tiêu chí/ID, trả MediaProduct. Không giữ trạng thái giao diện.
 */
@Injectable({ providedIn: 'root' })
export class ProductCatalogClient {
  private readonly http = inject(HttpClient);

  /** searchProducts(keyword) + filterProducts(category, minPrice, maxPrice) trong cùng một truy vấn có phân trang. */
  searchProducts(criteria: CatalogCriteria): Promise<Page<MediaProduct>> {
    let params = new HttpParams().set('sort', criteria.sort).set('page', criteria.page).set('sample', criteria.sample);
    if (criteria.q?.trim()) params = params.set('q', criteria.q.trim());
    if (criteria.category) params = params.set('category', criteria.category);
    if (criteria.minPrice !== undefined) params = params.set('minPrice', criteria.minPrice);
    if (criteria.maxPrice !== undefined) params = params.set('maxPrice', criteria.maxPrice);
    return firstValueFrom(this.http.get<Page<MediaProduct>>('/api/products', { params }));
  }

  getProductDetails(productId: number): Promise<MediaProduct> {
    return firstValueFrom(this.http.get<MediaProduct>(`/api/products/${productId}`));
  }
}
