import { Inject, Injectable } from '@nestjs/common';
import { Database } from '../infrastructure/database';
import { EMAIL_SENDER, EmailSender } from './email';

export type SecurityAction = 'ACCOUNT_EMAIL_CHANGED' | 'PASSWORD_RESET' | 'PASSWORD_CHANGED';
export interface SecurityNotice { recipients: string[]; oldEmail?: string; newEmail?: string; resetUrl?: string }
/** Design interface INotificationService (Lab 06 / Lab 07). messageId makes SMTP delivery idempotent per outbox event. */
/**
 * Lab 12 - SOLID · ISP-03 · PIC: Dương Thanh Minh (UC08), Ngô Vũ Minh (UC18)
 * [ISP-03] VI PHẠM. Một interface 5 operation cho ba nhóm client khác nhau: xác nhận đơn (UC08), quyết định
 *   đơn/hoàn tiền (UC17-18) và thông báo bảo mật (UC19-21). Đổi chữ ký sendRefundFailureAlert ảnh hưởng mọi
 *   hiện thực/double. → Cải tiến: IOrderNotifier, IRefundNotifier, ISecurityNotifier.
 */
export interface INotificationService {
  sendOrderConfirmation(invoiceId: number, messageId: string): Promise<void>;
  sendOrderDecision(orderId: number, messageId: string): Promise<void>;
  sendRefundCompleted(paymentTransactionId: number, messageId: string): Promise<void>;
  sendRefundFailureAlert(orderId: number | null, paymentTransactionId: number, status: string, reviewerUserId: number | null, messageId: string): Promise<void>;
  sendSecurityNotice(action: SecurityAction, notice: SecurityNotice, messageId: string): Promise<void>;
}
export const NOTIFICATION_SERVICE = Symbol('INotificationService');

const SECURITY_TEXT: Record<SecurityAction, (n: SecurityNotice) => { subject: string; text: string }> = {
  ACCOUNT_EMAIL_CHANGED: n => ({ subject: 'AIMS - Thay đổi email tài khoản', text: `Email tài khoản đã được đổi từ ${n.oldEmail} sang ${n.newEmail}. Nếu không nhận ra thay đổi này, liên hệ Administrator.` }),
  PASSWORD_RESET: n => ({ subject: 'AIMS - Đặt lại mật khẩu', text: `Administrator đã yêu cầu đặt lại mật khẩu. Liên kết dùng một lần, hết hạn sau 30 phút:\n${n.resetUrl}\nKhông chia sẻ liên kết này.` }),
  PASSWORD_CHANGED: () => ({ subject: 'AIMS - Mật khẩu đã thay đổi', text: 'Mật khẩu tài khoản đã thay đổi và các phiên đăng nhập trước đã bị thu hồi. Nếu không nhận ra thao tác, liên hệ Administrator.' }),
};

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. Mỗi operation nhận id (hoặc người nhận/nội dung bảo mật) và messageId.
 * - DI. EmailSender qua token; không biết outbox, thanh toán hay hoàn tiền.
 * - Common. Đọc Invoice/Order/DeliveryInfo/PaymentTransaction/RefundTransaction/UserAccount để soạn email theo schema.
 *
 * Cohesion - Functional. Soạn và gửi thông báo cho khách/nhân viên (INotificationService). Trước đây
 * phần này nằm chung OutboxDispatcher với lease job và hoàn tiền PayPal.
 */
/**
 * Lab 12 - Design Principles (SOLID) · PIC: Dương Thanh Minh, Ngô Vũ Minh
 *
 * [SRP-06] VI PHẠM. Mỗi operation vừa truy vấn SQL 6 bảng, vừa soạn nội dung email, vừa gửi. Hai lý do
 *   thay đổi độc lập: schema dữ liệu và câu chữ/template. → Cải tiến: NotificationDataReader (đọc dữ liệu)
 *   + EmailTemplate cho từng loại (giống SECURITY_TEXT đã làm) + EmailSender.
 * [OCP] Đạt một phần: thông báo bảo mật dùng bảng SECURITY_TEXT; thêm email nghiệp vụ mới vẫn phải sửa lớp.
 * [LSP] Đạt. [DIP-01] VI PHẠM: Database cụ thể; điểm đạt: gửi qua EmailSender (token EMAIL_SENDER).
 */
@Injectable()
export class NotificationService implements INotificationService {
  constructor(private readonly db: Database, @Inject(EMAIL_SENDER) private readonly email: EmailSender) {}

