import { PayPalPaymentMethod, VietQRPaymentMethod } from './payment-method.strategy';
import { Inject, Injectable, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { APP_CONFIG, AppConfig, paypalEnabled, vietqrEnabled } from '../infrastructure/config';
import { OrdersModule } from '../orders/orders.module';
import { SessionModule } from '../session/session.module';
import { AIMSPaymentService } from './aims-payment.service';
import { FetchTransport } from './http-client';
import { PAYMENT_METHOD_STRATEGIES, PayOrderController } from './pay-order.controller';
import { PaymentReconciliationJob } from './payment-reconciliation.service';
import { ReconciliationRecorder } from './reconciliation-recorder';
import { ProductsModule } from '../products/products.module';
import { PaymentApi, VietQRCallbackApi } from './payment.api';
import { PAYMENT_CARD, PAYMENT_QR, PAYMENT_RECORD, PAYMENT_SETTINGS, PaymentSettings, VIETQR_SANDBOX_TOOL } from './payment.ports';
import { createPayPalHttpClient, PayPalOrdersClient, PayPalPaymentsClient } from './paypal/paypal.clients';
import { PayPalMapper } from './paypal/paypal.mapper';
import { PayPalPaymentService } from './paypal/paypal-payment.service';
import { VietQRApiClient } from './vietqr/vietqr-api-client';
import { VietQRCallbackService } from './vietqr/callback.service';
import { VietQRInboundAuth } from './vietqr/inbound-auth';
import { VietQRPaymentMapper } from './vietqr/vietqr-payment.mapper';
import { VietQRPaymentService } from './vietqr/vietqr-payment.service';
import { VietQRSandboxSimulator } from './vietqr/vietqr-sandbox-simulator';

const transport = new FetchTransport();
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling - DI. Nơi duy nhất biết lớp cụ thể của hai subsystem; đăng ký chúng dưới token interface
 * (PAYMENT_QR, PAYMENT_CARD, VIETQR_SANDBOX_TOOL, PAYMENT_RECORD). Cấu hình đến từ AppConfig (không
 * đọc process.env). Đã bỏ readStatus SQL viết lặp trong factory cũ: VietQRPaymentService dùng
 * AIMSPaymentService qua IPaymentRecordPort. Export PAYMENT_CARD cho RefundService (hoàn tiền).
 *
 * Cohesion - Temporal (khởi tạo) — đặc trưng của module cấu hình, chấp nhận được theo Lab 11 §2.2.3.
 */
/**
 * Lab 12 - SOLID · PIC: Trần Hoài Nam, Ngô Vũ Minh
 * [DIP] Đạt. Composition root: nơi duy nhất new lớp cụ thể (FetchTransport, VietQR*, PayPal*) và gắn với
 *   token interface. Khi sửa DIP-03, các client/mapper của subsystem cũng nên được tạo tại đây.
 * [OCP-01] ĐÃ SỬA (Design Pattern: Strategy). Khởi tạo theo cổng nằm ở PaymentMethodStrategy, ghi nhận theo cổng nằm ở
 *   GatewayRecordPolicy. Thêm cổng cần: subsystem mới, hai strategy, một giá trị Gateway và cấu hình ở đây.
 */
@Injectable()
class PaymentReconciliationWorker implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private running = false;
  private quoteWarning = '';
  constructor(private readonly job: PaymentReconciliationJob, @Inject(APP_CONFIG) private readonly config: AppConfig) {}
  onModuleInit() {
    // Độc lập với OUTBOX_AUTO_DELIVERY (gửi email): trả hàng hết hạn và hỏi lại PayPal luôn phải chạy.
    this.warnAboutQuote();
    if (!this.config.paymentReconciliation) return;
    this.timer = setInterval(() => {
      if (this.running) return;
      this.running = true;
      this.warnAboutQuote();
      void this.job.expireStaleAttempts()
        .then(() => this.job.reconcileUnknownPayPalAttempts())
        .catch(() => { /* attempts stay durable for next reconciliation cycle */ })
        .finally(() => { this.running = false; });
    }, 30_000);
    this.timer.unref();
  }
  /** Tỷ giá PayPal hết hạn làm phương thức PayPal tự biến mất với khách, nên phải báo trước cho người vận hành (mỗi mức báo một lần). */
  private warnAboutQuote() {
    const { paypal } = this.config;
    if (!paypalEnabled(paypal)) return;
    const left = paypal.quote ? paypal.quote.expiresAt - Date.now() : NaN;
    const warning = Number.isNaN(left) ? 'chưa có tỷ giá VND/USD, khách không trả được bằng PayPal'
      : left <= 0 ? 'tỷ giá VND/USD đã hết hạn, khách không trả được bằng PayPal' : left < 3 * 86_400_000 ? 'tỷ giá VND/USD sẽ hết hạn trong vòng 3 ngày' : '';
    if (warning && warning !== this.quoteWarning) console.warn(`[AIMS PayPal] Cảnh báo: ${warning}. Cập nhật PAYPAL_VND_PER_USD, PAYPAL_QUOTED_AT, PAYPAL_QUOTE_EXPIRES_AT trong .env rồi khởi động lại API.`);
    this.quoteWarning = warning;
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }
}

