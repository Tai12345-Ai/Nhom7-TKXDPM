/** Provider-neutral domain errors. Raw responses/credentials must never enter messages. */
export class PaymentException extends Error {
  constructor(readonly code: string, message: string, readonly uncertain = false) {
    super(message); this.name = new.target.name;
  }
}
export class InvalidPaymentException extends PaymentException {
  constructor() { super('INVALID_PAYMENT', 'Thông tin thanh toán không hợp lệ.'); }
}
export class PaymentConfigurationException extends PaymentException {
  constructor() { super('PAYMENT_CONFIG', 'Phương thức thanh toán chưa được cấu hình đầy đủ.'); }
}
export class PaymentAuthenticationException extends PaymentException {
  constructor() { super('PAYMENT_AUTH', 'Không thể xác thực dịch vụ thanh toán.'); }
}
export class PaymentDeclinedException extends PaymentException {
  constructor() { super('PAYMENT_DECLINED', 'Thanh toán bị từ chối.'); }
}
export class InsufficientBalanceException extends PaymentException {
  constructor() { super('INSUFFICIENT_BALANCE', 'Số dư không đủ.'); }
}
export class UnsupportedCurrencyException extends PaymentException {
  constructor() { super('UNSUPPORTED_CURRENCY', 'Adapter PayPal hiện chỉ hỗ trợ USD; cần báo giá chuyển đổi rõ ràng cho hóa đơn VND.'); }
}
export class PaymentPendingException extends PaymentException {
  constructor() { super('PAYMENT_PENDING', 'Thanh toán đang chờ xác nhận.', true); }
}
export class PaymentOutcomeUnknownException extends PaymentException {
  constructor(readonly financialEvidence?: unknown) { super('PAYMENT_UNKNOWN', 'Chưa xác định được kết quả thanh toán; cần đối soát.', true); }
}

export function mapProviderError(status: number, body: unknown): PaymentException {
  const issue = (body as { details?: { issue?: string }[] } | null)?.details?.[0]?.issue;
  if (status === 401 || status === 403) return new PaymentAuthenticationException();
  if (issue === 'INSTRUMENT_DECLINED' || issue === 'TRANSACTION_REFUSED') return new PaymentDeclinedException();
  if (issue === 'ORDER_ALREADY_CAPTURED') return new PaymentOutcomeUnknownException();
  // Do not guess provider-specific codes for insufficient funds. Unmapped 4xx remain generic.
  if (status === 408 || status === 409 || status === 429 || status >= 500) return new PaymentOutcomeUnknownException();
  return new InvalidPaymentException();
}
