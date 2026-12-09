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
 * [LSP] Các lớp con hiện tại (InvalidInput, InsufficientStock, ...) đều thay thế được lớp cha. Riêng nhánh
 *   PaymentException thêm code/uncertain ngoài hợp đồng (LSP-01). → Cải tiến: khai báo tại đây
 *   `readonly code: string` và `readonly httpStatus: number` để mọi client dùng đa hình.
 */
export abstract class AIMSException extends Error {
  constructor(message: string) { super(message); this.name = new.target.name; }
}
/** Input that violates a business rule or format (HTTP 400). */
export class InvalidInputException extends AIMSException {}
export class InvalidDeliveryInfoException extends InvalidInputException {}
export class InvalidPriceException extends InvalidInputException {}
export class DeletionQuotaExceededException extends InvalidInputException {}
/** Requested quantity cannot be served from available (unreserved) stock (HTTP 409). */
export class InsufficientStockException extends AIMSException {}
/** Invoice, order, cart or payment is not in a state that allows the operation (HTTP 409). */
export class InvalidOrderStateException extends AIMSException {}
export class ResourceNotFoundException extends AIMSException {}
/** Caller identity is missing or invalid (HTTP 401). */
export class AuthenticationException extends AIMSException {}
/** Caller is authenticated but lacks the required role (HTTP 403). */
export class AuthorizationException extends AIMSException {}
