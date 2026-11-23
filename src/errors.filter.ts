import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from '@nestjs/common';
import { Response } from 'express';
import { PaymentException } from './payments/payment.exceptions';
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Control. Mã PaymentException.code quyết định HTTP status và lỗi SQLSTATE cũng được ánh xạ theo
 *   code.
 * - Data. Đọc code, message và uncertain từ PaymentException để tạo JSON.
 * - External. Dựa vào ArgumentsHost/HttpException của NestJS, Express Response và mã lỗi
 *   PostgreSQL.
 *
 * Cohesion - Functional. Chuyển lỗi ứng dụng, thanh toán và lưu trữ thành một phản hồi HTTP nhất
 * quán.
 */
@Catch()
export class ApplicationErrorFilter implements ExceptionFilter {
  catch(error: any, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    if (error instanceof HttpException) { const body = error.getResponse(); response.status(error.getStatus()).json(typeof body === 'string' ? { message: body } : body); return; }
    if (error instanceof PaymentException) {
      const status = error.code === 'INVALID_PAYMENT' || error.code === 'UNSUPPORTED_CURRENCY' ? 400 : error.code === 'PAYMENT_DECLINED' ? 422 : 503;
      response.status(status).json({ code: error.code, message: error.message, uncertain: error.uncertain }); return;
    }
    if (error?.code === '23505') { response.status(409).json({ message: 'Dữ liệu định danh đã tồn tại.' }); return; }
    if (['23502', '23514', '23503', '22P02'].includes(error?.code)) { response.status(400).json({ message: 'Dữ liệu vi phạm ràng buộc lưu trữ.' }); return; }
    response.status(500).json({ message: 'Dịch vụ chưa thể hoàn tất thao tác. Dữ liệu đã ghi nhận vẫn được giữ để xử lý lại.' });
  }
}
