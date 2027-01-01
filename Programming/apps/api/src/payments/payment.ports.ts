import type { CurrencyQuote } from '../entities/currency-quote';

/** DI tokens: callers depend on interfaces in payment.types, never on a provider class. */
export const PAYMENT_QR = Symbol('IPaymentQRCode');
export const PAYMENT_CARD = Symbol('IPaymentCard');
export const VIETQR_SANDBOX_TOOL = Symbol('IVietQRSandboxTool');
export const PAYMENT_RECORD = Symbol('IPaymentRecordPort');
export const PAYMENT_SETTINGS = Symbol('PaymentSettings');

/** Only the switches and identifiers the payment flow needs (not the whole AppConfig). */
export interface PaymentSettings {
  qrEnabled: boolean; cardEnabled: boolean; bankAccount: string; bankCode: string; accountName: string; merchantId: string;
  quote?: CurrencyQuote; sandboxCallbackEnabled: boolean;
}

