export type Gateway = 'VIETQR' | 'PAYPAL';
/** Bản nộp của môn học chỉ chạy Sandbox; một nơi duy nhất để đổi khi có tài khoản thật. */
export const PAYMENT_ENVIRONMENT = 'SANDBOX';
export type PaymentState = 'INITIATING' | 'PENDING' | 'SUCCESS' | 'FAILED' | 'SUPERSEDED' | 'UNKNOWN' | 'EXPIRED';
export type UpdateOutcome = 'RECORDED' | 'ALREADY_RECORDED' | 'REJECTED';
/** Các hồ sơ đối soát cùng nói về khoản tiền đã ghi trong PaymentTransaction; khoản này chỉ được trả lại một lần. */
export const PAID_AMOUNT_CASE_REASONS = ['FINALIZATION_FAILED', 'REFUND_FAILED', 'REFUND_UNKNOWN', 'BANK_REFUND_REQUIRED'] as const;
const PAID_AMOUNT_REASONS_SQL = PAID_AMOUNT_CASE_REASONS.map(reason => `'${reason}'`).join(',');
/** Điều kiện SQL: Product Manager đã tự trả lại khoản tiền của lượt thanh toán này. */
export const refundedManuallySql = (attemptId: string) => `EXISTS (SELECT 1 FROM "ReconciliationCase" m WHERE m."attemptId"=${attemptId} AND m."resolution"='MANUAL_REFUND' AND m."reason" IN (${PAID_AMOUNT_REASONS_SQL}))`;

/* ---------- IPaymentQRCode (VietQR subsystem) ---------- */
export interface QRPaymentRequest { paymentReference: string; amountVnd: number; content: string }
export interface QRCode {
  state: 'PENDING'; qrCode: string; qrLink?: string; qrReference: string;
  bankAccount: string; content: string; amountVnd: number; paymentReference: string;
}
/**
 * Lab 12 - SOLID · ISP-02 · PIC: Trần Hoài Nam (UC09)
 * [ISP-02] VI PHẠM. checkPaymentStatus(invoiceId, sessionId) không phải năng lực của cổng VietQR mà là đọc
 *   bản ghi AIMS; không client nào gọi qr.checkPaymentStatus (PayOrderController đọc records.readStatus).
 *   Hệ quả: VietQRPaymentService bị buộc phụ thuộc IPaymentRecordPort chỉ để hiện thực method thừa.
 *   → Cải tiến: bỏ khỏi IPaymentQRCode; trạng thái thuộc IPaymentStatusReader của AIMS.
 */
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
/**
 * Lab 12 - SOLID · ISP-01 · PIC: Ngô Vũ Minh (UC10, UC18)
 * [ISP-01] VI PHẠM. Interface gộp hai vai trò: thanh toán (createOrder, captureOrder, reconcileOrder - dùng bởi
 *   PayOrderController, PaymentReconciliationJob) và hoàn tiền (refundCapture, getRefundStatus - chỉ
 *   OrderReviewService dùng). Client phụ thuộc method không dùng; đúng ví dụ PaymentProcessor/RefundProcessor.
 *   → Cải tiến: ICardPayment và ICardRefund; PayPalPaymentService hiện thực cả hai, đăng ký hai token.
 */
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
/**
 * Lab 12 - SOLID · ISP-04 · PIC: Dương Thanh Minh, Trần Hoài Nam
 * [ISP-04] VI PHẠM nhẹ. Client dùng Pick<IPaymentRecordPort, ...> (VietQRCallbackService 3 method,
 *   VietQRPaymentService 1 method): dấu hiệu interface rộng hơn nhu cầu. → Cải tiến: khai báo interface
 *   vai trò IPendingPaymentLookup, IPaymentEvidenceRecorder, IPaymentStatusReader.
 */
export interface IPaymentRecordPort {
  findPending(paymentReference: string): Promise<PendingPayment | null>;
  recordSuccessIfNew(payment: VerifiedPayment): Promise<RecordResult>;
  recordRejected(payload: unknown, reason: string): Promise<void>;
  readStatus(invoiceId: number, sessionId: string): Promise<unknown>;
}
