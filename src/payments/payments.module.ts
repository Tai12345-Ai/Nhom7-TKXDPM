import { Body, Controller, Get, Headers, HttpCode, Module, Param, ParseIntPipe, Post, Req, Res, UseGuards } from '@nestjs/common';
import { IsIn, IsString, Length } from 'class-validator';
import { Response } from 'express';
import { Database } from '../database';
import { Sessions, CustomerGuard, CustomerRequest } from '../session';
import { OrderFinalizer } from '../orders/order-finalizer';
import { AIMSPaymentService } from './aims-payment.service';
import { FetchTransport, PaymentHttpClient } from './http-client';
import { PAYMENT_APPLICATION } from './payment-application';
import { Gateway } from './payment.types';
import { PAYMENT_PROVIDERS, PaymentProviders } from './providers';
import { PaymentException, PaymentConfigurationException, InvalidPaymentException } from './payment.exceptions';
import { PayPalPaymentService } from './paypal/paypal-payment.service';
import { VietQRPaymentService } from './vietqr/vietqr-payment.service';
import { VietQRInboundAuth } from './vietqr/inbound-auth';
import { VietQRCallbackService } from './vietqr/callback.service';
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Control. gateway đã xác thực được PaymentController chuyển sang AIMSPaymentService để chọn
 *   provider.
 * - External. IsIn của class-validator kiểm tra body.
 *
 * Cohesion - Functional. Ràng buộc giá trị Gateway của body tạo attempt.
 */
class InitiateInput { @IsIn(['VIETQR', 'PAYPAL']) gateway: Gateway = 'VIETQR'; }
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. PaymentController dùng cả hai trường để gọi capture.
 * - External. class-validator kiểm tra kiểu và độ dài.
 *
 * Cohesion - Functional. Ràng buộc providerOrderId và state cho callback PayPal của trình duyệt.
 */
class CaptureInput { @IsString() @Length(1, 100) providerOrderId!: string; @IsString() @Length(1, 200) state!: string; }
const sandboxTestEnabled = () => process.env.NODE_ENV !== 'production' && process.env.VIETQR_TEST_CALLBACK_ENABLED === 'true';
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Common. sandboxTestEnabled đọc NODE_ENV và VIETQR_TEST_CALLBACK_ENABLED, dùng chung với
 *   PaymentController.
 * - Data. Gọi AIMSPaymentService.capabilities và trả thông tin phương thức cho Api.methods.
 * - External. Phụ thuộc route NestJS và hợp đồng JSON công bố phương thức.
 *
 * Cohesion - Functional. Công bố khả năng sử dụng các phương thức thanh toán và trạng thái chế độ
 * mô phỏng.
 */
@Controller('payments')
class PaymentMethodsController {
  constructor(private readonly payments: AIMSPaymentService) {}
  @Get('methods') methods() { return { ...this.payments.capabilities(), sandboxTestCallback: sandboxTestEnabled() }; }
}
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Common. sandboxTestEnabled và cấu hình mô phỏng đọc process.env cùng
 *   PaymentsModule/PaymentMethodsController.
 * - Control. InitiateInput.gateway chuyển lựa chọn provider tới AIMSPaymentService.initiate.
 *   simulate phụ thuộc cờ sandbox và state của attempt.
 * - Stamp. CustomerRequest chỉ cung cấp sessionId. simulate chỉ đọc vài trường của payment status
 *   và attempt.
 * - Data. Gọi readStatus với invoiceId/sessionId, capture với
 *   invoiceId/sessionId/providerOrderId/state lấy từ CaptureInput.
 * - External. simulate dựng PaymentHttpClient và FetchTransport theo hợp đồng VietQR. Route sử dụng
 *   CustomerGuard và decorator NestJS.
 *
 * Cohesion - Logical. Gom các endpoint liên quan attempt thanh toán. Hành vi mô phỏng VietQR dùng
 * cấu hình và đường gọi riêng so với initiate, capture và status.
 */
