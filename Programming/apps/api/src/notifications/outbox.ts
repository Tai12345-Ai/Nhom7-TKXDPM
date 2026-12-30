import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Database } from '../infrastructure/database';
import { AIMSException } from '../exceptions/aims.exceptions';
import { PaymentException } from '../payments/payment.exceptions';
import { OutboxEvent } from './outbox-events';

/** 1, 2, 4... phút, tối đa 6 giờ; sau 12 lần (hơn một ngày) thì dừng để khỏi gửi mãi tới địa chỉ hỏng. */
const MAX_ATTEMPTS = 12;
export const retryDelayMinutes = (attempts: number) => Math.min(360, 2 ** Math.max(0, attempts - 1));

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
 * Cohesion - Functional. Lấy một job đến hạn, giao cho handler đúng loại, ghi SENT/FAILED để thử lại,
 * ABANDONED khi đã thử quá MAX_ATTEMPTS lần.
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
  /** eventTypes: chỉ xử lý các loại này (ví dụ hoàn tiền chạy cả khi chưa bật gửi email); bỏ trống là mọi loại. */
  async runOnce(eventTypes?: string[]) {
    const lease = randomUUID();
    const event = await this.db.transaction(async client => {
      const row = (await client.query(`SELECT * FROM "OutboxEvent" WHERE (("state" IN ('PENDING','FAILED') AND "availableAt"<=NOW())
        OR ("state"='PROCESSING' AND "lockedUntil"<NOW())) AND ($1::text[] IS NULL OR "eventType"=ANY($1::text[])) ORDER BY "eventId" LIMIT 1 FOR UPDATE SKIP LOCKED`, [eventTypes ?? null])).rows[0];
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
      const attempts = Number((event as { attempts?: number }).attempts ?? 0) + 1;
      // Hoàn tiền còn đang chờ PayPal thì không bao giờ bỏ, chỉ giãn thời gian hỏi lại.
      const giveUp = attempts >= MAX_ATTEMPTS && !(error instanceof PaymentException && error.uncertain);
      await this.db.query('UPDATE "OutboxEvent" SET "state"=$4,"availableAt"=NOW()+$5*INTERVAL \'1 minute\',"leaseToken"=NULL,"lockedUntil"=NULL,"lastError"=$3 WHERE "eventId"=$1 AND "leaseToken"=$2', [event.eventId, lease, code, giveUp ? 'ABANDONED' : 'FAILED', retryDelayMinutes(attempts)]);
    }
    return true;
  }
}
