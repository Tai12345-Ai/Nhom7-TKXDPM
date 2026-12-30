import { Inject, Injectable } from '@nestjs/common';
import { AIMSPaymentService, toPublicAttempt } from './aims-payment.service';
import { InvalidPaymentException, PaymentConfigurationException, PaymentDeclinedException, PaymentException, PaymentOutcomeUnknownException, PaymentStartFailedException } from './payment.exceptions';
import { PAYMENT_CARD, PAYMENT_SETTINGS, PaymentSettings, VIETQR_SANDBOX_TOOL } from './payment.ports';
import { Gateway, IPaymentCard, IVietQRSandboxTool } from './payment.types';

import { cardRequest, PaymentMethodStrategy } from './payment-method.strategy';
export const PAYMENT_METHOD_STRATEGIES = Symbol('PAYMENT_METHOD_STRATEGIES');
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. Mỗi operation nhận sessionId, invoiceId (và providerOrderId, returnState khi xác nhận PayPal).
 * - generateQRCode và startPayPalPayment là hai operation riêng như class design; phần dùng chung initiate
 *   tra PaymentMethodStrategy theo gateway, không có if/else theo phương thức thanh toán.
 * - DI. Chỉ phụ thuộc interface IPaymentCard, IVietQRSandboxTool, PaymentMethodStrategy và PaymentSettings;
 *   không biết VietQRPaymentService/PayPalPaymentService hay process.env.
 *
 * Cohesion - Functional. Điều phối đúng use case UC09/UC10 Pay Order: đăng ký attempt → gọi cổng →
 * ghi trạng thái; xác nhận PayPal; hủy lượt đang chờ; tra trạng thái.
 */
/**
 * Lab 12 - Design Principles (SOLID) · PIC: Trần Hoài Nam (UC09), Ngô Vũ Minh (UC10), Dương Thanh Minh
 *
 * [SRP] Đạt. Chỉ điều phối use case Pay Order: đăng ký attempt → gọi cổng → ghi trạng thái.
 * [OCP-01] ĐÃ SỬA phần khởi tạo. Mỗi cổng là một PaymentMethodStrategy (VietQRPaymentMethod,
 *   PayPalPaymentMethod); initiate và getPaymentMethods duyệt registry nên thêm cổng không phải sửa hai hàm này.
 *   → Còn lại: bước xác nhận/hủy vẫn riêng cho từng cổng, kiểu Gateway và PaymentSettings vẫn phải mở rộng.
 * [LSP] Không có kế thừa. [ISP-01] Phụ thuộc IPaymentCard nhưng không dùng refundCapture/getRefundStatus.
 * [DIP-02] VI PHẠM. Phụ thuộc lớp cụ thể AIMSPaymentService dù đã có token PAYMENT_RECORD/IPaymentRecordPort.
 *   → Cải tiến: inject IPaymentAttemptLifecycle + IPaymentStatusReader (ISP-04). Điểm đạt: cổng thanh
 *   toán qua interface, cấu hình qua PaymentSettings.
 */
@Injectable()
export class PayOrderController {
  // Lab 12 [DIP-02]: phụ thuộc lớp cụ thể AIMSPaymentService thay vì interface vai trò.
  constructor(private readonly records: AIMSPaymentService,
    @Inject(PAYMENT_METHOD_STRATEGIES) private readonly methods: readonly PaymentMethodStrategy[],
    @Inject(PAYMENT_CARD) private readonly card: IPaymentCard,
    @Inject(VIETQR_SANDBOX_TOOL) private readonly sandbox: IVietQRSandboxTool,
    @Inject(PAYMENT_SETTINGS) private readonly settings: PaymentSettings) {}

  getPaymentMethods() {
    return {
      ...Object.fromEntries(this.methods.map(method => [method.gateway.toLowerCase(), method.availability()])),
      sandboxTestCallback: this.settings.sandboxCallbackEnabled,
    };
  }

  generateQRCode(sessionId: string, invoiceId: number) {
    return this.initiate('VIETQR', sessionId, invoiceId);
  }

  startPayPalPayment(sessionId: string, invoiceId: number) {
    return this.initiate('PAYPAL', sessionId, invoiceId);
  }

  // Strategy context: all providers share persistence, reuse and failure handling.
  async initiate(gateway: Gateway, sessionId: string, invoiceId: number) {
    const method = this.methods.find(candidate => candidate.gateway === gateway);
    if (!method) throw new PaymentConfigurationException();
    const { request, start } = method.prepare(sessionId, invoiceId);
    const { attempt, isNew } = await this.records.registerPending(request);
    if (!isNew) return toPublicAttempt(attempt);
    try {
      const saved = await this.records.markPending(request.sessionId, request.invoiceId, attempt.attemptId, await start(attempt));
      if (!saved) throw new PaymentStartFailedException();
      return toPublicAttempt(saved);
    } catch (error) {
      await this.records.markFailed(request.sessionId, request.invoiceId, attempt.attemptId, error);
      // Khách chưa nhận mã QR/đường dẫn duyệt nên lỗi mạng ở bước này không cần đối soát.
      throw error instanceof PaymentException && !error.uncertain ? error : new PaymentStartFailedException();
    }
  }

  /** UC10 return from PayPal: capture once, or reconcile when a previous capture is uncertain.
   *  Reconciling reads the order first and re-sends the capture (same request id, so PayPal never charges twice) only if it is still APPROVED. */
  async confirmPayPalPayment(sessionId: string, invoiceId: number, providerOrderId: string, returnState: string) {
    const { attempt, action } = await this.records.beginCapture(sessionId, invoiceId, providerOrderId, returnState);
    if (action === 'NONE') return this.records.readStatus(invoiceId, sessionId);
    try {
      const expected = cardRequest(attempt);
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

  /** UC10 cancel/back before capture: releases held stock on a READY pending PayPal attempt. */
  cancelPayPalPayment(sessionId: string, invoiceId: number) {
    return this.records.cancelPendingAttempt(sessionId, invoiceId);
  }

  /** Khách hủy mã QR chưa chuyển tiền để trả lại hàng đang giữ. */
  cancelQRCode(sessionId: string, invoiceId: number) {
    return this.records.cancelPendingAttempt(sessionId, invoiceId, 'VIETQR');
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