@Controller('payments/invoices')
@UseGuards(CustomerGuard)
class PaymentController {
  constructor(private readonly payments: AIMSPaymentService) {}
  @Post(':id/initiate') initiate(@Req() req: CustomerRequest, @Param('id', ParseIntPipe) id: number, @Body() input: InitiateInput) { return this.payments.initiate(req.sessionId, id, input.gateway); }
  @Get(':id/status') status(@Req() req: CustomerRequest, @Param('id', ParseIntPipe) id: number) { return this.payments.readStatus(id, req.sessionId); }
  @Post(':id/paypal/capture') capture(@Req() req: CustomerRequest, @Param('id', ParseIntPipe) id: number, @Body() input: CaptureInput) { return this.payments.capture(req.sessionId, id, input.providerOrderId, input.state); }
  @Post(':id/vietqr/test-callback') @HttpCode(202)
  async simulate(@Req() req: CustomerRequest, @Param('id', ParseIntPipe) id: number) {
    if (!sandboxTestEnabled()) throw new PaymentConfigurationException();
    const status = await this.payments.readStatus(id, req.sessionId), attempt = status.attempt;
    if (!attempt || attempt.gateway !== 'VIETQR' || attempt.state !== 'PENDING') throw new InvalidPaymentException();
    const client = new PaymentHttpClient({ baseUrl: 'https://dev.vietqr.org', tokenPath: '/vqr/api/token_generate', username: process.env.VIETQR_USERNAME ?? '', password: process.env.VIETQR_PASSWORD ?? '', formToken: false }, new FetchTransport());
    await client.request('/vqr/bank/api/test/transaction-callback', { bankAccount: attempt.bankAccount, content: attempt.content, amount: attempt.amountVnd, transType: 'C', bankCode: process.env.VIETQR_BANK_CODE });
    return { requested: true, state: 'PENDING' }; // The outbound test response never finalizes payment.
  }
}
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Control. PaymentException.code ánh xạ phản hồi callback 401, 400 hoặc 503.
 * - Data. Chuyển header authorization sang VietQRInboundAuth rồi chuyển body sang
 *   VietQRCallbackService để xác thực và ghi nhận.
 * - External. Phải khớp route, header và body do VietQR yêu cầu, cùng API Response của Express.
 *
 * Cohesion - Functional. Cung cấp điểm vào HTTP cho cấp token và nhận giao dịch VietQR.
 */
@Controller()
class VietQRCallbackController {
  constructor(private readonly auth: VietQRInboundAuth, private readonly callbacks: VietQRCallbackService) {}
  @Post('token_generate') @HttpCode(200)
  token(@Headers('authorization') authorization: string) { return this.auth.issueToken(authorization); }
  @Post('bank/api/transaction-sync')
  async sync(@Headers('authorization') authorization: string, @Body() payload: unknown, @Res() response: Response) {
    try { this.auth.verifyBearer(authorization); response.status(200).json(await this.callbacks.transactionSync(payload)); }
    catch (error) {
      const code = error instanceof PaymentException ? error.code : 'PAYMENT_STORAGE';
      response.status(code === 'PAYMENT_AUTH' ? 401 : code === 'INVALID_PAYMENT' ? 400 : 503).json({ error: true, errorReason: code, toastMessage: 'Transaction was not accepted', object: null });
    }
  }
}
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Common. Factory đọc process.env. Status port trong factory đọc Invoice, InvoiceAccess và
 *   PaymentAttempt dùng chung với Checkout và AIMSPaymentService.
 * - Stamp. PaymentProviders đóng gói qr/card/config cho AIMSPaymentService và OutboxDispatcher,
 *   trong đó OutboxDispatcher chỉ dùng card.
 * - External. Database.pool truy vấn PostgreSQL cho status port, factory ánh xạ cấu hình sandbox
 *   của các nhà cung cấp.
 * - DI / phụ thuộc kiểu. Đăng ký Sessions, CustomerGuard, OrderFinalizer, AIMSPaymentService và ba
 *   controller payment. Bind PAYMENT_APPLICATION, PAYMENT_PROVIDERS, FetchTransport,
 *   PayPalPaymentService, VietQRPaymentService, VietQRInboundAuth và VietQRCallbackService.
 *
 * Cohesion - Temporal. Lắp ghép service, adapter, bản ghi thanh toán và xác thực callback khi
 * NestJS nạp module.
 */
