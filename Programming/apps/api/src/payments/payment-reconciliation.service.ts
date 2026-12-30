import { Inject, Injectable } from '@nestjs/common';
import { Database } from '../infrastructure/database';
import { AIMSPaymentService } from './aims-payment.service';
import { PaymentDeclinedException, PaymentNotApprovedException } from './payment.exceptions';
import { PAYMENT_CARD } from './payment.ports';
import { CardPaymentRequest, IPaymentCard } from './payment.types';

const UNRESOLVED_AFTER_MS = 24 * 60 * 60 * 1000;

/**
 * PaymentReconciliationJob (SD ReconcilePayPalOrder & PaymentAttemptStateMachine).
 * - expireStaleAttempts: lượt thanh toán chưa thu tiền (READY) quá hạn giữ hàng hoặc quá hạn tỷ giá → EXPIRED, trả hàng.
 *   Lượt đang thu tiền (IN_PROGRESS/UNKNOWN) không bao giờ bị hết hạn ở đây.
 * - reconcileUnknownPayPalAttempts: hỏi lại PayPal cho lượt UNKNOWN hoặc thu tiền dở dang sau 60 giây, xoay vòng theo
 *   lastReconciledAt để một lượt kẹt không chiếm chỗ các lượt sau. Quá 24 giờ vẫn chưa rõ → hồ sơ cho Product Manager.
 */
/**
 * Lab 12 - SOLID · PIC: Ngô Vũ Minh (UC10)
 * [SRP] Đạt (hết hạn attempt và đối soát PayPal UNKNOWN).
 * [OCP] VI PHẠM nhẹ (OCP-01): phần đối soát lọc cứng gateway='PAYPAL'; đối soát cổng khác phải sửa job.
 *   Phần hết hạn đã áp dụng chung cho mọi cổng.
 * [ISP-01] Dùng IPaymentCard nhưng chỉ cần reconcileOrder.
 * [DIP-01/02] VI PHẠM. Phụ thuộc Database và lớp cụ thể AIMSPaymentService; tự UPDATE StockReservation
 *   (lặp lại releaseReservation). → Cải tiến: IPaymentEvidenceRecorder + StockReservationService.
 */
@Injectable()
export class PaymentReconciliationJob {
  constructor(
    private readonly db: Database,
    private readonly records: AIMSPaymentService,
    @Inject(PAYMENT_CARD) private readonly card: IPaymentCard,
  ) {}

  async expireStaleAttempts(): Promise<number> {
    return this.db.transaction(async client => {
      const expired = (await client.query(`UPDATE "PaymentAttempt"
        SET "state"='EXPIRED'
        WHERE "state" IN ('INITIATING','PENDING') AND "captureState"='READY'
          AND ("holdExpiresAt"<=NOW() OR "quoteExpiresAt"<=NOW() OR ("state"='INITIATING' AND "createdAt"<NOW()-INTERVAL '2 minutes'))
        RETURNING "attemptId"`)).rows;
      for (const row of expired) {
        await client.query('UPDATE "StockReservation" SET "state"=\'RELEASED\' WHERE "attemptId"=$1 AND "state"=\'HELD\'', [row.attemptId]);
      }
      return expired.length;
    });
  }

  async reconcileUnknownPayPalAttempts(limit = 10): Promise<number> {
    const rows = (await this.db.query(`SELECT a.*, i."sessionId"
      FROM "PaymentAttempt" a
      JOIN "InvoiceAccess" i USING ("invoiceId")
      WHERE a."gateway"='PAYPAL' AND a."providerOrderId" IS NOT NULL
        AND (a."state"='UNKNOWN' OR (a."state"='PENDING' AND a."captureState"<>'READY'))
        AND (a."captureStartedAt" IS NULL OR a."captureStartedAt" < NOW() - INTERVAL '60 seconds')
      ORDER BY a."lastReconciledAt" ASC NULLS FIRST, a."attemptId" ASC LIMIT $1`, [limit])).rows;
    let processed = 0;
    for (const attempt of rows) {
      processed++;
      await this.db.query('UPDATE "PaymentAttempt" SET "lastReconciledAt"=NOW() WHERE "attemptId"=$1', [attempt.attemptId]);
      const expected: CardPaymentRequest = {
        paymentReference: attempt.paymentReference,
        amount: { value: Number(attempt.providerAmount).toFixed(2), currency: 'USD' },
        requestId: attempt.createRequestId,
        returnState: '',
        invoiceId: attempt.invoiceId,
      };
      try {
        const verified = await this.card.reconcileOrder(attempt.providerOrderId, expected, attempt.captureRequestId);
        await this.records.recordSuccessIfNew(verified);
      } catch (error) {
        const age = Date.now() - new Date(attempt.createdAt).getTime();
        if (error instanceof PaymentDeclinedException) {
          await this.records.markFailed(attempt.sessionId, attempt.invoiceId, attempt.attemptId, error);
        } else if (error instanceof PaymentNotApprovedException && new Date(attempt.holdExpiresAt).getTime() <= Date.now()) {
          // PayPal xác nhận khách chưa duyệt: chắc chắn chưa thu tiền nên được trả hàng.
          await this.records.markFailed(attempt.sessionId, attempt.invoiceId, attempt.attemptId, new PaymentDeclinedException());
        } else if (age > UNRESOLVED_AFTER_MS) {
          await this.records.recordUnresolved(attempt.attemptId);
        }
      }
    }
    return processed;
  }
}
