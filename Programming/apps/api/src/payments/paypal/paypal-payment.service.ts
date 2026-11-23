import { HttpTransport, PaymentHttpClient } from '../http-client';
import { InvalidPaymentException, PaymentConfigurationException, PaymentOutcomeUnknownException, PaymentPendingException, UnsupportedCurrencyException } from '../payment.exceptions';
import { CardPaymentRequest, ICardPayment, ProviderAmount, VerifiedPayment } from '../payment.types';

export interface PayPalConfig { clientId: string; clientSecret: string; merchantId: string; returnUrl: string; cancelUrl: string }
const identifier = (value: string) => typeof value === 'string' && /^[A-Za-z0-9_-]{1,108}$/.test(value);
function validateAmount(amount: ProviderAmount) {
  if (amount?.currency !== 'USD') throw new UnsupportedCurrencyException();
  if (typeof amount.value !== 'string' || !/^(0|[1-9]\d{0,11})\.\d{2}$/.test(amount.value) || Number(amount.value) <= 0) throw new InvalidPaymentException();
}
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Control. formToken=true chọn form OAuth. Các lệnh GET/POST chọn HTTP method trong
 *   PaymentHttpClient.
 * - Stamp. capturePayment/readPayment nhận expected kiểu CardPaymentRequest nhưng chỉ so
 *   paymentReference và amount. requestId của lệnh capture truyền riêng.
 * - Data. createPayment dùng CardPaymentRequest. Refund/readRefund nhận captureId hoặc refundId và
 *   ProviderAmount theo từng hợp đồng.
 * - External. Phụ thuộc contract OAuth, order, capture và refund của PayPal sandbox. Outcome trả về
 *   qua VerifiedPayment hoặc kết quả refund.
 * - DI / phụ thuộc kiểu. Dựng PaymentHttpClient từ PayPalConfig và HttpTransport. Dùng lỗi
 *   InvalidPaymentException, PaymentConfigurationException, PaymentOutcomeUnknownException,
 *   PaymentPendingException và UnsupportedCurrencyException.
 *
 * Cohesion - Functional. Triển khai các thao tác PayPal thuộc ICardPayment, tất cả dùng chung
 * client và kiểm tra định danh, số tiền, merchant.
 */
