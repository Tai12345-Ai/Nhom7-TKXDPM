// Future adapters must use stored server-side invoice amounts and verified evidence.
// No initiation or success endpoint is exposed until an adapter is implemented.
export interface PaymentPort {
  initiate(invoiceId: number, sessionId: string): Promise<{ paymentReference: string; approvalUrl?: string; qrCode?: string }>;
  status(invoiceId: number, sessionId: string): Promise<{ state: 'PENDING' | 'UNKNOWN' | 'SUCCESS' | 'FAILED'; finalizationState: string }>;
}
export const paymentCapabilities = {
  vietqr: { enabled: false, state: 'NOT_IMPLEMENTED', label: 'VietQR đang được tích hợp.' },
  paypal: { enabled: false, state: 'NOT_IMPLEMENTED', label: 'PayPal đang được tích hợp.' },
};
