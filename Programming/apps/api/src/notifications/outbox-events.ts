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
 * [DIP-05] VI PHẠM. Hàm tĩnh cụ thể được PlaceOrderController, OrderReviewService, UserAccountController,
 *   AuthenticationController import trực tiếp: control class phụ thuộc chi tiết bảng OutboxEvent, không
 *   thay được khi test. → Cải tiến: interface IDomainEventPublisher {publish(tx, event)} inject qua DI;
 *   OutboxEventPublisher là hiện thực PostgreSQL.
 * [LSP-02] VI PHẠM. Tham số Queryable chấp nhận cả Database (autocommit) lẫn client transaction, nhưng
 *   hàm giả định 'ghi trong cùng transaction nghiệp vụ'. Mọi nơi gọi hiện nay đều truyền client của
 *   transaction (OrderReviewService.retryRefund đã sửa) nhưng kiểu dữ liệu chưa ngăn được việc gọi sai. → Cải tiến: kiểu TransactionContext riêng.
 */
export function enqueueOutboxEvent(client: Queryable, dedupKey: string, eventType: OutboxEventType, aggregateId: number, payload: unknown) {
  return client.query(`INSERT INTO "OutboxEvent" ("dedupKey","eventType","aggregateId","payload") VALUES ($1,$2,$3,$4) ON CONFLICT ("dedupKey") DO NOTHING`,
    [dedupKey, eventType, aggregateId, payload]);
}
