import { InvalidPaymentException } from '../payment.exceptions';
import { VerifiedPayment } from '../payment.types';
export interface ExpectedQRPayment { gateway: string; paymentReference: string; amountVnd: number; bankAccount: string; content: string }
export interface PaymentEvidencePort {
  findPending(reference: string): Promise<ExpectedQRPayment | null>;
  recordSuccessIfNew(payment: VerifiedPayment): Promise<{ outcome: 'RECORDED' | 'ALREADY_RECORDED' | 'REJECTED'; receipt: string }>;
  recordRejected?(payload: unknown, reason: string): Promise<void>;
}
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Stamp. AIMSPaymentService.findPending trả PaymentAttempt rộng hơn hợp đồng ExpectedQRPayment.
 *   Callback kiểm tra gateway, reference, amount, bank account, content.
 * - Data. Qua PaymentEvidencePort, findPending nhận reference và recordSuccessIfNew nhận bằng chứng
 *   đã chuẩn hóa. InvalidPaymentException báo payload lệch hoặc bị từ chối.
 * - External. transactionSync nhận JSON tên trường và kiểu thời gian theo VietQR. Định dạng
 *   callback dừng tại adapter.
 *
 * Cohesion - Sequential. Lấy kỳ vọng theo mã tham chiếu, đối chiếu giao dịch, chuyển sang
 * VerifiedPayment và dùng receipt để tạo phản hồi.
 */
export class VietQRCallbackService {
  constructor(private readonly records: PaymentEvidencePort) {}
  async transactionSync(payload: any) {
    const fields = ['bankaccount', 'content', 'transactionid', 'referencenumber', 'orderId'];
    if (!payload || fields.some(k => typeof payload[k] !== 'string' || !payload[k].trim() || payload[k].length > (k === 'content' ? 255 : 100)) || !Number.isSafeInteger(payload.amount) || payload.amount <= 0 || !Number.isSafeInteger(payload.transactiontime) || !Number.isFinite(new Date(payload.transactiontime).getTime())) throw new InvalidPaymentException();
    const expected = await this.records.findPending(payload.orderId);
    if (!expected || expected.gateway !== 'VIETQR' || payload.orderId !== expected.paymentReference || payload.amount !== expected.amountVnd || payload.bankaccount !== expected.bankAccount || payload.content !== expected.content || payload.transType !== 'C') {
      await this.records.recordRejected?.(payload, 'CALLBACK_MISMATCH');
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
}
