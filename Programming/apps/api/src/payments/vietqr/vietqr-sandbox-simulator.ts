import { HttpTransport } from '../http-client';
import { IVietQRSandboxTool, SandboxPayment } from '../payment.types';
import { VietQRApiClient } from './vietqr-api-client';

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling - Data. simulatePayment nhận đúng tài khoản, nội dung, số tiền của QR đang chờ.
 *
 * Cohesion - Functional. Chỉ yêu cầu VietQR sandbox gọi lại transactionSync (SD SimulateSandboxPayment).
 * Kết quả của lời gọi này không bao giờ được coi là bằng chứng thanh toán.
 */
/**
 * Lab 12 - SOLID · PIC: Trần Hoài Nam (UC09)
 * [SRP][OCP][LSP][ISP] Đạt (một operation simulatePayment theo IVietQRSandboxTool).
 * [DIP-03] VI PHẠM nhẹ. Tự new VietQRApiClient; hai lớp VietQR tạo hai client và hai cache token riêng.
 *   → Cải tiến: inject một VietQRApiClient dùng chung.
 */
export class VietQRSandboxSimulator implements IVietQRSandboxTool {
  private readonly client: VietQRApiClient;
  private readonly bankCode: string;
  constructor(config: { username: string; password: string; bankCode: string }, transport: HttpTransport) {
    this.client = new VietQRApiClient(config, transport);
    this.bankCode = config.bankCode;
  }
  async simulatePayment(pending: SandboxPayment) {
    await this.client.triggerTestCallback({ bankAccount: pending.bankAccount, content: pending.content, amount: pending.amountVnd, transType: 'C', bankCode: this.bankCode });
  }
}
