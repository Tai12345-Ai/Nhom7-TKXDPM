import { PaymentDeclinedException, PaymentException, PaymentOutcomeUnknownException } from '../payment.exceptions';
import { FORM_CLIENT_CREDENTIALS, HttpTransport, PaymentHttpClient } from '../http-client';

export const PAYPAL_SANDBOX_BASE_URL = 'https://api-m.sandbox.paypal.com';
/** PayPal idempotency: the same PayPal-Request-Id returns the original result instead of repeating the operation. */
const idempotent = (requestId: string) => ({ 'PayPal-Request-Id': requestId, Prefer: 'return=representation' });

/** Mã lỗi của PayPal ảnh hưởng tới quyết định của AIMS; các mã khác theo quy tắc HTTP chung. */
export function mapPayPalIssue(body: unknown): PaymentException | undefined {
  const issue = (body as { details?: { issue?: string }[] } | null)?.details?.[0]?.issue;
  if (issue === 'INSTRUMENT_DECLINED' || issue === 'TRANSACTION_REFUSED') return new PaymentDeclinedException();
  if (issue === 'ORDER_ALREADY_CAPTURED' || issue === 'CAPTURE_FULLY_REFUNDED') return new PaymentOutcomeUnknownException();
  return undefined;
}

/** Shared OAuth client (role PayPalOAuthClient: POST /v1/oauth2/token, client_credentials). */
export function createPayPalHttpClient(credentials: { clientId: string; clientSecret: string; apiBaseUrl?: string }, transport: HttpTransport) {
  return new PaymentHttpClient({ baseUrl: credentials.apiBaseUrl || PAYPAL_SANDBOX_BASE_URL, tokenPath: '/v1/oauth2/token', username: credentials.clientId, password: credentials.clientSecret, tokenFormat: FORM_CLIENT_CREDENTIALS, mapIssue: mapPayPalIssue }, transport);
}

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling - Data/External. Mỗi operation nhận đúng tham số đường dẫn, body và PayPal-Request-Id của
 * một endpoint Orders v2.
 *
 * Cohesion - Functional. Chỉ gọi Orders v2: create, capture, get.
 */
export class PayPalOrdersClient {
  constructor(private readonly http: PaymentHttpClient) {}
  createOrder(body: unknown, requestId: string) { return this.http.request('/v2/checkout/orders', { body, headers: idempotent(requestId) }); }
  captureOrder(orderId: string, requestId: string) { return this.http.request(`/v2/checkout/orders/${orderId}/capture`, { body: {}, headers: idempotent(requestId) }); }
  getOrder(orderId: string) { return this.http.request(`/v2/checkout/orders/${orderId}`, { method: 'GET' }); }
}

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling - Data/External. Nhận captureId/refundId và PayPal-Request-Id của endpoint Payments v2.
 *
 * Cohesion - Functional. Chỉ gọi Payments v2: refund capture, get refund.
 */
export class PayPalPaymentsClient {
  constructor(private readonly http: PaymentHttpClient) {}
  /** Empty body = full refund of the original capture (never the order ID). */
  refundCapture(captureId: string, requestId: string) { return this.http.request(`/v2/payments/captures/${captureId}/refund`, { body: {}, headers: idempotent(requestId) }); }
  getRefund(refundId: string) { return this.http.request(`/v2/payments/refunds/${refundId}`, { method: 'GET' }); }
}
