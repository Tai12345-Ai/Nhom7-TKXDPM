import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Database } from '../database';
import { ICardPayment } from '../payments/payment.types';
import { PAYMENT_PROVIDERS, PaymentProviders } from '../payments/providers';
import { PaymentException, PaymentOutcomeUnknownException } from '../payments/payment.exceptions';
import { EMAIL_SENDER, EmailSender } from './email';

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Common. OutboxEvent, RefundTransaction, Order, Invoice, InvoiceItem, DeliveryInfo,
 *   PaymentTransaction được đọc/cập nhật cùng OrderFinalizer, OrderReview, Checkout,
 *   AIMSPaymentService, Administrator và StaffAuth.
 * - Control. eventType do producer ghi quyết định handler tại deliver. Kết quả và
 *   PaymentException.uncertain quyết định trạng thái refund/retry.
 * - Stamp. Constructor nhận cả PaymentProviders nhưng chỉ lưu card. Handler thường chỉ dùng một
 *   phần của OutboxEvent.
 * - Data. Dùng EmailSender với EmailMessage và ICardPayment với ID + ProviderAmount +
 *   refundRequestId khi cần.
 * - External. Database.transaction và PostgreSQL thực thi SKIP LOCKED, lease và SQL cập nhật trạng
 *   thái.
 *
 * Cohesion - Logical. runOnce quản lý lease/retry. deliver nhóm gửi các loại email và trả tiền
 * PayPal theo eventType dù các xử lý này đổi vì các lý do khác nhau.
 */