  async sendOrderConfirmation(invoiceId: number, messageId: string) {
    const row = (await this.db.query(`SELECT i.*,o."orderId",d."email",d."receiverName",t."providerTransactionId",t."content",t."transactionDateTime"
      FROM "Invoice" i JOIN "Order" o USING ("invoiceId") JOIN "DeliveryInfo" d USING ("deliveryInfoId") JOIN "PaymentTransaction" t USING ("invoiceId")
      WHERE i."invoiceId"=$1 AND i."status"='PAID'`, [invoiceId])).rows[0];
    if (!row) throw new Error('INVOICE_EMAIL_DATA_MISSING');
    const items = (await this.db.query('SELECT "productTitleSnapshot","quantity","unitPriceExVAT","lineAmount" FROM "InvoiceItem" WHERE "invoiceId"=$1 ORDER BY "invoiceItemId"', [invoiceId])).rows;
    await this.email.send({ to: row.email, messageId, subject: `AIMS - Hóa đơn ${row.invoiceId}`,
      text: `Xin chào ${row.receiverName},\nHóa đơn ${row.invoiceId} đã thanh toán. Đơn hàng ${row.orderId}: Pending Processing.\n${items.map(i => `${i.productTitleSnapshot}: ${i.quantity} x ${i.unitPriceExVAT} = ${i.lineAmount} VND`).join('\n')}\nTiền hàng: ${row.subtotalExVAT} VND\nVAT: ${row.vatAmount} VND\nGiao hàng: ${row.deliveryFee} VND\nTổng: ${row.totalAmount} VND\nGiao dịch: ${row.providerTransactionId}\nNội dung: ${row.content}\nThời gian: ${new Date(row.transactionDateTime).toISOString()}` });
  }

  async sendOrderDecision(orderId: number, messageId: string) {
    const row = (await this.db.query('SELECT o.*,d."email" FROM "Order" o JOIN "Invoice" i USING ("invoiceId") JOIN "DeliveryInfo" d USING ("deliveryInfoId") WHERE o."orderId"=$1', [orderId])).rows[0];
    if (!row) throw new Error('ORDER_EMAIL_DATA_MISSING');
    await this.email.send({ to: row.email, messageId, subject: `AIMS - Đơn hàng ${row.orderId}`,
      text: `Trạng thái: ${row.status}.\n${row.rejectionReason ?? ''}\nNếu thanh toán qua PayPal và bị từ chối, yêu cầu hoàn tiền toàn bộ được xử lý riêng; thông báo này chưa xác nhận hoàn tiền thành công.` });
  }

  async sendRefundCompleted(paymentTransactionId: number, messageId: string) {
    const row = (await this.db.query(`SELECT r."providerRefundId",r."providerAmount",r."currency",r."amount",r."refundDateTime",
        o."orderId",d."email",d."receiverName"
      FROM "RefundTransaction" r
      JOIN "PaymentTransaction" t USING ("paymentTransactionId")
      JOIN "Invoice" i USING ("invoiceId")
      JOIN "DeliveryInfo" d USING ("deliveryInfoId")
      LEFT JOIN "Order" o USING ("invoiceId")
      WHERE r."paymentTransactionId"=$1 AND r."status"='SUCCESS'`, [paymentTransactionId])).rows[0];
    if (!row) throw new Error('REFUND_EMAIL_DATA_MISSING');
    await this.email.send({
      to: row.email,
      messageId,
      subject: `AIMS - Hoàn tiền thành công${row.orderId ? ` cho đơn hàng #${row.orderId}` : ''}`,
      text: `Xin chào ${row.receiverName},\nKhoản hoàn tiền toàn bộ qua PayPal đã hoàn tất.\nMã hoàn tiền: ${row.providerRefundId}\nSố tiền hoàn: ${row.providerAmount} ${row.currency} (${row.amount} VND)\nThời gian: ${new Date(row.refundDateTime).toISOString()}`,
    });
  }

  async sendRefundFailureAlert(orderId: number | null, paymentTransactionId: number, status: string, reviewerUserId: number | null, messageId: string) {
    const managers = reviewerUserId
      ? (await this.db.query(`SELECT u."email" FROM "UserAccount" u JOIN "Role" r USING ("roleId") WHERE u."userId"=$1 AND u."status"='ACTIVE' AND r."roleName"='PRODUCT_MANAGER'`, [reviewerUserId])).rows
      : [];
    const recipients = managers.length
      ? managers
      : (await this.db.query(`SELECT u."email" FROM "UserAccount" u JOIN "Role" r USING ("roleId") WHERE u."status"='ACTIVE' AND r."roleName"='PRODUCT_MANAGER'`)).rows;
    for (const row of recipients) {
      await this.email.send({
        to: row.email,
        messageId,
        subject: `AIMS - Cảnh báo hoàn tiền PayPal (${status})${orderId ? ` #${orderId}` : ''}`,
        text: `Hoàn tiền PayPal cho giao dịch #${paymentTransactionId}${orderId ? ` (đơn hàng #${orderId})` : ''} đang ở trạng thái ${status}. Vui lòng kiểm tra màn hình chi tiết đơn hàng và bấm Thử hoàn tiền lại hoặc đối soát.`,
      });
    }
  }

  async sendSecurityNotice(action: SecurityAction, notice: SecurityNotice, messageId: string) {
    const { subject, text } = SECURITY_TEXT[action](notice);
    for (const to of notice.recipients) await this.email.send({ to, subject, text, messageId });
  }
}
