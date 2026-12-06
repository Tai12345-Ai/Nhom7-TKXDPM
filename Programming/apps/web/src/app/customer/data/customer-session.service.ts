import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

/**
 * Đảm bảo khách có phiên mua hàng ẩn danh (cookie) trước khi gọi CartApi/CheckoutApi/PaymentApi.
 * Khách không cần đăng nhập (ScreenStandardization §1).
 *
 * Lab 11 - Cohesion Functional: chỉ một trách nhiệm là chuẩn bị phiên.
 * Lab 11 - Coupling Data: các client gọi ensure() và không biết chi tiết cookie.
 */
@Injectable({ providedIn: 'root' })
export class CustomerSessionService {
  private readonly http = inject(HttpClient);
  private pending: Promise<unknown> | undefined;

  ensure(): Promise<unknown> {
    this.pending ??= firstValueFrom(this.http.post('/api/session', {})).catch(error => {
      this.pending = undefined;
      throw error;
    });
    return this.pending;
  }
}
