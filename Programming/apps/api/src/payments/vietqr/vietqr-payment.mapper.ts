import { InvalidPaymentRequestException, InvalidProviderResponseException, PaymentConfigurationException } from '../payment.exceptions';
import { QRCode, QRPaymentRequest } from '../payment.types';
import { VietQRGenerateRequest } from './vietqr-api-client';

export interface VietQRConfig { username: string; password: string; bankCode: string; bankAccount: string; userBankName: string; apiBaseUrl?: string }

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling - Data. build nhận QRPaymentRequest và cấu hình tài khoản nhận; mapQRCode nhận phản hồi
 * VietQR và đúng request đã gửi để đối chiếu.
 *
 * Cohesion - Functional. Chuyển đổi và kiểm tra hai chiều giữa hợp đồng AIMS (QRPaymentRequest/QRCode)
 * và wire format VietQR: orderId ≤ 13 (chữ hoa/số), content ≤ 23 ký tự ASCII; phản hồi phải khớp amount,
 * orderId, bankAccount và có transactionRefId.
 */
export class VietQRPaymentMapper {
  build(request: QRPaymentRequest, config: Pick<VietQRConfig, 'bankCode' | 'bankAccount' | 'userBankName'>): VietQRGenerateRequest {
    const { paymentReference, amountVnd, content } = request;
    if (!/^[A-Z0-9]{1,13}$/.test(paymentReference) || !Number.isSafeInteger(amountVnd) || amountVnd <= 0 || !/^[A-Za-z0-9 ]{1,23}$/.test(content)) throw new InvalidPaymentRequestException();
    const { bankCode, bankAccount, userBankName } = config;
    if (!bankCode || !bankAccount || !/^[A-Za-z0-9 ]+$/.test(userBankName)) throw new PaymentConfigurationException();
    return { bankCode, bankAccount, userBankName, content, amount: amountVnd, orderId: paymentReference, qrType: 0, transType: 'C' };
  }
  mapQRCode(data: any, expected: VietQRGenerateRequest): QRCode {
    // Never treat transactionId from QR creation as evidence of a completed transfer.
    if (!data || !/^\d+$/.test(String(data.amount)) || String(Number(data.amount)) !== String(expected.amount) || data.orderId !== expected.orderId
      || data.bankAccount !== expected.bankAccount || typeof data.qrCode !== 'string' || !data.qrCode || typeof data.content !== 'string' || !data.content
      || typeof data.transactionRefId !== 'string' || !data.transactionRefId) throw new InvalidProviderResponseException();
    return { state: 'PENDING', qrCode: data.qrCode, qrLink: data.qrLink, qrReference: data.transactionRefId,
      bankAccount: expected.bankAccount, content: data.content, amountVnd: expected.amount, paymentReference: expected.orderId };
  }
}
