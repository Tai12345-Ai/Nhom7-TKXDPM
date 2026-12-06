import { HttpTransport } from '../http-client';
import { IPaymentQRCode, IPaymentRecordPort, QRCode, QRPaymentRequest } from '../payment.types';
import { VietQRApiClient } from './vietqr-api-client';
import { VietQRConfig, VietQRPaymentMapper } from './vietqr-payment.mapper';
export type { VietQRConfig } from './vietqr-payment.mapper';

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. generateQRCode nhận QRPaymentRequest; checkPaymentStatus nhận invoiceId, sessionId.
 * - DI. Facade của VietQRSubsystem: dùng VietQRApiClient (HTTP) và VietQRPaymentMapper (ánh xạ/kiểm
 *   tra); đọc trạng thái qua interface IPaymentRecordPort (không gọi thẳng AIMSPaymentService).
 *
 * Cohesion - Functional. Hiện thực IPaymentQRCode. Trước đây lớp vừa gọi HTTP, vừa dựng body, vừa
 * kiểm tra phản hồi; nay ba việc nằm ở ba lớp như class diagram VietQRSubsystem.
 */
export class VietQRPaymentService implements IPaymentQRCode {
  private readonly client: VietQRApiClient;
  private readonly mapper = new VietQRPaymentMapper();
  constructor(private readonly config: VietQRConfig, transport: HttpTransport, private readonly records: Pick<IPaymentRecordPort, 'readStatus'>) {
    this.client = new VietQRApiClient(config, transport);
  }
  async generateQRCode(request: QRPaymentRequest): Promise<QRCode> {
    const body = this.mapper.build(request, this.config);
    return this.mapper.mapQRCode(await this.client.generate(body), body);
  }
  checkPaymentStatus(invoiceId: number, sessionId: string) { return this.records.readStatus(invoiceId, sessionId); }
}
