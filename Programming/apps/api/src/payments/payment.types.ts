export type Gateway = 'VIETQR' | 'PAYPAL';
export type PaymentState = 'INITIATING' | 'PENDING' | 'SUCCESS' | 'FAILED' | 'SUPERSEDED' | 'UNKNOWN' | 'EXPIRED';
export type UpdateOutcome = 'RECORDED' | 'ALREADY_RECORDED' | 'REJECTED';

/* ---------- IPaymentQRCode (VietQR subsystem) ---------- */
export interface QRPaymentRequest { paymentReference: string; amountVnd: number; content: string }
export interface QRCode {
  state: 'PENDING'; qrCode: string; qrLink?: string; qrReference: string;
  bankAccount: string; content: string; amountVnd: number; paymentReference: string;
}
export interface IPaymentQRCode {
  generateQRCode(request: QRPaymentRequest): Promise<QRCode>;
  checkPaymentStatus(invoiceId: number, sessionId: string): Promise<unknown>;
}
/** Sandbox-only: asks VietQR to call AIMS transactionSync for a pending QR (SD SimulateSandboxPayment). */
export interface SandboxPayment { bankAccount: string; content: string; amountVnd: number }
export interface IVietQRSandboxTool { simulatePayment(pending: SandboxPayment): Promise<void> }

/* ---------- IPaymentCard (PayPal subsystem) ---------- */
export interface ProviderAmount { value: string; currency: 'USD' }
export interface CardPaymentRequest {
  paymentReference: string; amount: ProviderAmount; requestId: string; returnState: string; invoiceId?: number;
}
export interface CardPaymentSession { state: 'PENDING'; providerOrderId: string; approvalUrl: string }
export interface RefundResult { providerRefundId: string; state: 'SUCCESS' | 'PENDING' }
export interface IPaymentCard {
  createOrder(request: CardPaymentRequest): Promise<CardPaymentSession>;
  captureOrder(providerOrderId: string, expected: CardPaymentRequest, requestId: string): Promise<VerifiedPayment>;
  /** Read-only lookup used after an uncertain capture; captures idempotently only if buyer APPROVED and captureRequestId is given. */
  reconcileOrder(providerOrderId: string, expected: CardPaymentRequest, captureRequestId?: string): Promise<VerifiedPayment>;
  refundCapture(captureId: string, amount: ProviderAmount, requestId: string): Promise<RefundResult>;
  getRefundStatus(providerRefundId: string, amount: ProviderAmount): Promise<RefundResult>;
}

/* ---------- IPaymentRecordPort (AIMS application, outside both subsystems) ---------- */
export interface VerifiedPayment {
  gateway: Gateway; paymentReference: string; providerTransactionId: string;
  providerOrderId?: string; captureId?: string; amount: string; currency: 'VND' | 'USD';
  content: string; transactionDateTime: string; referenceNumber?: string;
}
export interface PendingPayment { gateway: string; paymentReference: string; amountVnd: number; bankAccount: string; content: string; [column: string]: unknown }
export interface RecordResult { outcome: UpdateOutcome; receipt: string }
/** What provider subsystems may use: correlate evidence and record it idempotently. */
export interface IPaymentRecordPort {
  findPending(paymentReference: string): Promise<PendingPayment | null>;
  recordSuccessIfNew(payment: VerifiedPayment): Promise<RecordResult>;
  recordRejected(payload: unknown, reason: string): Promise<void>;
  readStatus(invoiceId: number, sessionId: string): Promise<unknown>;
}
