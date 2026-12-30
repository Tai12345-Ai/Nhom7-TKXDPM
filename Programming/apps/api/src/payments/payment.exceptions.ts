import { AIMSException } from '../exceptions/aims.exceptions';
/** Provider-neutral domain errors. Raw responses/credentials must never enter messages. */
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Control. uncertain được AIMSPaymentService, PayOrderController và OrderReviewService dùng khi chọn chuyển trạng thái.
 *   code tham gia ánh xạ HTTP.
 * - Data. Các lớp con cung cấp code/message. ApplicationErrorFilter, VietQRCallbackApi,
 *   AIMSPaymentService, PayOrderController, OrderReviewService đọc hợp đồng lỗi.
 * - DI / phụ thuộc kiểu. Kế thừa AIMSException (nhánh PaymentException trong ExceptionHierarchy / PaymentExceptions).
 *
 * Cohesion - Functional. Chuẩn hóa mã lỗi, thông điệp và trạng thái kết quả chưa xác định của thanh
 * toán.
 */
/**
 * Lab 12 - SOLID · LSP-01 · PIC: Trần Hoài Nam, Ngô Vũ Minh
 * [LSP-01] VI PHẠM. PaymentException thêm code/uncertain và cần HTTP status khác (503 khi chưa ánh xạ)
 *   nhưng AIMSException không có hợp đồng này. Client của lớp cha (ApplicationErrorFilter, OutboxDispatcher)
 *   phải instanceof PaymentException trước; nếu chỉ xử lý như AIMSException thì lỗi thanh toán chưa xác định
 *   rơi vào nhánh mặc định 400 → client phải biết lớp con (trái định nghĩa LSP trong bài giảng).
 *   → Cải tiến: đưa code, httpStatus, uncertain (mặc định false) vào AIMSException; lớp con override giá trị.
 */
export class PaymentException extends AIMSException {
  constructor(readonly code: string, message: string, readonly uncertain = false) { super(message); }
}

export class InvalidPaymentRequestException extends PaymentException {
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
 * [LSP-03] VI PHẠM. Lớp cha InvalidPaymentRequestException nghĩa là yêu cầu phía khách sai (HTTP 400,
 *   uncertain=false). Lớp con lại biểu diễn phản hồi sai của cổng thanh toán (lỗi phía provider); client
 *   xử lý theo lớp cha sẽ báo lỗi do khách. → Cải tiến: kế thừa PaymentException với code
 *   PROVIDER_RESPONSE_INVALID (HTTP 502), không kế thừa nhánh lỗi yêu cầu.
 */
export class InvalidProviderResponseException extends InvalidPaymentRequestException {
  constructor() { super('INVALID_PAYMENT', 'Phản hồi từ cổng thanh toán không khớp yêu cầu.'); }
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
  constructor() { super('REFUND_FAILED', 'Hoàn tiền PayPal thất bại; đã ghi nhận để quản lý xử lý.'); }
}

/**
 * Lab 12 - SOLID · OCP-05 · PIC: Ngô Vũ Minh, Trần Hoài Nam
 * [OCP-05][SRP] VI PHẠM. Hàm dùng chung cho mọi subsystem (PaymentHttpClient) nhưng chứa mã lỗi riêng
 *   của PayPal (INSTRUMENT_DECLINED, ORDER_ALREADY_CAPTURED...). Thêm ánh xạ lỗi VietQR phải sửa hàm
 *   chung và test lại cả PayPal. → Cải tiến: interface ProviderErrorMapper truyền qua ClientOptions
 *   (PayPalErrorMapper, VietQRErrorMapper); PaymentHttpClient chỉ gọi mapper được inject.
 */
export function mapProviderError(status: number, body: unknown): PaymentException {
  const issue = (body as { details?: { issue?: string }[] } | null)?.details?.[0]?.issue;
  if (status === 401 || status === 403) return new PaymentAuthenticationException();
  if (issue === 'INSTRUMENT_DECLINED' || issue === 'TRANSACTION_REFUSED') return new PaymentDeclinedException();
  if (issue === 'ORDER_ALREADY_CAPTURED' || issue === 'CAPTURE_FULLY_REFUNDED') return new PaymentOutcomeUnknownException();
  // Do not guess provider-specific codes for insufficient funds. Unmapped 4xx remain generic.
  if (status === 408 || status === 409 || status === 429 || status >= 500) return new PaymentOutcomeUnknownException();
  return new InvalidPaymentException();
}
