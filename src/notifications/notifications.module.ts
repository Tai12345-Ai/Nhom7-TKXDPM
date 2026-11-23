import { Injectable, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PaymentsModule } from '../payments/payments.module';
import { EMAIL_SENDER, SmtpEmailSender } from './email';
import { OutboxDispatcher } from './outbox';
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Common. Đọc OUTBOX_AUTO_DELIVERY từ process.env.
 * - Data. Gọi OutboxDispatcher.runOnce qua phương thức xuất bản.
 * - External. Dựa vào lifecycle NestJS và timer Node.js.
 *
 * Cohesion - Temporal. Bắt đầu timer khi module init và giải phóng timer khi destroy.
 */
@Injectable()
class OutboxWorker implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>; private running = false;
  constructor(private readonly dispatcher: OutboxDispatcher) {}
  onModuleInit() {
    if (process.env.OUTBOX_AUTO_DELIVERY !== 'true') return;
    this.timer = setInterval(() => {
      if (this.running) return; this.running = true;
      void this.dispatcher.runOnce().catch(() => { /* jobs stay durable for retry */ }).finally(() => { this.running = false; });
    }, 2000); this.timer.unref();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }
}
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - DI / phụ thuộc kiểu. Import PaymentsModule. Bind EMAIL_SENDER với SmtpEmailSender, cung cấp
 *   OutboxDispatcher và OutboxWorker.
 *
 * Cohesion - Temporal. Nạp dispatcher, worker và email adapter cùng lúc khi khởi tạo module.
 */
@Module({ imports: [PaymentsModule], providers: [OutboxDispatcher, OutboxWorker, { provide: EMAIL_SENDER, useClass: SmtpEmailSender }], exports: [OutboxDispatcher] })
export class NotificationsModule {}
