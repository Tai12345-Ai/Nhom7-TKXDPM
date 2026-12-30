import { AIMSException } from '../exceptions/aims.exceptions';
/** Provider-neutral domain errors. Raw responses/credentials must never enter messages. */
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. uncertain cho AIMSPaymentService, PayOrderController và RefundService biết kết quả còn chưa rõ.
 * - Data. Các lớp con cung cấp code/message. ApplicationErrorFilter, VietQRCallbackApi,
 *   AIMSPaymentService, PayOrderController, RefundService đọc hợp đồng lỗi.
 * - DI / phụ thuộc kiểu. Kế thừa AIMSException (nhánh PaymentException trong ExceptionHierarchy / PaymentExceptions).
 *
 * Cohesion - Functional. Chuẩn hóa mã lỗi, thông điệp và trạng thái kết quả chưa xác định của thanh
 * toán.
 */
/**
 * Lab 12 - SOLID · LSP-01 · PIC: Trần Hoài Nam, Ngô Vũ Minh
 * [LSP-01] ĐÃ SỬA. code, httpStatus, uncertain nằm trong hợp đồng AIMSException; nhánh thanh toán chỉ đặt giá trị riêng
 *   (mặc định 503 vì lỗi thuộc dịch vụ thanh toán chứ không phải do khách).
 */
export class PaymentException extends AIMSException {
  override readonly httpStatus: number = 503;
  constructor(private readonly errorCode: string, message: string, override readonly uncertain = false) { super(message); }
  override get code() { return this.errorCode; }
}

export class InvalidPaymentRequestException extends PaymentException {
  override readonly httpStatus: number = 400;
  constructor(code = 'INVALID_PAYMENT', message = 'Thông tin thanh toán không hợp lệ.') { super(code, message); }
}

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. Truyền mã và thông điệp cụ thể cho constructor PaymentException.
 * - DI / phụ thuộc kiểu. Kế thừa hợp đồng lỗi thanh toán của InvalidPaymentRequestException.
 *
 * Cohesion - Functional. Biểu diễn mã lỗi yêu cầu/bằng chứng thanh toán không hợp lệ.
 */
export class InvalidPaymentException extends InvalidPaymentRequestException {
  constructor() { super('INVALID_PAYMENT', 'Thông tin thanh toán không hợp lệ.'); }
}

/**
 * Lab 12 - SOLID · LSP-03 · PIC: Trần Hoài Nam (UC09)
 * [LSP-03] ĐÃ SỬA. Phản hồi sai là lỗi phía cổng thanh toán, nên kế thừa PaymentException (HTTP 502) thay vì nhánh
 *   "yêu cầu của khách không hợp lệ".
 */
export class InvalidProviderResponseException extends PaymentException {
  override readonly httpStatus: number = 502;
  constructor() { super('PROVIDER_RESPONSE_INVALID', 'Phản hồi từ cổng thanh toán không khớp yêu cầu.'); }
}

export class ExchangeQuoteExpiredException extends InvalidPaymentRequestException {
  constructor() { super('EXCHANGE_QUOTE_EXPIRED', 'Tỷ giá quy đổi USD đã hết hạn; vui lòng thử lại sau khi cập nhật tỷ giá.'); }
}

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. Truyền mã và thông điệp cụ thể cho constructor PaymentException.
 * - DI / phụ thuộc kiểu. Kế thừa hợp đồng lỗi thanh toán của PaymentException.
 *
 * Cohesion - Functional. Biểu diễn mã lỗi phương thức thanh toán thiếu cấu hình.
 */
export class PaymentConfigurationException extends PaymentException {
  constructor() { super('PAYMENT_CONFIG', 'Phương thức thanh toán chưa được cấu hình đầy đủ.'); }
}

export class ProviderAuthenticationException extends PaymentException {
  constructor() { super('PAYMENT_AUTH', 'Không thể xác thực dịch vụ thanh toán.'); }
}

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. Truyền mã và thông điệp cụ thể cho constructor PaymentException.
 * - DI / phụ thuộc kiểu. Kế thừa hợp đồng lỗi thanh toán của ProviderAuthenticationException.
 *
 * Cohesion - Functional. Biểu diễn mã lỗi xác thực provider/callback.
 */
