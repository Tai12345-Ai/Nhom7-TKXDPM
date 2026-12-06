import { Inject, Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { money } from '../entities/money';
import { AIMSPaymentService, digest, PendingPaymentRequest, ProviderQuote, toPublicAttempt } from './aims-payment.service';
import { usdQuote } from './currency';
import { InvalidPaymentException, PaymentConfigurationException, PaymentDeclinedException, PaymentException, PaymentOutcomeUnknownException } from './payment.exceptions';
import { PAYMENT_CARD, PAYMENT_QR, PAYMENT_SETTINGS, PaymentSettings, VIETQR_SANDBOX_TOOL } from './payment.ports';
import { CardPaymentRequest, CardPaymentSession, IPaymentCard, IPaymentQRCode, IVietQRSandboxTool, QRCode } from './payment.types';

const vndIdentity = (amountVnd: number): ProviderQuote => ({ providerAmount: String(amountVnd), vndPerUnit: '1', source: 'VND_IDENTITY', quotedAt: new Date().toISOString(), expiresAt: null });

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. Mỗi operation nhận sessionId, invoiceId (và providerOrderId, returnState khi xác nhận PayPal).
 * - Đã bỏ control coupling initiate(gateway): generateQRCode và startPayPalPayment là hai operation
 *   riêng như class design. Phần dùng chung initiate nhận hàm gọi cổng và hàm quy đổi tiền (strategy),
 *   không có if/else theo phương thức thanh toán.
 * - DI. Chỉ phụ thuộc interface IPaymentQRCode, IPaymentCard, IVietQRSandboxTool và PaymentSettings;
 *   không biết VietQRPaymentService/PayPalPaymentService hay process.env.
 *
 * Cohesion - Functional. Điều phối đúng use case UC09/UC10 Pay Order: đăng ký attempt → gọi cổng →
 * ghi trạng thái; xác nhận PayPal; tra trạng thái.
 */
@Injectable()
export class PayOrderController {
  constructor(private readonly records: AIMSPaymentService,
    @Inject(PAYMENT_QR) private readonly qr: IPaymentQRCode,
    @Inject(PAYMENT_CARD) private readonly card: IPaymentCard,
    @Inject(VIETQR_SANDBOX_TOOL) private readonly sandbox: IVietQRSandboxTool,
    @Inject(PAYMENT_SETTINGS) private readonly settings: PaymentSettings) {}

  getPaymentMethods() {
    let quoteValid = false;
    try { usdQuote(100000, this.settings.quote); quoteValid = true; } catch { /* unavailable until an explicit valid quote exists */ }
    const { qrEnabled, cardEnabled, sandboxCallbackEnabled } = this.settings;
    return {
      vietqr: { enabled: qrEnabled, state: qrEnabled ? 'CONFIGURED_UNVERIFIED' : 'MISSING_CONFIGURATION' },
      paypal: { enabled: cardEnabled && quoteValid, state: !cardEnabled ? 'MISSING_CONFIGURATION' : quoteValid ? 'CONFIGURED_UNVERIFIED' : 'MISSING_CURRENCY_QUOTE' },
      sandboxTestCallback: sandboxCallbackEnabled,
    };
  }

  /** UC09: create (or reuse) a VietQR attempt and return the QR to display. */
  async generateQRCode(sessionId: string, invoiceId: number) {
    if (!this.settings.qrEnabled) throw new PaymentConfigurationException();
    return this.initiate({ sessionId, invoiceId, gateway: 'VIETQR', merchantAccount: this.settings.bankAccount, currency: 'VND', quote: vndIdentity, returnStateHash: null },
      attempt => this.qr.generateQRCode({ paymentReference: attempt.paymentReference, amountVnd: money(attempt.amountVnd), content: 'AIMS' + attempt.paymentReference }));
  }

  /** UC10: create (or reuse) a PayPal order and return the approval link. */
  async startPayPalPayment(sessionId: string, invoiceId: number) {
    if (!this.settings.cardEnabled) throw new PaymentConfigurationException();
    const returnState = randomBytes(32).toString('hex');
    return this.initiate({ sessionId, invoiceId, gateway: 'PAYPAL', merchantAccount: this.settings.merchantId, currency: 'USD',
      quote: amountVnd => usdQuote(amountVnd, this.settings.quote), returnStateHash: digest(returnState) },
    attempt => this.card.createOrder(this.cardRequest(attempt, returnState)));
  }

  private async initiate(request: PendingPaymentRequest, callProvider: (attempt: any) => Promise<QRCode | CardPaymentSession>) {
    const { attempt, isNew } = await this.records.registerPending(request);
    if (!isNew) return toPublicAttempt(attempt);
    try {
      const saved = await this.records.markPending(request.sessionId, request.invoiceId, attempt.attemptId, await callProvider(attempt));
      if (!saved) throw new PaymentOutcomeUnknownException();
      return toPublicAttempt(saved);
    } catch (error) {
      await this.records.markFailed(request.sessionId, request.invoiceId, attempt.attemptId, error);
      throw error instanceof PaymentException ? error : new PaymentOutcomeUnknownException();
    }
  }

  private cardRequest(attempt: any, returnState = ''): CardPaymentRequest {
    return { paymentReference: attempt.paymentReference, amount: { value: Number(attempt.providerAmount).toFixed(2), currency: 'USD' }, requestId: attempt.createRequestId, returnState, invoiceId: attempt.invoiceId };
  }

  /** UC10 return from PayPal: capture once, or reconcile read-only if a previous capture is uncertain. */
  async confirmPayPalPayment(sessionId: string, invoiceId: number, providerOrderId: string, returnState: string) {
    const { attempt, action } = await this.records.beginCapture(sessionId, invoiceId, providerOrderId, returnState);
    if (action === 'NONE') return this.records.readStatus(invoiceId, sessionId);
    try {
      const expected = this.cardRequest(attempt);
      const verified = action === 'READ'
        ? await this.card.reconcileOrder(providerOrderId, expected, attempt.captureRequestId)
        : await this.card.captureOrder(providerOrderId, expected, attempt.captureRequestId);
      await this.records.recordSuccessIfNew(verified);
      return this.records.readStatus(invoiceId, sessionId);
    } catch (error) {
      const failure = action === 'READ' && !(error instanceof PaymentOutcomeUnknownException) && !(error instanceof PaymentDeclinedException)
        ? new PaymentOutcomeUnknownException()
        : error;
      await this.records.markFailed(sessionId, invoiceId, attempt.attemptId, failure);
      throw failure instanceof PaymentException ? failure : new PaymentOutcomeUnknownException();
    }
  }

  /** Status is always read from AIMS records; SUCCESS is only ever written by verified provider evidence. */
  checkPaymentStatus(sessionId: string, invoiceId: number) { return this.records.readStatus(invoiceId, sessionId); }

  /** SD SimulateSandboxPayment: ask VietQR sandbox to call transactionSync; never finalizes by itself. */
  async simulateSandboxPayment(sessionId: string, invoiceId: number) {
    if (!this.settings.sandboxCallbackEnabled) throw new PaymentConfigurationException();
    const attempt = (await this.records.readStatus(invoiceId, sessionId)).attempt;
    if (!attempt || attempt.gateway !== 'VIETQR' || attempt.state !== 'PENDING') throw new InvalidPaymentException();
    await this.sandbox.simulatePayment({ bankAccount: attempt.bankAccount, content: attempt.content, amountVnd: attempt.amountVnd });
    return { requested: true, state: 'PENDING' };
  }
}
