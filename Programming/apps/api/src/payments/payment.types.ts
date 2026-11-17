export type Gateway = 'VIETQR' | 'PAYPAL';
export type PaymentState = 'INITIATING' | 'PENDING' | 'SUCCESS' | 'FAILED' | 'UNKNOWN';
export interface PaymentStatus { state: PaymentState; finalizationState?: string }
export interface PaymentRecordPort { readStatus(invoiceId: number, sessionId: string): Promise<PaymentStatus> }
export interface QRPaymentRequest { paymentReference: string; amountVnd: number; content: string }
export interface QRCode {
  state: 'PENDING'; qrCode: string; qrLink?: string; qrReference: string;
  bankAccount: string; content: string; amountVnd: number; paymentReference: string;
}
export interface IPaymentQRCode {
  generateQRCode(request: QRPaymentRequest): Promise<QRCode>;
  checkPaymentStatus(invoiceId: number, sessionId: string): Promise<PaymentStatus>;
}
export interface ProviderAmount { value: string; currency: 'USD' }
export interface CardPaymentRequest {
  paymentReference: string; amount: ProviderAmount; requestId: string; returnState: string; invoiceId?: number;
}
export interface VerifiedPayment {
  gateway: Gateway; paymentReference: string; providerTransactionId: string;
  providerOrderId?: string; captureId?: string; amount: string; currency: 'VND' | 'USD';
  content: string; transactionDateTime: string; referenceNumber?: string;
}
export interface ICardPayment {
  createPayment(request: CardPaymentRequest): Promise<{ state: 'PENDING'; providerOrderId: string; approvalUrl: string }>;
  capturePayment(orderId: string, expected: CardPaymentRequest, requestId: string): Promise<VerifiedPayment>;
  readPayment(orderId: string, expected: CardPaymentRequest): Promise<VerifiedPayment>;
  refundPayment(captureId: string, amount: ProviderAmount, requestId: string): Promise<{ providerRefundId: string; state: 'SUCCESS' | 'PENDING' }>;
  readRefundPayment(refundId: string, amount: ProviderAmount): Promise<{ providerRefundId: string; state: 'SUCCESS' | 'PENDING' }>;
}
