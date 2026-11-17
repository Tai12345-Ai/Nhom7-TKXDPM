import { CurrencyQuote } from './currency';
import { CardPaymentRequest, ICardPayment, IPaymentQRCode, VerifiedPayment } from './payment.types';
export const PAYMENT_PROVIDERS = Symbol('PAYMENT_PROVIDERS');
export interface PaymentProviders {
  config: { qrEnabled: boolean; cardEnabled: boolean; bankAccount: string; merchantId: string; quote?: CurrencyQuote };
  qr: IPaymentQRCode;
  card: ICardPayment & { readPayment?(orderId: string, expected: CardPaymentRequest): Promise<VerifiedPayment> };
}
