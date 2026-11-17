import { HttpTransport, PaymentHttpClient } from '../http-client';
import { InvalidPaymentException, PaymentConfigurationException } from '../payment.exceptions';
import { IPaymentQRCode, PaymentRecordPort, QRCode, QRPaymentRequest } from '../payment.types';

export interface VietQRConfig { username: string; password: string; bankCode: string; bankAccount: string; userBankName: string }
export class VietQRPaymentService implements IPaymentQRCode {
  private readonly client: PaymentHttpClient;
  constructor(private readonly config: VietQRConfig, transport: HttpTransport, private readonly records: PaymentRecordPort) {
    this.client = new PaymentHttpClient({ baseUrl: 'https://dev.vietqr.org', tokenPath: '/vqr/api/token_generate', username: config.username, password: config.password, formToken: false }, transport);
  }
  async generateQRCode(request: QRPaymentRequest): Promise<QRCode> {
    const { paymentReference, amountVnd, content } = request;
    if (!/^[A-Za-z0-9]{1,13}$/.test(paymentReference) || !Number.isSafeInteger(amountVnd) || amountVnd <= 0 || !/^[A-Za-z0-9 ]{1,23}$/.test(content)) throw new InvalidPaymentException();
    const { bankCode, bankAccount, userBankName } = this.config;
    if (!bankCode || !bankAccount || !/^[A-Za-z0-9 ]+$/.test(userBankName)) throw new PaymentConfigurationException();
    const data = await this.client.request('/vqr/api/qr/generate-customer', {
      bankCode, bankAccount, userBankName, content, amount: amountVnd, orderId: paymentReference, qrType: 0, transType: 'C',
    });
    // Never treat transactionId from QR creation as evidence of a completed transfer.
    if (!data || !/^\d+$/.test(String(data.amount)) || String(Number(data.amount)) !== String(amountVnd) || data.orderId !== paymentReference || data.bankAccount !== bankAccount || typeof data.qrCode !== 'string' || !data.qrCode || typeof data.content !== 'string' || !data.content || typeof data.transactionRefId !== 'string' || !data.transactionRefId) throw new InvalidPaymentException();
    return {
      state: 'PENDING', qrCode: data.qrCode, qrLink: data.qrLink,
      qrReference: data.transactionRefId, bankAccount, content: data.content, amountVnd, paymentReference,
    };
  }
  checkPaymentStatus(invoiceId: number, sessionId: string) { return this.records.readStatus(invoiceId, sessionId); }
}
