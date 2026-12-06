import { Queryable } from '../infrastructure/database';
import { CurrencyQuote } from './currency';

/** DI tokens: callers depend on interfaces in payment.types, never on a provider class. */
export const PAYMENT_QR = Symbol('IPaymentQRCode');
export const PAYMENT_CARD = Symbol('IPaymentCard');
export const VIETQR_SANDBOX_TOOL = Symbol('IVietQRSandboxTool');
export const PAYMENT_RECORD = Symbol('IPaymentRecordPort');
export const PAYMENT_SETTINGS = Symbol('PaymentSettings');
export const ORDER_FINALIZER = Symbol('IOrderFinalizer');

/** Only the switches and identifiers the payment flow needs (not the whole AppConfig). */
export interface PaymentSettings {
  qrEnabled: boolean; cardEnabled: boolean; bankAccount: string; merchantId: string;
  quote?: CurrencyQuote; sandboxCallbackEnabled: boolean;
}

export interface PaidInvoice { invoiceId: number; attemptId: number; sessionId: string }
/**
 * Implemented by PlaceOrderController.finalizePaidOrder. Defined here, by its consumer, so payments
 * depends on an abstraction rather than on the ordering workflow (DIP).
 */
export interface IOrderFinalizer {
  finalizePaidOrder(client: Queryable, paid: PaidInvoice): Promise<{ orderId: number }>;
}
