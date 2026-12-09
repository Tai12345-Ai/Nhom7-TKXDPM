import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Database } from '../infrastructure/database';
import { AIMSException } from '../exceptions/aims.exceptions';
import { PaymentException } from '../payments/payment.exceptions';
import { OutboxEvent } from './outbox-events';

export type OutboxHandler = (event: OutboxEvent) => Promise<void>;

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. register nhận loại sự kiện và một handler; deliver nhận một OutboxEvent.
 * - Đã bỏ control coupling: chuỗi if/else theo eventType được thay bằng bảng handler do từng module
 *   tự đăng ký (NotificationsModule cho email, ManagerModule cho hoàn tiền). Dispatcher không còn phụ
 *   thuộc PAYMENT_PROVIDERS/ICardPayment hay EmailSender.
 * - External. Bảng OutboxEvent (lease bằng FOR UPDATE SKIP LOCKED).
 *
 * Cohesion - Functional. Lấy một job đến hạn, giao cho handler đúng loại, ghi SENT/FAILED để thử lại.
 */
/**
 * Lab 12 - Design Principles (SOLID) · PIC: Ngô Vũ Minh, Dương Thanh Minh
 *
 * [SRP] Đạt. Lease job → handler → ghi SENT/FAILED.
 * [OCP] Đạt (ví dụ tốt). Handler đăng ký theo eventType qua register(); thêm sự kiện không sửa dispatcher.
 * [LSP-01] Client của AIMSException phải tách riêng PaymentException (error.code) và AIMSException
 *   (error.name) để lấy mã lỗi.
 * [DIP-06] VI PHẠM. Hạ tầng notifications import PaymentException của package payments chỉ để đọc code.
 *   → Cải tiến: AIMSException có thuộc tính code chung (LSP-01), dispatcher chỉ phụ thuộc exceptions.
 */
@Injectable()
export class OutboxDispatcher {
  private readonly handlers = new Map<string, OutboxHandler>();
  constructor(private readonly db: Database) {}
  register(eventType: string, handler: OutboxHandler) { this.handlers.set(eventType, handler); }
  async deliver(event: OutboxEvent) {
    const handler = this.handlers.get(event.eventType);
    if (!handler) throw new Error('OUTBOX_EVENT_UNSUPPORTED');
    await handler(event);
  }
  async runOnce() {
    const lease = randomUUID();
    const event = await this.db.transaction(async client => {
      const row = (await client.query(`SELECT * FROM "OutboxEvent" WHERE ("state" IN ('PENDING','FAILED') AND "availableAt"<=NOW())
        OR ("state"='PROCESSING' AND "lockedUntil"<NOW()) ORDER BY "eventId" LIMIT 1 FOR UPDATE SKIP LOCKED`)).rows[0];
      if (!row) return null;
      await client.query('UPDATE "OutboxEvent" SET "state"=\'PROCESSING\',"attempts"="attempts"+1,"lockedUntil"=NOW()+INTERVAL \'2 minutes\',"leaseToken"=$2 WHERE "eventId"=$1', [row.eventId, lease]);
      return row;
    });
    if (!event) return false;
    try {
      await this.deliver(event);
      await this.db.query('UPDATE "OutboxEvent" SET "state"=\'SENT\',"sentAt"=NOW(),"leaseToken"=NULL,"lockedUntil"=NULL,"lastError"=NULL WHERE "eventId"=$1 AND "leaseToken"=$2', [event.eventId, lease]);
    } catch (error) {
      // No recipient, token, password or raw provider error is included in operational error storage.
      // Lab 12 [DIP-06][LSP-01]: downcast sang PaymentException của package payments.
      const code = error instanceof PaymentException ? error.code : error instanceof AIMSException ? error.name : 'DELIVERY_FAILED';
      await this.db.query('UPDATE "OutboxEvent" SET "state"=\'FAILED\',"availableAt"=NOW()+INTERVAL \'1 minute\',"leaseToken"=NULL,"lockedUntil"=NULL,"lastError"=$3 WHERE "eventId"=$1 AND "leaseToken"=$2', [event.eventId, lease, code]);
    }
    return true;
  }
}