export class PaymentAuthenticationException extends ProviderAuthenticationException {}

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. Truyền mã và thông điệp cụ thể cho constructor PaymentException.
 * - DI / phụ thuộc kiểu. Kế thừa hợp đồng lỗi thanh toán của PaymentException.
 *
 * Cohesion - Functional. Biểu diễn mã lỗi thanh toán bị provider từ chối.
 */
export class PaymentDeclinedException extends PaymentException {
  override readonly httpStatus: number = 422;
  constructor() { super('PAYMENT_DECLINED', 'Thanh toán bị từ chối.'); }
}

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. Truyền mã và thông điệp cụ thể cho constructor PaymentException.
 * - DI / phụ thuộc kiểu. Kế thừa hợp đồng lỗi thanh toán của InvalidPaymentRequestException.
 *
 * Cohesion - Functional. Biểu diễn mã lỗi adapter PayPal nhận loại tiền chưa hỗ trợ.
 */
export class UnsupportedCurrencyException extends InvalidPaymentRequestException {
  constructor() { super('UNSUPPORTED_CURRENCY', 'Adapter PayPal hiện chỉ hỗ trợ USD; cần báo giá chuyển đổi rõ ràng cho hóa đơn VND.'); }
}

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Control. Đặt uncertain=true để bên xử lý giữ trạng thái cần đối soát.
 * - Data. Truyền mã và thông điệp cụ thể cho constructor PaymentException.
 * - DI / phụ thuộc kiểu. Kế thừa hợp đồng lỗi thanh toán của PaymentException.
 *
 * Cohesion - Functional. Biểu diễn mã lỗi thanh toán còn chờ xác nhận.
 */
export class PaymentPendingException extends PaymentException {
  constructor() { super('PAYMENT_PENDING', 'Thanh toán đang chờ xác nhận.', true); }
}

/** Khách chưa duyệt trên PayPal nên chắc chắn chưa có tiền; vẫn là một dạng "đang chờ" với mọi nơi bắt lớp cha. */
export class PaymentNotApprovedException extends PaymentPendingException {}

export class ProviderUnavailableException extends PaymentException {
  constructor(message = 'Chưa xác định được kết quả thanh toán; cần đối soát.') { super('PAYMENT_UNKNOWN', message, true); }
}

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Control. Đặt uncertain=true để bên xử lý giữ trạng thái cần đối soát.
 * - Data. Truyền mã và thông điệp cụ thể cho constructor PaymentException.
 * - DI / phụ thuộc kiểu. Kế thừa hợp đồng lỗi thanh toán của ProviderUnavailableException.
 *
 * Cohesion - Functional. Biểu diễn mã lỗi kết quả cần đối soát và bằng chứng tài chính tùy chọn.
 */
export class PaymentOutcomeUnknownException extends ProviderUnavailableException {
  constructor(readonly financialEvidence?: unknown) { super(); }
}

export class PaymentPersistenceException extends PaymentException {
  constructor() { super('PAYMENT_STORAGE', 'Không thể lưu trạng thái giao dịch thanh toán.', true); }
}

/** Cổng lỗi trước khi khách nhận được mã QR/đường dẫn duyệt: khách không thể trả tiền nên được thử lại ngay. */
export class PaymentStartFailedException extends ProviderUnavailableException {
  constructor() { super('Cổng thanh toán đang bận nên chưa tạo được giao dịch. Bạn chưa bị trừ tiền; hãy thử lại hoặc chọn phương thức khác.'); }
}

export class RefundFailedException extends PaymentException {
  override readonly httpStatus: number = 502;
  constructor() { super('REFUND_FAILED', 'Hoàn tiền PayPal thất bại; đã ghi nhận để quản lý xử lý.'); }
}

/**
 * Lỗi HTTP chung cho mọi cổng. Mã lỗi riêng của từng cổng do subsystem đó cung cấp qua ClientOptions.mapIssue.
 * Lab 12 - [OCP-05] ĐÃ SỬA: hàm chung không còn chứa mã lỗi của PayPal.
 */
export function mapProviderError(status: number): PaymentException {
  if (status === 401 || status === 403) return new PaymentAuthenticationException();
  // Do not guess provider-specific codes for insufficient funds. Unmapped 4xx remain generic.
  if (status === 408 || status === 409 || status === 429 || status >= 500) return new PaymentOutcomeUnknownException();
  return new InvalidPaymentException();
}
