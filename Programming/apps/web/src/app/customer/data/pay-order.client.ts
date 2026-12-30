import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { PaymentAttempt, PaymentMethods, PaymentStatus } from '../../core/models';
import { CustomerSessionService } from './customer-session.service';

/**
 * Proxy phía client của PayOrderController (UC09 VietQR, UC10 PayPal).
 *
 * Lab 11 - Coupling Data: generateQRCode và startPayPalPayment là hai operation riêng (không truyền cờ
 *   gateway - tránh control coupling, đúng class design).
 * Lab 11 - Cohesion Functional: chỉ gọi API thanh toán của một hóa đơn.
 */
@Injectable({ providedIn: 'root' })
export class PayOrderClient {
  private readonly http = inject(HttpClient);
  private readonly session = inject(CustomerSessionService);

  paymentMethods(): Promise<PaymentMethods> {
    return firstValueFrom(this.http.get<PaymentMethods>('/api/payments/methods'));
  }

  async generateQRCode(invoiceId: number): Promise<PaymentAttempt> {
    await this.session.ensure();
    return firstValueFrom(this.http.post<PaymentAttempt>(`/api/payments/invoices/${invoiceId}/vietqr`, {}));
  }

  async startPayPalPayment(invoiceId: number): Promise<PaymentAttempt> {
    await this.session.ensure();
    return firstValueFrom(this.http.post<PaymentAttempt>(`/api/payments/invoices/${invoiceId}/paypal`, {}));
  }

  async confirmPayPalPayment(invoiceId: number, providerOrderId: string, state: string): Promise<PaymentStatus> {
    await this.session.ensure();
    return firstValueFrom(this.http.post<PaymentStatus>(`/api/payments/invoices/${invoiceId}/paypal/capture`, { providerOrderId, state }));
  }

  async cancelPayPalPayment(invoiceId: number): Promise<{ cancelled: boolean }> {
    await this.session.ensure();
    return firstValueFrom(this.http.post<{ cancelled: boolean }>(`/api/payments/invoices/${invoiceId}/paypal/cancel`, {}));
  }

  /** Khách rời màn hình QR: hủy mã và trả lại hàng đang giữ. */
  async cancelQRPayment(invoiceId: number): Promise<{ cancelled: boolean }> {
    await this.session.ensure();
    return firstValueFrom(this.http.post<{ cancelled: boolean }>(`/api/payments/invoices/${invoiceId}/vietqr/cancel`, {}));
  }

  async checkPaymentStatus(invoiceId: number): Promise<PaymentStatus> {
    await this.session.ensure();
    return firstValueFrom(this.http.get<PaymentStatus>(`/api/payments/invoices/${invoiceId}/status`));
  }

  /** Chỉ dùng trong Sandbox: nhờ VietQR gọi callback; kết quả vẫn phải chờ transaction-sync hợp lệ. */
  async simulateSandboxPayment(invoiceId: number): Promise<void> {
    await this.session.ensure();
    await firstValueFrom(this.http.post(`/api/payments/invoices/${invoiceId}/vietqr/test-callback`, {}));
  }
}

/** Hóa đơn đã có lượt thanh toán mới hơn lượt đang hiện trên màn hình (ví dụ khách chọn PayPal ở tab khác). */
export function isReplaced(shownReference: string | undefined, status: PaymentStatus): boolean {
  return !!shownReference && !!status.attempt && status.attempt.paymentReference !== shownReference;
}

export type PaymentOutcome = 'SUCCESS' | 'NEEDS_REVIEW' | 'FAILED' | 'WAITING' | 'NOT_STARTED';

/**
 * Phân loại trạng thái thanh toán thành kết quả để màn hình điều hướng (PaymentAttemptStateMachine).
 * Thành công chỉ khi hóa đơn PAID *và* đơn hàng đã được tạo (COMPLETED) - S09.
 */
export function classifyPayment(status: PaymentStatus): PaymentOutcome {
  if (status.invoiceStatus === 'PAID') return status.finalizationState === 'NEEDS_REVIEW' ? 'NEEDS_REVIEW' : status.finalizationState === 'COMPLETED' ? 'SUCCESS' : 'WAITING';
  if (!status.attempt || status.attempt.state === 'SUPERSEDED') return 'NOT_STARTED';
  if (status.attempt.state === 'FAILED' || status.attempt.state === 'EXPIRED') return 'FAILED';
  return 'WAITING';
}
