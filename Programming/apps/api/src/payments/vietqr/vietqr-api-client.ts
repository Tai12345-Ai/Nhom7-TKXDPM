import { HttpTransport, JSON_EMPTY_BODY, PaymentHttpClient } from '../http-client';

export const VIETQR_SANDBOX_BASE_URL = 'https://dev.vietqr.org';
/** Wire format of POST /vqr/api/qr/generate-customer (VietQR official API). */
export interface VietQRGenerateRequest {
  bankCode: string; bankAccount: string; userBankName: string; content: string; amount: number; orderId: string; qrType: 0; transType: 'C';
}
/** Wire format of POST /vqr/bank/api/test/transaction-callback (sandbox only). */
export interface VietQRTestCallbackRequest { bankAccount: string; content: string; amount: number; transType: 'C'; bankCode: string }

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. Mỗi operation nhận đúng body của một endpoint VietQR.
 * - External. Endpoint chính thức token_generate, generate-customer, test/transaction-callback.
 *
 * Cohesion - Functional. Chỉ gửi yêu cầu HTTP tới VietQR (không kiểm tra/ánh xạ nghiệp vụ). Trước đây
 * PaymentController tự dựng PaymentHttpClient và đọc process.env để gọi test-callback.
 */
export class VietQRApiClient {
  private readonly http: PaymentHttpClient;
  constructor(credentials: { username: string; password: string; apiBaseUrl?: string }, transport: HttpTransport) {
    const baseUrl = (credentials.apiBaseUrl || VIETQR_SANDBOX_BASE_URL).replace(/\/+$/, '');
    this.http = new PaymentHttpClient({ baseUrl, tokenPath: '/vqr/api/token_generate', username: credentials.username, password: credentials.password, tokenFormat: JSON_EMPTY_BODY }, transport);
  }
  obtainAccessToken() { return this.http.obtainAccessToken(); }
  generate(request: VietQRGenerateRequest): Promise<any> { return this.http.request('/vqr/api/qr/generate-customer', { body: request }); }
  triggerTestCallback(request: VietQRTestCallbackRequest): Promise<any> { return this.http.request('/vqr/bank/api/test/transaction-callback', { body: request }); }
}
