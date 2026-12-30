import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from '@nestjs/common';
import { Response } from 'express';
import { AIMSException } from './aims.exceptions';

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. Đọc message (và code, uncertain của PaymentException) để tạo JSON.
 * - External. Dựa vào ArgumentsHost/HttpException của NestJS, Express Response và mã SQLSTATE.
 *   Đây là lớp duy nhất biết HTTP status; các control class chỉ ném AIMSException.
 *
 * Cohesion - Functional. Chuyển lỗi nghiệp vụ, thanh toán và lưu trữ thành một phản hồi HTTP nhất
 * quán.
 */
/**
 * Lab 12 - Design Principles (SOLID) · PIC: Trần Hoài Nam, Ngô Vũ Minh
 *
 * [SRP] Đạt. Chỉ chuyển lỗi thành phản hồi HTTP.
 * [OCP-06][LSP-01] ĐÃ SỬA. Mỗi exception tự khai báo httpStatus, code, uncertain; filter chỉ đọc thuộc tính, thêm exception mới
 *   không phải sửa lớp này và không cần import package payments.
 * [DIP] Phụ thuộc NestJS/Express là chấp nhận được với boundary.
 */
/** SQLSTATE do dữ liệu người gọi gửi lên: ràng buộc, tràn số, ngày sai, ký tự NUL. */
/** Ràng buộc UNIQUE người dùng có thể chạm tới → câu báo chỉ rõ ô cần sửa. */
const DUPLICATE_MESSAGES: Record<string, string> = {
  uq_product_barcode: 'Mã vạch này đã được dùng cho sản phẩm khác.',
  uq_user_email_normalized: 'Email này đã có tài khoản.', UserAccount_email_key: 'Email này đã có tài khoản.',
};
const INPUT_SQLSTATES = ['23502', '23514', '23503', '22P02', '22P05', '22001', '22003', '22007', '22008', '22021'];
/** Câu tiếng Anh do NestJS/Express tự sinh. */
function frameworkMessage(status: number, message: string): string {
  if (/numeric string is expected/.test(message)) return 'Mã trong đường dẫn phải là số nguyên.';
  if (/^Cannot (GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS) /.test(message)) return 'Không tìm thấy đường dẫn này.';
  if (status === 413) return 'Dữ liệu gửi lên quá lớn.';
  if (status === 400 && /JSON|Unexpected|URI|decode/i.test(message)) return 'Dữ liệu gửi lên không đọc được.';
  return message;
}

@Catch()
export class ApplicationErrorFilter implements ExceptionFilter {
  catch(error: any, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    if (error instanceof HttpException) {
      const status = error.getStatus(), body = error.getResponse(), content: any = typeof body === 'string' ? { message: body } : { ...body };
      if (typeof content.message === 'string') content.message = frameworkMessage(status, content.message);
      response.status(status).json(content); return;
    }
    // Lỗi đọc nội dung yêu cầu của Express (body-parser) không phải HttpException nhưng có sẵn mã 4xx.
    if (typeof error?.type === 'string' && error.status >= 400 && error.status < 500) { response.status(error.status).json({ statusCode: error.status, message: frameworkMessage(error.status, 'Unexpected') }); return; }
    if (error instanceof AIMSException) {
      response.status(error.httpStatus).json({ statusCode: error.httpStatus, code: error.code, message: error.message, uncertain: error.uncertain }); return;
    }
    if (error?.code === '23505') { response.status(409).json({ statusCode: 409, message: DUPLICATE_MESSAGES[error.constraint] ?? 'Dữ liệu định danh đã tồn tại.' }); return; }
    if (INPUT_SQLSTATES.includes(error?.code)) { response.status(400).json({ message: 'Dữ liệu gửi lên không hợp lệ.' }); return; }
    console.error('[AIMS 500]', error?.code ?? error?.name ?? 'Error', typeof error?.message === 'string' ? error.message.slice(0, 200) : '');
    response.status(500).json({ message: 'Dịch vụ chưa thể hoàn tất thao tác. Dữ liệu đã ghi nhận vẫn được giữ để xử lý lại.' });
  }
}
