import { Queryable } from '../infrastructure/database';

export type OutboxEventType =
  | 'INVOICE_EMAIL' | 'ORDER_DECISION' | 'PAYPAL_REFUND'
  | 'REFUND_COMPLETED' | 'REFUND_FAILED_ALERT'
  | 'PAYMENT_REVIEW' | 'PAYMENT_REVIEW_REFUNDED'
  | 'ACCOUNT_EMAIL_CHANGED' | 'PASSWORD_RESET' | 'PASSWORD_CHANGED'
  | 'ACCOUNT_CREATED' | 'ACCOUNT_ROLE_CHANGED' | 'ACCOUNT_STATUS_CHANGED';
export interface OutboxEvent { eventId?: number; eventType: OutboxEventType | string; aggregateId?: number; payload?: any }

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling - Data. Nhận client của transaction đang mở cùng khóa chống trùng, loại sự kiện, id và
 * payload. Trước đây câu INSERT "OutboxEvent" được chép ở PlaceOrder, OrderReview, StaffAuth và
 * Administrator (cùng phụ thuộc chi tiết bảng); nay chỉ helper này biết cấu trúc bảng.
 *
 * Cohesion - Functional. Ghi một sự kiện outbox trong cùng transaction nghiệp vụ.
 */
/**
 * Lab 12 - SOLID · PIC: Dương Thanh Minh, Ngô Vũ Minh, Vũ Tuấn Minh
 * [DIP-05] CHẤP NHẬN. Hàm chỉ ghi một dòng bằng client được truyền vào nên khi test vẫn thay được qua client; không cần thêm interface.
 * [LSP-02] CHẤP NHẬN CÓ KIỂM SOÁT. Phải truyền client của transaction đang mở; mọi nơi gọi hiện nay đều làm đúng (xem Database).
 */
export function enqueueOutboxEvent(client: Queryable, dedupKey: string, eventType: OutboxEventType, aggregateId: number, payload: unknown) {
  return client.query(`INSERT INTO "OutboxEvent" ("dedupKey","eventType","aggregateId","payload") VALUES ($1,$2,$3,$4) ON CONFLICT ("dedupKey") DO NOTHING`,
    [dedupKey, eventType, aggregateId, payload]);
}
