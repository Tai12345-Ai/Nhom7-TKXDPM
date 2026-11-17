import { Gateway } from './payment.types';
export const PAYMENT_APPLICATION = Symbol('PAYMENT_APPLICATION');
export interface PaymentApplication {
  initiate(sessionId: string, invoiceId: number, gateway: Gateway): Promise<unknown>;
}
