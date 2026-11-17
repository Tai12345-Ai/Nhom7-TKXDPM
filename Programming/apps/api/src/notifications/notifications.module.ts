import { Injectable, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PaymentsModule } from '../payments/payments.module';
import { EMAIL_SENDER, SmtpEmailSender } from './email';
import { OutboxDispatcher } from './outbox';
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
@Module({ imports: [PaymentsModule], providers: [OutboxDispatcher, OutboxWorker, { provide: EMAIL_SENDER, useClass: SmtpEmailSender }], exports: [OutboxDispatcher] })
export class NotificationsModule {}