export class PayPalPaymentService implements ICardPayment {
  private readonly client: PaymentHttpClient;
  constructor(private readonly config: PayPalConfig, transport: HttpTransport) {
    this.client = new PaymentHttpClient({ baseUrl: 'https://api-m.sandbox.paypal.com', tokenPath: '/v1/oauth2/token', username: config.clientId, password: config.clientSecret, formToken: true }, transport);
  }
  async createPayment(request: CardPaymentRequest) {
    validateAmount(request.amount);
    if (!identifier(request.paymentReference) || !identifier(request.requestId) || !request.returnState) throw new InvalidPaymentException();
    if (!this.config.merchantId) throw new PaymentConfigurationException();
    const returnUrl = new URL(this.config.returnUrl); returnUrl.searchParams.set('state', request.returnState);
    if (request.invoiceId !== undefined) returnUrl.searchParams.set('invoiceId', String(request.invoiceId));
    const data = await this.client.request('/v2/checkout/orders', {
      intent: 'CAPTURE', purchase_units: [{ reference_id: request.paymentReference,
        payee: { merchant_id: this.config.merchantId }, amount: { currency_code: request.amount.currency, value: request.amount.value } }],
      payment_source: { paypal: { experience_context: {
        return_url: returnUrl.toString(), cancel_url: this.config.cancelUrl, user_action: 'PAY_NOW', shipping_preference: 'NO_SHIPPING',
      } } },
    }, request.requestId);
    const approval = data?.links?.find((link: any) => link.rel === 'payer-action' || link.rel === 'approve')?.href;
    if (!identifier(data?.id) || typeof approval !== 'string') throw new InvalidPaymentException();
    const url = new URL(approval);
    if (url.protocol !== 'https:' || url.hostname !== 'www.sandbox.paypal.com') throw new InvalidPaymentException();
    return { state: 'PENDING' as const, providerOrderId: data.id as string, approvalUrl: approval };
  }
  async capturePayment(orderId: string, expected: CardPaymentRequest, requestId: string): Promise<VerifiedPayment> {
    validateAmount(expected.amount);
    if (!identifier(orderId) || !identifier(requestId)) throw new InvalidPaymentException();
    const data = await this.client.request(`/v2/checkout/orders/${orderId}/capture`, {}, requestId);
    return this.verifyCapture(data, orderId, expected);
  }
  async readPayment(orderId: string, expected: CardPaymentRequest): Promise<VerifiedPayment> {
    if (!identifier(orderId)) throw new InvalidPaymentException();
    const data = await this.client.request(`/v2/checkout/orders/${orderId}`, undefined, undefined, 'GET');
    return this.verifyCapture(data, orderId, expected);
  }
  private verifyCapture(data: any, orderId: string, expected: CardPaymentRequest): VerifiedPayment {
    const units = data?.purchase_units;
    const unverified = () => new PaymentOutcomeUnknownException({ providerOrderId: data?.id, expectedOrderId: orderId, paymentReference: expected.paymentReference,
      captures: Array.isArray(units) ? units.slice(0, 10).flatMap((u: any) => (u.payments?.captures ?? []).slice(0, 10).map((c: any) => ({ captureId: c.id, status: c.status, amount: c.amount, merchantId: u.payee?.merchant_id }))) : [] });
    if (data?.id !== orderId || !Array.isArray(units) || units.length !== 1) throw unverified();
    const unit = units[0], captures = unit.payments?.captures;
    if (unit.reference_id !== expected.paymentReference || unit.payee?.merchant_id !== this.config.merchantId || !Array.isArray(captures) || captures.length !== 1) throw unverified();
    const capture = captures[0];
    if (capture.status === 'PENDING') throw new PaymentPendingException();
    if (data.status !== 'COMPLETED' || capture.status !== 'COMPLETED' || !identifier(capture.id) || capture.amount?.currency_code !== expected.amount.currency || capture.amount?.value !== expected.amount.value || !Number.isFinite(Date.parse(capture.create_time))) throw unverified();
    return { gateway: 'PAYPAL', paymentReference: expected.paymentReference, providerOrderId: orderId,
      providerTransactionId: capture.id, captureId: capture.id, amount: capture.amount.value,
      currency: 'USD', content: expected.paymentReference, transactionDateTime: capture.create_time };
  }
  async refundPayment(captureId: string, amount: ProviderAmount, requestId: string) {
    validateAmount(amount);
    if (!identifier(captureId) || !identifier(requestId)) throw new InvalidPaymentException();
    // Omitting amount requests a full refund of the original capture; never use the order ID here.
    const data = await this.client.request(`/v2/payments/captures/${captureId}/refund`, {}, requestId);
    return this.verifyRefund(data, amount);
  }
  async readRefundPayment(refundId: string, amount: ProviderAmount) {
    validateAmount(amount);
    if (!identifier(refundId)) throw new InvalidPaymentException();
    const data = await this.client.request(`/v2/payments/refunds/${refundId}`, undefined, undefined, 'GET');
    if (data?.id !== refundId) throw new PaymentOutcomeUnknownException();
    return this.verifyRefund(data, amount);
  }
  private verifyRefund(data: any, amount: ProviderAmount) {
    if (!identifier(data?.id) || data.amount?.currency_code !== amount.currency || data.amount?.value !== amount.value || !['COMPLETED', 'PENDING'].includes(data.status)) throw new PaymentOutcomeUnknownException();
    return { providerRefundId: data.id as string, state: data.status === 'COMPLETED' ? 'SUCCESS' as const : 'PENDING' as const };
  }
}
