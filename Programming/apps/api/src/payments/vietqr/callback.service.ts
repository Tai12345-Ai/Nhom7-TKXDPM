import { InvalidPaymentException } from '../payment.exceptions';
import { IPaymentRecordPort, PendingPayment } from '../payment.types';

/** VietQR transaction-sync body; field names are the official lower-case JSON names. */
export interface VietQRCallbackPayload {
  bankaccount: string; content: string; transactionid: string; referencenumber: string; orderId: string;
  amount: number; transactiontime: number; transType: string;
}
export interface CallbackAck { error: false; errorReason: null; toastMessage: string; object: { reftransactionid: string } }

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. process nhận payload VietQR; matchPayment nhận payload và PendingPayment cần đối chiếu.
 * - DI. Chỉ phụ thuộc ba operation của IPaymentRecordPort (findPending, recordSuccessIfNew,
 *   recordRejected). Đã bỏ interface trùng PaymentEvidencePort/ExpectedQRPayment.
 * - External. Tên trường JSON và kiểu thời gian theo VietQR; định dạng này dừng tại subsystem.
 *
 * Cohesion - Sequential. Kiểm tra định dạng → lấy attempt đang chờ → đối chiếu (matchPayment) →
 * chuyển thành VerifiedPayment → ghi idempotent → tạo CallbackAck.
 */
/**
 * Lab 12 - SOLID · PIC: Trần Hoài Nam (UC09)
 * [SRP] Đạt. Xử lý một callback transaction-sync. [OCP][LSP] Đạt.
 * [ISP] Đạt ở phía dùng: chỉ phụ thuộc 3 operation (Pick) - nên khai báo thành interface vai trò (ISP-04).
 * [DIP] Đạt. Constructor nhận abstraction IPaymentRecordPort, không biết Database hay AIMSPaymentService.
 */
export class VietQRCallbackService {
  constructor(private readonly records: Pick<IPaymentRecordPort, 'findPending' | 'recordSuccessIfNew' | 'recordRejected'>) {}

  async process(payload: any): Promise<CallbackAck> {
    if (!this.wellFormed(payload)) throw new InvalidPaymentException();
    const pending = await this.records.findPending(payload.orderId);
    if (!pending || !this.matchPayment(payload, pending)) {
      await this.records.recordRejected(payload, 'CALLBACK_MISMATCH');
      throw new InvalidPaymentException();
    }
    const result = await this.records.recordSuccessIfNew({
      gateway: 'VIETQR', paymentReference: payload.orderId, providerTransactionId: payload.transactionid,
      amount: String(payload.amount), currency: 'VND', content: payload.content,
      referenceNumber: payload.referencenumber, transactionDateTime: new Date(payload.transactiontime).toISOString(),
    });
    if (result.outcome === 'REJECTED') throw new InvalidPaymentException();
    return { error: false, errorReason: null, toastMessage: 'Transaction processed', object: { reftransactionid: result.receipt } };
  }

  private wellFormed(payload: any): payload is VietQRCallbackPayload {
    const fields = ['bankaccount', 'content', 'transactionid', 'referencenumber', 'orderId'];
    return Boolean(payload) && !fields.some(k => typeof payload[k] !== 'string' || !payload[k].trim() || payload[k].length > (k === 'content' ? 255 : 100))
      && Number.isSafeInteger(payload.amount) && payload.amount > 0 && Number.isSafeInteger(payload.transactiontime) && Number.isFinite(new Date(payload.transactiontime).getTime());
  }

  /** Every financial field must match the pending attempt; no partial acceptance. */
  matchPayment(payload: VietQRCallbackPayload, pending: PendingPayment): boolean {
    return pending.gateway === 'VIETQR' && payload.orderId === pending.paymentReference && payload.amount === pending.amountVnd
      && payload.bankaccount === pending.bankAccount && payload.content === pending.content && payload.transType === 'C';
  }
}