@Module({
  imports: [OrdersModule, SessionModule, ProductsModule],
  controllers: [PaymentApi, VietQRCallbackApi],
  providers: [
    AIMSPaymentService, PayOrderController, PaymentReconciliationJob, PaymentReconciliationWorker, ReconciliationRecorder,
    {
      provide: PAYMENT_METHOD_STRATEGIES,
      inject: [PAYMENT_QR, PAYMENT_CARD, PAYMENT_SETTINGS],
      useFactory: (qr: ConstructorParameters<typeof VietQRPaymentMethod>[0], card: ConstructorParameters<typeof PayPalPaymentMethod>[0], settings: PaymentSettings) =>
        [new VietQRPaymentMethod(qr, settings), new PayPalPaymentMethod(card, settings)],
    },
    { provide: PAYMENT_RECORD, useExisting: AIMSPaymentService },
    { provide: PAYMENT_SETTINGS, inject: [APP_CONFIG], useFactory: ({ vietqr, paypal }: AppConfig): PaymentSettings => ({
      qrEnabled: vietqrEnabled(vietqr), cardEnabled: paypalEnabled(paypal), bankAccount: vietqr.bankAccount, merchantId: paypal.merchantId,
      bankCode: vietqr.bankCode, accountName: vietqr.accountName,
      quote: paypal.quote, sandboxCallbackEnabled: vietqr.sandboxCallbackEnabled,
    }) },
    { provide: VietQRApiClient, inject: [APP_CONFIG], useFactory: ({ vietqr }: AppConfig) => new VietQRApiClient({ username: vietqr.username, password: vietqr.password, apiBaseUrl: vietqr.apiBaseUrl }, transport) },
    { provide: PAYMENT_QR, inject: [APP_CONFIG, AIMSPaymentService, VietQRApiClient], useFactory: ({ vietqr }: AppConfig, records: AIMSPaymentService, client: VietQRApiClient) =>
      new VietQRPaymentService({ username: vietqr.username, password: vietqr.password, bankCode: vietqr.bankCode, bankAccount: vietqr.bankAccount, userBankName: vietqr.accountName, apiBaseUrl: vietqr.apiBaseUrl }, transport, records, { client, mapper: new VietQRPaymentMapper() }) },
    { provide: VIETQR_SANDBOX_TOOL, inject: [APP_CONFIG, VietQRApiClient], useFactory: ({ vietqr }: AppConfig, client: VietQRApiClient) => new VietQRSandboxSimulator(vietqr, transport, client) },
    { provide: PAYMENT_CARD, inject: [APP_CONFIG], useFactory: ({ paypal }: AppConfig) => {
      const http = createPayPalHttpClient(paypal, transport);
      return new PayPalPaymentService(paypal, transport, {
        orders: new PayPalOrdersClient(http),
        payments: new PayPalPaymentsClient(http),
        mapper: new PayPalMapper(paypal),
      });
    } },
    { provide: VietQRInboundAuth, inject: [APP_CONFIG], useFactory: ({ vietqr }: AppConfig) =>
      new VietQRInboundAuth({ username: vietqr.callbackUsername, password: vietqr.callbackPassword, signingKey: vietqr.callbackSigningKey }) },
    { provide: VietQRCallbackService, inject: [AIMSPaymentService], useFactory: (records: AIMSPaymentService) => new VietQRCallbackService(records) },
  ],
  exports: [PAYMENT_CARD, PAYMENT_RECORD, PaymentReconciliationJob, ReconciliationRecorder],
})
export class PaymentsModule {}