@Module({
  controllers: [PaymentMethodsController, PaymentController, VietQRCallbackController],
  providers: [Sessions, CustomerGuard, OrderFinalizer, AIMSPaymentService,
    { provide: PAYMENT_APPLICATION, useExisting: AIMSPaymentService },
    { provide: PAYMENT_PROVIDERS, inject: [Database], useFactory: (db: Database): PaymentProviders => {
      const env = process.env, transport = new FetchTransport();
      const records = { readStatus: async (invoiceId: number, sessionId: string) => {
        const result = (await db.pool.query(`SELECT i."finalizationState",COALESCE((SELECT "state" FROM "PaymentAttempt" WHERE "invoiceId"=i."invoiceId" ORDER BY "attemptId" DESC LIMIT 1),'PENDING') AS state
          FROM "Invoice" i JOIN "InvoiceAccess" a USING ("invoiceId") WHERE i."invoiceId"=$1 AND a."sessionId"=$2`, [invoiceId, sessionId])).rows[0];
        if (!result) throw new InvalidPaymentException(); return result;
      } };
      const qr = new VietQRPaymentService({ username: env.VIETQR_USERNAME ?? '', password: env.VIETQR_PASSWORD ?? '', bankCode: env.VIETQR_BANK_CODE ?? '', bankAccount: env.VIETQR_BANK_ACCOUNT ?? '', userBankName: env.VIETQR_ACCOUNT_NAME ?? '' }, transport, records);
      const origin = env.APP_ORIGIN ?? 'http://localhost:4200';
      const card = new PayPalPaymentService({ clientId: env.PAYPAL_CLIENT_ID ?? '', clientSecret: env.PAYPAL_CLIENT_SECRET ?? '', merchantId: env.PAYPAL_MERCHANT_ID ?? '', returnUrl: origin + '/payment-return', cancelUrl: origin + '/cart' }, transport);
      return { qr, card, config: {
        qrEnabled: Boolean(env.VIETQR_USERNAME && env.VIETQR_PASSWORD && env.VIETQR_BANK_CODE && env.VIETQR_BANK_ACCOUNT && env.VIETQR_ACCOUNT_NAME && env.VIETQR_CALLBACK_USERNAME && env.VIETQR_CALLBACK_PASSWORD && env.VIETQR_CALLBACK_SIGNING_KEY && Buffer.byteLength(env.VIETQR_CALLBACK_SIGNING_KEY) >= 32),
        cardEnabled: Boolean(env.PAYPAL_CLIENT_ID && env.PAYPAL_CLIENT_SECRET && env.PAYPAL_MERCHANT_ID), bankAccount: env.VIETQR_BANK_ACCOUNT ?? '', merchantId: env.PAYPAL_MERCHANT_ID ?? '',
        quote: env.PAYPAL_VND_PER_USD && env.PAYPAL_QUOTE_SOURCE ? { vndPerUsd: env.PAYPAL_VND_PER_USD, source: env.PAYPAL_QUOTE_SOURCE, quotedAt: Date.parse(env.PAYPAL_QUOTED_AT ?? ''), expiresAt: Date.parse(env.PAYPAL_QUOTE_EXPIRES_AT ?? '') } : undefined,
      } };
    } },
    { provide: VietQRInboundAuth, useFactory: () => new VietQRInboundAuth({ username: process.env.VIETQR_CALLBACK_USERNAME ?? '', password: process.env.VIETQR_CALLBACK_PASSWORD ?? '', signingKey: process.env.VIETQR_CALLBACK_SIGNING_KEY ?? '' }) },
    { provide: VietQRCallbackService, inject: [AIMSPaymentService], useFactory: (records: AIMSPaymentService) => new VietQRCallbackService(records) },
  ], exports: [AIMSPaymentService, PAYMENT_APPLICATION, PAYMENT_PROVIDERS],
})
export class PaymentsModule {}
