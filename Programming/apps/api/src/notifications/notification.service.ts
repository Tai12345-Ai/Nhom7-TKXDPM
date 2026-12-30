import { Inject, Injectable } from '@nestjs/common';
import { Database } from '../infrastructure/database';
import { EMAIL_SENDER, EmailSender } from './email';

export type SecurityAction = 'ACCOUNT_EMAIL_CHANGED' | 'PASSWORD_RESET' | 'PASSWORD_CHANGED' | 'ACCOUNT_CREATED' | 'ACCOUNT_ROLE_CHANGED' | 'ACCOUNT_STATUS_CHANGED';
export interface SecurityNotice { recipients: string[]; oldEmail?: string; newEmail?: string; resetUrl?: string; loginUrl?: string; roleName?: string; status?: string }

const vnd = (amount: unknown) => `${Number(amount).toLocaleString('en-US')} VND`;
const time = (value: unknown) => new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'medium' }).format(new Date(value as string)) + ' (giờ Việt Nam)';
const ROLE_TEXT: Record<string, string> = { ADMIN: 'Quản trị viên', PRODUCT_MANAGER: 'Quản lý sản phẩm' };
const ACCOUNT_STATUS_TEXT: Record<string, string> = { ACTIVE: 'đang hoạt động', BLOCKED: 'bị khóa', DEACTIVATED: 'ngừng sử dụng' };
const REFUND_TEXT: Record<string, string> = { FAILED: 'bị PayPal từ chối', UNKNOWN: 'chưa rõ kết quả' };
/** Design interface INotificationService (Lab 06 / Lab 07). messageId makes SMTP delivery idempotent per outbox event. */
/**
 * Lab 12 - SOLID · ISP-03 · PIC: Dương Thanh Minh (UC08), Ngô Vũ Minh (UC18)
 * [ISP-03] VI PHẠM. Một interface 7 operation cho ba nhóm client khác nhau: xác nhận đơn (UC08), quyết định
 *   đơn/hoàn tiền/đối soát (UC17-18) và thông báo bảo mật (UC19-21). Đổi chữ ký sendRefundFailureAlert ảnh hưởng mọi
 *   hiện thực/double. → Cải tiến: IOrderNotifier, IRefundNotifier, ISecurityNotifier.
 */
export interface INotificationService {
  sendOrderConfirmation(invoiceId: number, messageId: string): Promise<void>;
  sendOrderDecision(orderId: number, messageId: string): Promise<void>;
  sendRefundCompleted(paymentTransactionId: number, messageId: string): Promise<void>;
  sendRefundFailureAlert(orderId: number | null, paymentTransactionId: number, status: string, reviewerUserId: number | null, messageId: string): Promise<void>;
  sendPaymentReview(invoiceId: number, messageId: string): Promise<void>;
  sendManualRefund(invoiceId: number, amountVnd: number, messageId: string): Promise<void>;
  sendSecurityNotice(action: SecurityAction, notice: SecurityNotice, messageId: string): Promise<void>;
}
export const NOTIFICATION_SERVICE = Symbol('INotificationService');

