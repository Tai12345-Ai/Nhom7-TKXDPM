import { HttpTransport } from '../http-client';
import { InvalidPaymentException, PaymentConfigurationException, PaymentDeclinedException, PaymentOutcomeUnknownException } from '../payment.exceptions';
import { CardPaymentRequest, CardPaymentSession, IPaymentCard, ProviderAmount, RefundResult, VerifiedPayment } from '../payment.types';
import { createPayPalHttpClient, PayPalOrdersClient, PayPalPaymentsClient } from './paypal.clients';
import { isPayPalIdentifier, PayPalConfig, PayPalMapper } from './paypal.mapper';
export type { PayPalConfig } from './paypal.mapper';

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. Mỗi operation nhận đúng id, số tiền kỳ vọng và PayPal-Request-Id cần cho bước đó.
 * - DI. Facade của PayPalSubsystem: dùng PayPalOrdersClient, PayPalPaymentsClient (HTTP) và
 *   PayPalMapper (ánh xạ/kiểm chứng). Caller AIMS chỉ biết interface IPaymentCard.
 *
 * Cohesion - Functional. Hiện thực IPaymentCard (createOrder, captureOrder, reconcileOrder,
 * refundCapture, getRefundStatus). Mỗi operation: kiểm tra đầu vào → gọi client → kiểm chứng.
 */
export class PayPalPaymentService implements IPaymentCard {
  private readonly orders: PayPalOrdersClient;
  private readonly payments: PayPalPaymentsClient;
  private readonly mapper: PayPalMapper;
  constructor(private readonly config: PayPalConfig, transport: HttpTransport) {
    const http = createPayPalHttpClient(config, transport);
    this.orders = new PayPalOrdersClient(http);
    this.payments = new PayPalPaymentsClient(http);
    this.mapper = new PayPalMapper(config);
  }
  async createOrder(request: CardPaymentRequest): Promise<CardPaymentSession> {
    this.mapper.validateAmount(request.amount);
    if (!isPayPalIdentifier(request.paymentReference) || !isPayPalIdentifier(request.requestId) || !request.returnState) throw new InvalidPaymentException();
    if (!this.config.merchantId) throw new PaymentConfigurationException();
    return this.mapper.toSession(await this.orders.createOrder(this.mapper.toOrderRequest(request), request.requestId));
  }
  async captureOrder(orderId: string, expected: CardPaymentRequest, requestId: string): Promise<VerifiedPayment> {
    this.mapper.validateAmount(expected.amount);
    if (!isPayPalIdentifier(orderId) || !isPayPalIdentifier(requestId)) throw new InvalidPaymentException();
    return this.mapper.verifyCapture(await this.orders.captureOrder(orderId, requestId), orderId, expected);
  }
  async reconcileOrder(orderId: string, expected: CardPaymentRequest, captureRequestId?: string): Promise<VerifiedPayment> {
    if (!isPayPalIdentifier(orderId)) throw new InvalidPaymentException();
    const order = await this.orders.getOrder(orderId);
    if (order?.status === 'APPROVED' && captureRequestId && isPayPalIdentifier(captureRequestId)) {
      this.mapper.validateAmount(expected.amount);
      return this.mapper.verifyCapture(await this.orders.captureOrder(orderId, captureRequestId), orderId, expected);
    }
    if (order?.status === 'VOIDED') throw new PaymentDeclinedException();
    return this.mapper.verifyCapture(order, orderId, expected);
  }
  async refundCapture(captureId: string, amount: ProviderAmount, requestId: string): Promise<RefundResult> {
    this.mapper.validateAmount(amount);
    if (!isPayPalIdentifier(captureId) || !isPayPalIdentifier(requestId)) throw new InvalidPaymentException();
    return this.mapper.toRefundResult(await this.payments.refundCapture(captureId, requestId), amount);
  }
  async getRefundStatus(refundId: string, amount: ProviderAmount): Promise<RefundResult> {
    this.mapper.validateAmount(amount);
    if (!isPayPalIdentifier(refundId)) throw new InvalidPaymentException();
    const data = await this.payments.getRefund(refundId);
    if (data?.id !== refundId) throw new PaymentOutcomeUnknownException();
    return this.mapper.toRefundResult(data, amount);
  }
}
