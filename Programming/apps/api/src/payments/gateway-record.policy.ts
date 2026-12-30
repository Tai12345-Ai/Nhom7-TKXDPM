import { PaymentConfigurationException } from './payment.exceptions';
import { CardPaymentSession, Gateway, QRCode, VerifiedPayment } from './payment.types';

/**
 * Design Pattern - Strategy (UC09, UC10). Phần khác nhau giữa các cổng khi AIMSPaymentService ghi nhận thanh toán:
 * cột nào của phiên cần lưu, bằng chứng nào khớp với lượt thanh toán, có nhận tiền về muộn hay không.
 * PaymentMethodStrategy lo bước khởi tạo; policy này lo bước ghi nhận. Thêm cổng (ví dụ thẻ nội địa) thì thêm một policy.
 *
 * Lab 11 - Coupling Data. Cohesion Functional.
 * Lab 12 - [OCP-01] ĐÃ SỬA phần ghi nhận: AIMSPaymentService không còn if theo VIETQR/PAYPAL.
 */
export interface GatewayRecordPolicy {
  /** Cột của PaymentAttempt lưu dữ liệu phiên mà cổng trả về. */
  sessionColumns(session: QRCode | CardPaymentSession): Record<string, string>;
  /** Điều kiện khớp riêng của cổng, chạy sau khi đã khớp cổng, loại tiền và số tiền. */
  matches(attempt: any, payment: VerifiedPayment): boolean;
  /** Chuyển khoản ngân hàng có thể đến sau khi mã hết hạn; thẻ thì không. */
  readonly acceptsLateTransfer: boolean;
}
export class VietQRRecordPolicy implements GatewayRecordPolicy {
  readonly acceptsLateTransfer = true;
  sessionColumns(session: QRCode) { return { qrCode: session.qrCode, qrReference: session.qrReference, bankAccount: session.bankAccount, content: session.content }; }
  matches(attempt: any, payment: VerifiedPayment) { return payment.content === attempt.content; }
}
export class PayPalRecordPolicy implements GatewayRecordPolicy {
  readonly acceptsLateTransfer = false;
  sessionColumns(session: CardPaymentSession) { return { providerOrderId: session.providerOrderId, approvalUrl: session.approvalUrl }; }
  matches(attempt: any, payment: VerifiedPayment) { return payment.providerOrderId === attempt.providerOrderId && payment.captureId === payment.providerTransactionId; }
}
/** Thiếu một cổng thì TypeScript báo lỗi ngay ở đây. */
const POLICIES: Record<Gateway, GatewayRecordPolicy> = { VIETQR: new VietQRRecordPolicy(), PAYPAL: new PayPalRecordPolicy() };
export function recordPolicyFor(gateway: string): GatewayRecordPolicy {
  if (!Object.hasOwn(POLICIES, gateway)) throw new PaymentConfigurationException();
  return POLICIES[gateway as Gateway];
}