const SECURITY_TEXT: Record<SecurityAction, (n: SecurityNotice) => { subject: string; text: string }> = {
  ACCOUNT_EMAIL_CHANGED: n => ({ subject: 'AIMS - Thay đổi email tài khoản', text: `Email tài khoản đã được đổi từ ${n.oldEmail} sang ${n.newEmail}. Nếu không nhận ra thay đổi này, liên hệ Administrator.` }),
  PASSWORD_RESET: n => ({ subject: 'AIMS - Đặt lại mật khẩu', text: `Administrator đã yêu cầu đặt lại mật khẩu. Liên kết dùng một lần, hết hạn sau 30 phút:\n${n.resetUrl}\nKhông chia sẻ liên kết này.` }),
  PASSWORD_CHANGED: () => ({ subject: 'AIMS - Mật khẩu đã thay đổi', text: 'Mật khẩu tài khoản đã thay đổi và các phiên đăng nhập trước đã bị thu hồi. Nếu không nhận ra thao tác, liên hệ Administrator.' }),
  ACCOUNT_CREATED: n => ({ subject: 'AIMS - Tài khoản nhân viên mới', text: `Bạn vừa được tạo tài khoản AIMS với vai trò ${ROLE_TEXT[n.roleName ?? ''] ?? n.roleName}.\nĐăng nhập tại: ${n.loginUrl}\nMật khẩu tạm do Administrator gửi riêng cho bạn; hệ thống sẽ yêu cầu đổi mật khẩu ở lần đăng nhập đầu tiên.` }),
  ACCOUNT_ROLE_CHANGED: n => ({ subject: 'AIMS - Thay đổi vai trò tài khoản', text: `Vai trò tài khoản của bạn đã đổi thành ${ROLE_TEXT[n.roleName ?? ''] ?? n.roleName}. Các phiên đăng nhập cũ đã bị thu hồi. Nếu không nhận ra thay đổi này, liên hệ Administrator.` }),
  ACCOUNT_STATUS_CHANGED: n => ({ subject: 'AIMS - Thay đổi trạng thái tài khoản', text: `Tài khoản của bạn hiện ${ACCOUNT_STATUS_TEXT[n.status ?? ''] ?? n.status}. Nếu không nhận ra thay đổi này, liên hệ Administrator.` }),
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
      text: `Xin chào ${row.receiverName},\nHóa đơn ${row.invoiceId} đã thanh toán. Đơn hàng ${row.orderId} đang chờ xử lý.\n${items.map(i => `${i.productTitleSnapshot}: ${i.quantity} x ${vnd(i.unitPriceExVAT)} = ${vnd(i.lineAmount)}`).join('\n')}\nTiền hàng (chưa VAT): ${vnd(row.subtotalExVAT)}\nVAT: ${vnd(row.vatAmount)}\nPhí giao hàng: ${vnd(row.deliveryFee)}\nTổng thanh toán: ${vnd(row.totalAmount)}\nGiao dịch: ${row.providerTransactionId}\nNội dung: ${row.content}\nThời gian: ${time(row.transactionDateTime)}` });
  }

  async sendOrderDecision(orderId: number, messageId: string) {
    const row = (await this.db.query('SELECT o.*,d."email",d."receiverName",t."gateway" FROM "Order" o JOIN "Invoice" i USING ("invoiceId") JOIN "DeliveryInfo" d USING ("deliveryInfoId") LEFT JOIN "PaymentTransaction" t USING ("invoiceId") WHERE o."orderId"=$1', [orderId])).rows[0];
    if (!row) throw new Error('ORDER_EMAIL_DATA_MISSING');
    const refund = row.gateway === 'PAYPAL' ? 'Toàn bộ số tiền sẽ được hoàn về tài khoản PayPal của bạn; AIMS sẽ gửi thư khác khi hoàn tiền xong.'
      : 'Toàn bộ số tiền sẽ được cửa hàng chuyển khoản trả lại; AIMS sẽ gửi thư khác khi hoàn tiền xong.';
    const text = row.status === 'APPROVED' ? `Đơn hàng ${row.orderId} đã được duyệt và sẽ sớm được giao tới bạn.`
      : `Rất tiếc, đơn hàng ${row.orderId} đã bị từ chối.\nLý do: ${row.rejectionReason ?? 'không ghi rõ'}\n${refund}`;
    await this.email.send({ to: row.email, messageId, subject: `AIMS - Đơn hàng ${row.orderId} ${row.status === 'APPROVED' ? 'đã được duyệt' : 'bị từ chối'}`,
      text: `Xin chào ${row.receiverName ?? 'quý khách'},\n${text}` });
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
      text: `Xin chào ${row.receiverName},\nKhoản hoàn tiền toàn bộ qua PayPal đã hoàn tất.\nMã hoàn tiền: ${row.providerRefundId}\nSố tiền hoàn: ${row.providerAmount} ${row.currency} (${vnd(row.amount)})\nThời gian: ${time(row.refundDateTime)}`,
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
        subject: `AIMS - Cảnh báo hoàn tiền PayPal${orderId ? ` #${orderId}` : ''}`,
        text: `Hoàn tiền PayPal cho giao dịch #${paymentTransactionId}${orderId ? ` (đơn hàng #${orderId})` : ''} ${REFUND_TEXT[status] ?? 'chưa hoàn tất'}. Hệ thống sẽ tự thử lại; bạn có thể bấm "Thử hoàn tiền lại" ở chi tiết đơn hàng hoặc xử lý trong mục Đối soát thanh toán.`,
      });
    }
  }

  private async buyer(invoiceId: number) {
    const row = (await this.db.query('SELECT i."totalAmount",d."email",d."receiverName" FROM "Invoice" i JOIN "DeliveryInfo" d USING ("deliveryInfoId") WHERE i."invoiceId"=$1', [invoiceId])).rows[0];
    if (!row) throw new Error('PAYMENT_REVIEW_DATA_MISSING');
    return row;
  }

  /** Đã nhận tiền nhưng chưa chốt được đơn (thường do hết hàng giữa chừng). */
  async sendPaymentReview(invoiceId: number, messageId: string) {
    const row = await this.buyer(invoiceId);
    await this.email.send({ to: row.email, messageId, subject: `AIMS - Đã nhận tiền hóa đơn ${invoiceId}, đơn hàng đang được kiểm tra`,
      text: `Xin chào ${row.receiverName},\nAIMS đã nhận ${vnd(row.totalAmount)} cho hóa đơn ${invoiceId} nhưng chưa tạo được đơn hàng tự động. Nhân viên sẽ kiểm tra và hoàn tất đơn hoặc hoàn lại toàn bộ tiền cho bạn. Bạn không cần thanh toán lại.` });
  }

  async sendManualRefund(invoiceId: number, amountVnd: number, messageId: string) {
    const row = await this.buyer(invoiceId);
    await this.email.send({ to: row.email, messageId, subject: `AIMS - Đã hoàn tiền hóa đơn ${invoiceId}`,
      text: `Xin chào ${row.receiverName},\nAIMS đã chuyển trả ${vnd(amountVnd)} cho hóa đơn ${invoiceId}. Tiền có thể mất một thời gian để hiện trong tài khoản của bạn.` });
  }

  async sendSecurityNotice(action: SecurityAction, notice: SecurityNotice, messageId: string) {
    const { subject, text } = SECURITY_TEXT[action](notice);
    for (const to of notice.recipients) await this.email.send({ to, subject, text, messageId });
  }
}
