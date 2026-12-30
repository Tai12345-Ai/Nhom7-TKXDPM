import type { Queryable } from '../infrastructure/database';

export const ORDER_FINALIZER = Symbol('IOrderFinalizer');
/** Hóa đơn đã nhận đủ tiền, cần chốt thành đơn hàng. */
export interface PaidInvoice { invoiceId: number; attemptId: number; sessionId: string }

/**
 * Payments and manager depend on this abstraction rather than on the ordering workflow (DIP).
 * It lives in its own package so that customer and payments do not depend on each other.
 */
export interface IOrderFinalizer {
  finalizePaidOrder(client: Queryable, paid: PaidInvoice): Promise<{ orderId: number }>;
}
