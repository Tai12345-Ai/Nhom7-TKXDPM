import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from '@nestjs/common';
import { Response } from 'express';
import {
  AIMSException, AuthenticationException, AuthorizationException, InsufficientStockException, InvalidInputException,
  InvalidOrderStateException, ResourceNotFoundException,
} from './aims.exceptions';
import { PaymentException } from '../payments/payment.exceptions';

/** Business exception family -> HTTP status. First matching base class wins. */
const STATUS_BY_FAMILY: [new (...args: any[]) => AIMSException, number][] = [
  [InvalidInputException, 400], [AuthenticationException, 401], [AuthorizationException, 403],
  [ResourceNotFoundException, 404], [InsufficientStockException, 409], [InvalidOrderStateException, 409],
];
const PAYMENT_STATUS: Record<string, number> = {
  INVALID_PAYMENT: 400, UNSUPPORTED_CURRENCY: 400, EXCHANGE_QUOTE_EXPIRED: 400, PAYMENT_DECLINED: 422, REFUND_FAILED: 502,
};

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. Đọc message (và code, uncertain của PaymentException) để tạo JSON.
 * - External. Dựa vào ArgumentsHost/HttpException của NestJS, Express Response và mã SQLSTATE.
 *   Đây là lớp duy nhất biết HTTP status; các control class chỉ ném AIMSException.
 *
 * Cohesion - Functional. Chuyển lỗi nghiệp vụ, thanh toán và lưu trữ thành một phản hồi HTTP nhất
 * quán. Ánh xạ dùng bảng dữ liệu theo lớp exception thay cho chuỗi điều kiện theo mã lỗi.
 */
/**
 * Lab 12 - Design Principles (SOLID) · PIC: Trần Hoài Nam, Ngô Vũ Minh
 *
 * [SRP] Đạt. Chỉ chuyển lỗi thành phản hồi HTTP.
 * [OCP-06] VI PHẠM. PAYMENT_STATUS ánh xạ theo chuỗi code và chuỗi if instanceof; thêm mã lỗi thanh toán
 *   hoặc họ exception mới phải sửa filter. → Cải tiến: mỗi exception tự khai báo httpStatus (đa hình).
 * [LSP-01] VI PHẠM (phía dùng). Phải kiểm tra PaymentException trước AIMSException vì lớp con không tuân
 *   hợp đồng ánh xạ STATUS_BY_FAMILY của lớp cha.
 * [DIP] Phụ thuộc NestJS/Express là chấp nhận được với boundary; import PaymentException (payments) sẽ bỏ
 *   được sau khi sửa LSP-01.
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
    // Lab 12 [LSP-01][OCP-06]: phải biết lớp con trước lớp cha; nên dùng error.httpStatus đa hình.
    if (error instanceof PaymentException) {
      response.status(PAYMENT_STATUS[error.code] ?? 503).json({ code: error.code, message: error.message, uncertain: error.uncertain }); return;
    }
    if (error instanceof AIMSException) {
      const status = STATUS_BY_FAMILY.find(([family]) => error instanceof family)?.[1] ?? 400;
      response.status(status).json({ statusCode: status, message: error.message }); return;
    }
    if (error?.code === '23505') { response.status(409).json({ statusCode: 409, message: DUPLICATE_MESSAGES[error.constraint] ?? 'Dữ liệu định danh đã tồn tại.' }); return; }
    if (INPUT_SQLSTATES.includes(error?.code)) { response.status(400).json({ message: 'Dữ liệu gửi lên không hợp lệ.' }); return; }
    console.error('[AIMS 500]', error?.code ?? error?.name ?? 'Error', typeof error?.message === 'string' ? error.message.slice(0, 200) : '');
    response.status(500).json({ message: 'Dịch vụ chưa thể hoàn tất thao tác. Dữ liệu đã ghi nhận vẫn được giữ để xử lý lại.' });
  }
}
