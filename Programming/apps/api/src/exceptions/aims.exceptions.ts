/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling - Data. Mỗi exception chỉ mang message (và code với PaymentException). Control class ném
 * exception nghiệp vụ, không phụ thuộc lớp HTTP của NestJS. Chỉ ApplicationErrorFilter ánh xạ sang
 * HTTP status.
 *
 * Cohesion - Functional. Cây exception nghiệp vụ AIMS theo class diagram ExceptionHierarchy (Lab 06).
 */
/**
 * Lab 12 - SOLID · PIC: cả nhóm
 * [LSP-01] ĐÃ SỬA. code, httpStatus và uncertain là hợp đồng của lớp cha; lớp con chỉ đặt giá trị. ApplicationErrorFilter và
 *   OutboxDispatcher dùng đa hình nên không cần biết PaymentException hay lớp con nào khác.
 */
export abstract class AIMSException extends Error {
  /** Mã HTTP mà boundary trả về khi lỗi này thoát ra ngoài. */
  readonly httpStatus: number = 400;
  /** true khi chưa biết kết quả ở hệ thống bên ngoài, cần đối soát thay vì coi là thất bại. */
  readonly uncertain: boolean = false;
  constructor(message: string) { super(message); this.name = new.target.name; }
  /** Mã lỗi ổn định cho nhật ký và phản hồi. */
  get code(): string { return this.name; }
}
/** Input that violates a business rule or format (HTTP 400). */
export class InvalidInputException extends AIMSException {}
export class InvalidDeliveryInfoException extends InvalidInputException {}
export class InvalidPriceException extends InvalidInputException {}
export class DeletionQuotaExceededException extends InvalidInputException {}
/** Requested quantity cannot be served from available (unreserved) stock (HTTP 409). */
export class InsufficientStockException extends AIMSException { override readonly httpStatus: number = 409; }
/** Invoice, order, cart or payment is not in a state that allows the operation (HTTP 409). */
export class InvalidOrderStateException extends AIMSException { override readonly httpStatus: number = 409; }
export class ResourceNotFoundException extends AIMSException { override readonly httpStatus: number = 404; }
/** Caller identity is missing or invalid (HTTP 401). */
export class AuthenticationException extends AIMSException { override readonly httpStatus: number = 401; }
/** Caller is authenticated but lacks the required role (HTTP 403). */
export class AuthorizationException extends AIMSException { override readonly httpStatus: number = 403; }
