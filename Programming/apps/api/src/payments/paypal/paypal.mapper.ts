import { InvalidPaymentException, PaymentDeclinedException, PaymentOutcomeUnknownException, PaymentPendingException, RefundFailedException, UnsupportedCurrencyException } from '../payment.exceptions';
import { CardPaymentRequest, CardPaymentSession, ProviderAmount, RefundResult, VerifiedPayment } from '../payment.types';

export interface PayPalConfig { clientId: string; clientSecret: string; merchantId: string; returnUrl: string; cancelUrl: string; apiBaseUrl?: string; approvalHost?: string; allowInsecureLocalApproval?: boolean }
export const isPayPalIdentifier = (value: string) => typeof value === 'string' && /^[A-Za-z0-9_-]{1,108}$/.test(value);

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling - Data. Nhận hợp đồng AIMS (CardPaymentRequest, ProviderAmount) hoặc phản hồi PayPal cùng
 * giá trị kỳ vọng; trả CardPaymentSession / VerifiedPayment / RefundResult.
 *
 * Cohesion - Functional. Chuyển đổi và kiểm chứng hai chiều với wire format PayPal: chỉ USD, merchant,
 * reference_id, order id, capture COMPLETED đúng số tiền. Bằng chứng không kiểm chứng được luôn là
 * PAYMENT_UNKNOWN, không bao giờ thành công.
 */
export class PayPalMapper {
  constructor(private readonly config: Pick<PayPalConfig, 'merchantId' | 'returnUrl' | 'cancelUrl' | 'approvalHost' | 'allowInsecureLocalApproval'>) {}

  validateAmount(amount: ProviderAmount) {
    if (amount?.currency !== 'USD') throw new UnsupportedCurrencyException();
    if (typeof amount.value !== 'string' || !/^(0|[1-9]\d{0,11})\.\d{2}$/.test(amount.value) || Number(amount.value) <= 0) throw new InvalidPaymentException();
  }

  toOrderRequest(request: CardPaymentRequest) {
    const returnUrl = new URL(this.config.returnUrl); returnUrl.searchParams.set('state', request.returnState);
    // SD PayPalRedirectScreen.handleCancel: cancel also returns to the same invoice so the customer can retry or switch method.
    const cancelUrl = new URL(this.config.cancelUrl); cancelUrl.searchParams.set('cancelled', '1');
    if (request.invoiceId !== undefined) for (const url of [returnUrl, cancelUrl]) url.searchParams.set('invoiceId', String(request.invoiceId));
    return {
      intent: 'CAPTURE', purchase_units: [{ reference_id: request.paymentReference,
        payee: { merchant_id: this.config.merchantId }, amount: { currency_code: request.amount.currency, value: request.amount.value } }],
      payment_source: { paypal: { experience_context: {
        return_url: returnUrl.toString(), cancel_url: cancelUrl.toString(), user_action: 'PAY_NOW', shipping_preference: 'NO_SHIPPING',
      } } },
    };
  }

  toSession(data: any): CardPaymentSession {
    const approval = data?.links?.find((link: any) => link.rel === 'payer-action' || link.rel === 'approve')?.href;
    if (!isPayPalIdentifier(data?.id) || typeof approval !== 'string') throw new InvalidPaymentException();
    let url: URL;
    try { url = new URL(approval); } catch { throw new InvalidPaymentException(); }
    const expectedHost = this.config.approvalHost || 'www.sandbox.paypal.com';
    const isLocalHost = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    const allowedProtocol = url.protocol === 'https:' || (url.protocol === 'http:' && this.config.allowInsecureLocalApproval === true && isLocalHost);
    if (!allowedProtocol || url.hostname !== expectedHost) throw new InvalidPaymentException();
    return { state: 'PENDING', providerOrderId: data.id, approvalUrl: approval };
  }

  verifyCapture(data: any, orderId: string, expected: CardPaymentRequest): VerifiedPayment {
    const units = data?.purchase_units;
    const unverified = () => new PaymentOutcomeUnknownException({ providerOrderId: data?.id, expectedOrderId: orderId, paymentReference: expected.paymentReference,
      captures: Array.isArray(units) ? units.slice(0, 10).flatMap((u: any) => (u.payments?.captures ?? []).slice(0, 10).map((c: any) => ({ captureId: c.id, status: c.status, amount: c.amount, merchantId: u.payee?.merchant_id }))) : [] });
    if (data?.id !== orderId || !Array.isArray(units) || units.length !== 1) throw unverified();
    const unit = units[0], captures = unit.payments?.captures;
    if (unit.reference_id !== expected.paymentReference || unit.payee?.merchant_id !== this.config.merchantId || !Array.isArray(captures) || captures.length !== 1) throw unverified();
    const capture = captures[0];
    if (capture.status === 'PENDING') throw new PaymentPendingException();
    if (capture.status === 'DECLINED' || capture.status === 'FAILED') throw new PaymentDeclinedException();
    if (data.status !== 'COMPLETED' || capture.status !== 'COMPLETED' || !isPayPalIdentifier(capture.id) || capture.amount?.currency_code !== expected.amount.currency || capture.amount?.value !== expected.amount.value || !Number.isFinite(Date.parse(capture.create_time))) throw unverified();
    return { gateway: 'PAYPAL', paymentReference: expected.paymentReference, providerOrderId: orderId,
      providerTransactionId: capture.id, captureId: capture.id, amount: capture.amount.value,
      currency: 'USD', content: expected.paymentReference, transactionDateTime: capture.create_time };
  }

  toRefundResult(data: any, amount: ProviderAmount): RefundResult {
    if (!isPayPalIdentifier(data?.id) || data.amount?.currency_code !== amount.currency || data.amount?.value !== amount.value) throw new PaymentOutcomeUnknownException();
    // PayPal kết luận lệnh hoàn không thành công: tiền chưa trả nên được phép xử lý cách khác.
    if (data.status === 'FAILED' || data.status === 'CANCELLED') throw new RefundFailedException();
    if (data.status !== 'COMPLETED' && data.status !== 'PENDING') throw new PaymentOutcomeUnknownException();
    return { providerRefundId: data.id, state: data.status === 'COMPLETED' ? 'SUCCESS' : 'PENDING' };
  }
}