@Injectable()
export class OutboxDispatcher {
  private readonly card: ICardPayment;
  constructor(private readonly db: Database, @Inject(EMAIL_SENDER) private readonly email: EmailSender,
    @Inject(PAYMENT_PROVIDERS) providers: PaymentProviders) { this.card = providers.card; }
  private send(event: any, to: string, subject: string, text: string) {
    return this.email.send({ to, subject, text, messageId: `<aims-event-${event.eventId}@aims.local>` });
  }
  async deliver(event: any) {
    if (event.eventType === 'PAYPAL_REFUND') return this.refund(event);
    if (event.eventType === 'INVOICE_EMAIL') {
      const row = (await this.db.pool.query(`SELECT i.*,o."orderId",d."email",d."receiverName",t."providerTransactionId",t."content",t."transactionDateTime"
        FROM "Invoice" i JOIN "Order" o USING ("invoiceId") JOIN "DeliveryInfo" d USING ("deliveryInfoId") JOIN "PaymentTransaction" t USING ("invoiceId")
        WHERE i."invoiceId"=$1 AND i."status"='PAID'`, [event.aggregateId])).rows[0];
      if (!row) throw new Error('INVOICE_EMAIL_DATA_MISSING');
      const items = (await this.db.pool.query('SELECT "productTitleSnapshot","quantity","unitPriceExVAT","lineAmount" FROM "InvoiceItem" WHERE "invoiceId"=$1 ORDER BY "invoiceItemId"', [event.aggregateId])).rows;
      await this.send(event, row.email, `AIMS - Hóa đơn ${row.invoiceId}`, `Xin chào ${row.receiverName},\nHóa đơn ${row.invoiceId} đã thanh toán. Đơn hàng ${row.orderId}: Pending Processing.\n${items.map(i => `${i.productTitleSnapshot}: ${i.quantity} x ${i.unitPriceExVAT} = ${i.lineAmount} VND`).join('\n')}\nTiền hàng: ${row.subtotalExVAT} VND\nVAT: ${row.vatAmount} VND\nGiao hàng: ${row.deliveryFee} VND\nTổng: ${row.totalAmount} VND\nGiao dịch: ${row.providerTransactionId}\nNội dung: ${row.content}\nThời gian: ${new Date(row.transactionDateTime).toISOString()}`);
    } else if (event.eventType === 'ORDER_DECISION') {
      const row = (await this.db.pool.query('SELECT o.*,d."email" FROM "Order" o JOIN "Invoice" i USING ("invoiceId") JOIN "DeliveryInfo" d USING ("deliveryInfoId") WHERE o."orderId"=$1', [event.aggregateId])).rows[0];
      if (!row) throw new Error('ORDER_EMAIL_DATA_MISSING');
      await this.send(event, row.email, `AIMS - Đơn hàng ${row.orderId}`, `Trạng thái: ${row.status}.\n${row.rejectionReason ?? ''}\nNếu thanh toán qua PayPal và bị từ chối, yêu cầu hoàn tiền toàn bộ được xử lý riêng; thông báo này chưa xác nhận hoàn tiền thành công.`);
    } else if (event.eventType === 'ACCOUNT_EMAIL_CHANGED') {
      for (const address of event.payload.emails) await this.send(event, address, 'AIMS - Thay đổi email tài khoản', `Email tài khoản đã được đổi từ ${event.payload.oldEmail} sang ${event.payload.newEmail}. Nếu không nhận ra thay đổi này, liên hệ Administrator.`);
    } else if (event.eventType === 'PASSWORD_RESET') {
      await this.send(event, event.payload.email, 'AIMS - Đặt lại mật khẩu', `Administrator đã yêu cầu đặt lại mật khẩu. Liên kết dùng một lần, hết hạn sau 30 phút:\n${event.payload.resetUrl}\nKhông chia sẻ liên kết này.`);
    } else if (event.eventType === 'PASSWORD_CHANGED') {
      await this.send(event, event.payload.email, 'AIMS - Mật khẩu đã thay đổi', 'Mật khẩu tài khoản đã thay đổi và các phiên đăng nhập trước đã bị thu hồi. Nếu không nhận ra thao tác, liên hệ Administrator.');
    } else throw new Error('OUTBOX_EVENT_UNSUPPORTED');
  }
  private async refund(event: any) {
    const row = (await this.db.pool.query(`SELECT r.*,t."captureId",t."gateway" FROM "RefundTransaction" r JOIN "PaymentTransaction" t USING ("paymentTransactionId") WHERE r."paymentTransactionId"=$1`, [event.aggregateId])).rows[0];
    if (!row || row.gateway !== 'PAYPAL' || !row.captureId) throw new Error('INVALID_REFUND');
    if (row.status === 'SUCCESS') return;
    // Unknown or already-issued pending refunds require read-only reconciliation, never a second monetary call.
    if (row.status === 'UNKNOWN' && !row.providerRefundId) throw new PaymentOutcomeUnknownException();
    try {
      const amount = { value: Number(row.providerAmount).toFixed(2), currency: 'USD' as const };
      let result;
      if (row.providerRefundId) result = await this.card.readRefundPayment(row.providerRefundId, amount);
      else {
        const claimed = await this.db.pool.query('UPDATE "RefundTransaction" SET "status"=\'UNKNOWN\' WHERE "refundTransactionId"=$1 AND "status" IN (\'PENDING\',\'FAILED\') RETURNING "refundTransactionId"', [row.refundTransactionId]);
        if (!claimed.rowCount) throw new PaymentOutcomeUnknownException();
        result = await this.card.refundPayment(row.captureId, amount, row.refundRequestId);
      }
      await this.db.pool.query('UPDATE "RefundTransaction" SET "providerRefundId"=$2,"status"=$3::varchar,"refundDateTime"=CASE WHEN $3::varchar=\'SUCCESS\' THEN NOW() ELSE NULL END WHERE "refundTransactionId"=$1', [row.refundTransactionId, result.providerRefundId, result.state]);
      if (result.state !== 'SUCCESS') throw new PaymentOutcomeUnknownException();
    } catch (error) {
      const uncertain = !(error instanceof PaymentException) || error.uncertain;
      await this.db.pool.query('UPDATE "RefundTransaction" SET "status"=$2 WHERE "refundTransactionId"=$1 AND "status"<>\'SUCCESS\'', [row.refundTransactionId, uncertain ? 'UNKNOWN' : 'FAILED']);
      throw error;
    }
  }
  async runOnce() {
    const lease = randomUUID();
    const event = await this.db.transaction(async client => {
      const row = (await client.query(`SELECT * FROM "OutboxEvent" WHERE ("state" IN ('PENDING','FAILED') AND "availableAt"<=NOW())
        OR ("state"='PROCESSING' AND "lockedUntil"<NOW()) ORDER BY "eventId" LIMIT 1 FOR UPDATE SKIP LOCKED`)).rows[0];
      if (!row) return null;
      await client.query('UPDATE "OutboxEvent" SET "state"=\'PROCESSING\',"attempts"="attempts"+1,"lockedUntil"=NOW()+INTERVAL \'2 minutes\',"leaseToken"=$2 WHERE "eventId"=$1', [row.eventId, lease]);
      return row;
    });
    if (!event) return false;
    try {
      await this.deliver(event);
      await this.db.pool.query('UPDATE "OutboxEvent" SET "state"=\'SENT\',"sentAt"=NOW(),"leaseToken"=NULL,"lockedUntil"=NULL,"lastError"=NULL WHERE "eventId"=$1 AND "leaseToken"=$2', [event.eventId, lease]);
    } catch (error) {
      // No recipient, token, password or raw provider error is included in operational error storage.
      const code = error instanceof PaymentException ? error.code : 'DELIVERY_FAILED';
      await this.db.pool.query('UPDATE "OutboxEvent" SET "state"=\'FAILED\',"availableAt"=NOW()+INTERVAL \'1 minute\',"leaseToken"=NULL,"lockedUntil"=NULL,"lastError"=$3 WHERE "eventId"=$1 AND "leaseToken"=$2', [event.eventId, lease, code]);
    }
    return true;
  }
}
