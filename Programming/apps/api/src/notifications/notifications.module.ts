import { Inject, Injectable, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../infrastructure/config';
import { EMAIL_SENDER, SmtpEmailSender } from './email';
import { NOTIFICATION_SERVICE, NotificationService, SecurityAction } from './notification.service';
import { OutboxDispatcher } from './outbox';
import { OutboxEvent } from './outbox-events';

export const emailMessageId = (event: OutboxEvent) => `<aims-event-${event.eventId}@aims.local>`;

const messageId = emailMessageId;

/** Maps email-related outbox events to INotificationService operations. Lab 11 - Cohesion Functional. */
export function registerNotificationHandlers(outbox: OutboxDispatcher, notifications: NotificationService) {
  outbox.register('INVOICE_EMAIL', e => notifications.sendOrderConfirmation(Number(e.aggregateId), messageId(e)));
  outbox.register('ORDER_DECISION', e => notifications.sendOrderDecision(Number(e.aggregateId), messageId(e)));
  outbox.register('REFUND_COMPLETED', e => notifications.sendRefundCompleted(Number(e.payload?.paymentTransactionId ?? e.aggregateId), messageId(e)));
  outbox.register('REFUND_FAILED_ALERT', e => notifications.sendRefundFailureAlert(
    e.payload?.orderId ?? null,
    Number(e.payload?.paymentTransactionId ?? e.aggregateId),
    String(e.payload?.status ?? 'FAILED'),
    e.payload?.reviewerUserId ?? null,
    messageId(e),
  ));
  outbox.register('PAYMENT_REVIEW', e => notifications.sendPaymentReview(Number(e.aggregateId), messageId(e)));
  outbox.register('PAYMENT_REVIEW_REFUNDED', e => notifications.sendManualRefund(Number(e.aggregateId), Number(e.payload?.amountVnd), messageId(e)));
  outbox.register('ACCOUNT_EMAIL_CHANGED', e => notifications.sendSecurityNotice('ACCOUNT_EMAIL_CHANGED', { recipients: e.payload.emails, oldEmail: e.payload.oldEmail, newEmail: e.payload.newEmail }, messageId(e)));
  // PASSWORD_RESET do AdminModule đăng ký vì cần tạo mã đặt lại ngay lúc gửi.
  for (const action of ['PASSWORD_CHANGED', 'ACCOUNT_CREATED', 'ACCOUNT_ROLE_CHANGED', 'ACCOUNT_STATUS_CHANGED'] as SecurityAction[]) {
    outbox.register(action, e => notifications.sendSecurityNotice(action, { recipients: [e.payload.email], ...e.payload }, messageId(e)));
  }
}

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling - Data. Chỉ dùng OutboxDispatcher.runOnce và cờ outboxAutoDelivery từ AppConfig.
 *
 * Cohesion - Temporal. Bật/tắt chu kỳ gửi theo vòng đời module (Lab 11 §2.2.3: chấp nhận được).
 */
/**
 * Lab 12 - SOLID · PIC: Dương Thanh Minh, Ngô Vũ Minh
 * [DIP-06] VI PHẠM nhẹ. OutboxWorker và registerNotificationHandlers nhận lớp cụ thể NotificationService
 *   dù module đã đăng ký token NOTIFICATION_SERVICE (INotificationService). → Cải tiến: @Inject token.
 * [ISP-06] Nhận cả AppConfig chỉ để đọc outboxAutoDelivery.
 */
@Injectable()
class OutboxWorker implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>; private running = false;
  constructor(private readonly dispatcher: OutboxDispatcher, private readonly notifications: NotificationService, @Inject(APP_CONFIG) private readonly config: AppConfig) {}
  onModuleInit() {
    registerNotificationHandlers(this.dispatcher, this.notifications);
    if (!this.config.outboxAutoDelivery) return;
    this.timer = setInterval(() => {
      if (this.running) return; this.running = true;
      void this.dispatcher.runOnce().catch(() => { /* jobs stay durable for retry */ }).finally(() => { this.running = false; });
    }, 2000); this.timer.unref();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }
}

/**
 * Lab 11 - Coupling - DI. Không còn import PaymentsModule: thông báo không phụ thuộc thanh toán.
 * Cohesion - Functional (mức package). Gửi thông báo qua outbox bền vững.
 */
@Module({
  providers: [OutboxDispatcher, OutboxWorker, NotificationService,
    { provide: NOTIFICATION_SERVICE, useExisting: NotificationService },
    { provide: EMAIL_SENDER, inject: [APP_CONFIG], useFactory: (config: AppConfig) => new SmtpEmailSender(config.smtp, config.production) }],
  exports: [OutboxDispatcher, NOTIFICATION_SERVICE],
})
export class NotificationsModule {}
