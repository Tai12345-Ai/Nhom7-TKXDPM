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
/**
 * Lab 12 - Design Principles (SOLID) · PIC: Trần Hoài Nam (UC09)
 *
 * [SRP] Đạt. Facade VietQRSubsystem: dựng body (mapper) → gọi API (client) → kiểm tra phản hồi.
 * [OCP][LSP] Đạt. Hiện thực IPaymentQRCode, thay thế được bằng double trong test.
 * [ISP-02] VI PHẠM. Phải hiện thực checkPaymentStatus không client nào dùng, kéo theo phụ thuộc
 *   IPaymentRecordPort (dữ liệu AIMS) vào subsystem cổng. → Cải tiến: bỏ method khỏi IPaymentQRCode.
 * [DIP-03] ĐÃ CẢI TIẾN. Constructor hỗ trợ inject VietQRApiClient và VietQRPaymentMapper tùy chọn
 *   (giữ mặc định tương thích ngược khi chưa truyền deps).
 */
/**
 * Design Pattern - Object Adapter.
 * Target: IPaymentQRCode; Adapter: VietQRPaymentService; Client: VietQRPaymentMethod.
 * VietQRApiClient is the Adaptee and VietQRPaymentMapper translates/validates its wire contract.
 * The client receives AIMS QRCode data without knowing VietQR's request/response field names.
 * checkPaymentStatus still reads AIMS records, a documented ISP limit of the current Target.
 */
export class VietQRPaymentService implements IPaymentQRCode {
  private readonly client: VietQRApiClient;
  private readonly mapper: VietQRPaymentMapper;
  constructor(
    private readonly config: VietQRConfig,
    transport: HttpTransport,
    private readonly records: Pick<IPaymentRecordPort, 'readStatus'>,
    deps?: { client?: VietQRApiClient; mapper?: VietQRPaymentMapper },
  ) {
    this.client = deps?.client ?? new VietQRApiClient(config, transport);
    this.mapper = deps?.mapper ?? new VietQRPaymentMapper();
  }
  async generateQRCode(request: QRPaymentRequest): Promise<QRCode> {
    const body = this.mapper.build(request, this.config);
    return this.mapper.mapQRCode(await this.client.generate(body), body);
  }
  // Lab 12 [ISP-02]: method bị interface ép hiện thực, không client nào gọi.
  checkPaymentStatus(invoiceId: number, sessionId: string) { return this.records.readStatus(invoiceId, sessionId); }
}
