import { Body, Controller, Get, Headers, HttpCode, Param, ParseIntPipe, Post, Req, Res, UnauthorizedException, UseGuards } from '@nestjs/common';
import { IsString, Length } from 'class-validator';
import { Response } from 'express';
import { CustomerGuard, CustomerRequest } from '../session/customer-session';
import { PayOrderController } from './pay-order.controller';
import { PaymentAuthenticationException, PaymentException, PaymentPersistenceException } from './payment.exceptions';
import { VietQRCallbackService } from './vietqr/callback.service';
import { VietQRInboundAuth } from './vietqr/inbound-auth';

/** Lab 11 - Cohesion Functional: ràng buộc dữ liệu trả về từ PayPal (order id + state một lần). */
class CaptureInput { @IsString() @Length(1, 100) providerOrderId!: string; @IsString() @Length(1, 200) state!: string; }

/**
 * Boundary HTTP cho QRPaymentScreen, PayPalRedirectScreen, InvoiceScreen.
 *
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling - Data. Chỉ chuyển sessionId, invoiceId, providerOrderId, state tới PayOrderController.
 * Route /vietqr và /paypal thay cho /initiate {gateway} (control coupling qua cờ chọn phương thức).
 * Không còn tự đọc process.env hay dựng HTTP client để gọi VietQR (đã chuyển vào VietQRSandboxSimulator).
 *
 * Cohesion - Communicational. Các endpoint cùng thao tác trên thanh toán của một hóa đơn.
 */
@Controller('payments')
export class PaymentApi {
  constructor(private readonly payOrder: PayOrderController) {}
  @Get('methods') methods() { return this.payOrder.getPaymentMethods(); }
  @Post('invoices/:id/vietqr') @UseGuards(CustomerGuard)
  generateQRCode(@Req() req: CustomerRequest, @Param('id', ParseIntPipe) id: number) { return this.payOrder.generateQRCode(req.sessionId, id); }
  @Post('invoices/:id/paypal') @UseGuards(CustomerGuard)
  startPayPal(@Req() req: CustomerRequest, @Param('id', ParseIntPipe) id: number) { return this.payOrder.startPayPalPayment(req.sessionId, id); }
  @Post('invoices/:id/paypal/capture') @UseGuards(CustomerGuard)
  confirmPayPal(@Req() req: CustomerRequest, @Param('id', ParseIntPipe) id: number, @Body() input: CaptureInput) { return this.payOrder.confirmPayPalPayment(req.sessionId, id, input.providerOrderId, input.state); }
  @Post('invoices/:id/paypal/cancel') @HttpCode(200) @UseGuards(CustomerGuard)
  cancelPayPal(@Req() req: CustomerRequest, @Param('id', ParseIntPipe) id: number) { return this.payOrder.cancelPayPalPayment(req.sessionId, id); }
  @Post('invoices/:id/vietqr/cancel') @HttpCode(200) @UseGuards(CustomerGuard)
  cancelQRCode(@Req() req: CustomerRequest, @Param('id', ParseIntPipe) id: number) { return this.payOrder.cancelQRCode(req.sessionId, id); }
  @Get('invoices/:id/status') @UseGuards(CustomerGuard)
  status(@Req() req: CustomerRequest, @Param('id', ParseIntPipe) id: number) { return this.payOrder.checkPaymentStatus(req.sessionId, id); }
  @Post('invoices/:id/vietqr/test-callback') @HttpCode(202) @UseGuards(CustomerGuard)
  simulate(@Req() req: CustomerRequest, @Param('id', ParseIntPipe) id: number) { return this.payOrder.simulateSandboxPayment(req.sessionId, id); }
}

const CALLBACK_STATUS: Record<string, number> = { PAYMENT_AUTH: 401, INVALID_PAYMENT: 400 };
/**
 * VietQRCallbackApi — API do AIMS cung cấp cho VietQR gọi vào.
 *
 * Lab 11 - Coupling - Data: chỉ chuyển header Authorization và payload. Cohesion - Functional:
 * cấp token và nhận transaction-sync theo đặc tả VietQR (định dạng lỗi riêng của VietQR).
 */
@Controller()
export class VietQRCallbackApi {
  constructor(private readonly auth: VietQRInboundAuth, private readonly callbacks: VietQRCallbackService) {}
  @Post('token_generate') @HttpCode(200)
  token(@Headers('authorization') authorization: string) {
    try { return this.auth.issueToken(authorization); }
    catch (error) {
      // Bên gọi sai mật khẩu là 401; 503 chỉ dành cho lỗi cấu hình/cổng phía AIMS.
      if (error instanceof PaymentAuthenticationException) throw new UnauthorizedException({ code: error.code, message: 'Sai thông tin xác thực.' });
      throw error;
    }
  }
  @Post('bank/api/transaction-sync')
  async transactionSync(@Headers('authorization') authorization: string, @Body() payload: unknown, @Res() response: Response) {
    try { this.auth.verifyBearer(authorization); response.status(200).json(await this.callbacks.process(payload)); }
    catch (error) {
      const code = (error instanceof PaymentException ? error : new PaymentPersistenceException()).code;
      response.status(CALLBACK_STATUS[code] ?? 503).json({ error: true, errorReason: code, toastMessage: 'Transaction was not accepted', object: null });
    }
  }
}
