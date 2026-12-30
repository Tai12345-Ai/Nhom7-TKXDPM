import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { DeliveryInfo, Invoice, InvoiceTotals } from '../../core/models';
import { CustomerSessionService } from './customer-session.service';

/**
 * Proxy phía client của PlaceOrderController (UC08).
 *
 * Lab 11 - Cohesion Sequential (giống control class): báo phí → lập hóa đơn → đọc hóa đơn.
 * Lab 11 - Coupling Data: chỉ trao đổi DeliveryInfo, idempotency key và invoiceId.
 */
@Injectable({ providedIn: 'root' })
export class PlaceOrderClient {
  private readonly http = inject(HttpClient);
  private readonly session = inject(CustomerSessionService);
  private locationsCache: Promise<string[]> | undefined;

  /** Danh sách tỉnh/thành được hỗ trợ giao hàng (cache trong phiên trình duyệt). */
  deliveryLocations(): Promise<string[]> {
    this.locationsCache ??= firstValueFrom(this.http.get<string[]>('/api/delivery-locations')).catch(error => {
      this.locationsCache = undefined;
      throw error;
    });
    return this.locationsCache;
  }

  async calculateDeliveryFee(info: DeliveryInfo): Promise<InvoiceTotals> {
    await this.session.ensure();
    return firstValueFrom(this.http.post<InvoiceTotals>('/api/checkout/quote', info));
  }

  /** Phí giao hàng chỉ phụ thuộc giỏ hàng và tỉnh nhận nên báo được ngay khi khách chọn tỉnh. */
  async deliveryFeeFor(province: string): Promise<InvoiceTotals> {
    await this.session.ensure();
    return firstValueFrom(this.http.get<InvoiceTotals>('/api/checkout/delivery-fee', { params: { province } }));
  }

  /** Idempotent theo key: bấm lại hoặc mạng chập chờn không tạo hai hóa đơn. */
  async prepareInvoice(info: DeliveryInfo, idempotencyKey: string): Promise<Invoice> {
    await this.session.ensure();
    return firstValueFrom(this.http.post<Invoice>('/api/checkout/invoices', info, { headers: { 'Idempotency-Key': idempotencyKey } }));
  }

  async getInvoice(invoiceId: number): Promise<Invoice> {
    await this.session.ensure();
    return firstValueFrom(this.http.get<Invoice>(`/api/checkout/invoices/${invoiceId}`));
  }
}
