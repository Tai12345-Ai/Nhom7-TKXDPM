// Application orchestration and provider capabilities are separate, cohesive contracts.
export { PAYMENT_APPLICATION } from './payment-application';
export type { PaymentApplication as PaymentPort } from './payment-application';
export type { IPaymentQRCode, ICardPayment, PaymentRecordPort, VerifiedPayment } from './payment.types';
