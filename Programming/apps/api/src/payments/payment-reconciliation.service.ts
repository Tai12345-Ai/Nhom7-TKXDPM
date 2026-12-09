import { Inject, Injectable } from '@nestjs/common';
import { Database } from '../infrastructure/database';
import { AIMSPaymentService } from './aims-payment.service';
import { PaymentDeclinedException } from './payment.exceptions';
import { PAYMENT_CARD } from './payment.ports';
import { CardPaymentRequest, IPaymentCard } from './payment.types';

/**
 * PaymentReconciliationJob (SD ReconcilePayPalOrder & PaymentAttemptStateMachine).
 * - Expires stale PENDING PayPal attempts whose quote window has elapsed and releases their stock holds.
 * - Reconciles UNKNOWN PayPal attempts after their 60s capture lease expires.
 */
/**
 * Lab 12 - SOLID · PIC: Ngô Vũ Minh (UC10)
 * [SRP] Đạt (hết hạn attempt và đối soát PayPal UNKNOWN).
 * [OCP] VI PHẠM nhẹ (OCP-01): SQL lọc cứng gateway='PAYPAL'; đối soát cổng khác phải sửa job.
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
        WHERE "gateway"='PAYPAL' AND "state"='PENDING' AND "quoteExpiresAt" IS NOT NULL AND "quoteExpiresAt"<=NOW()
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
      WHERE a."gateway"='PAYPAL' AND a."state"='UNKNOWN' AND a."providerOrderId" IS NOT NULL
        AND (a."captureStartedAt" IS NULL OR a."captureStartedAt" < NOW() - INTERVAL '60 seconds')
      ORDER BY a."attemptId" ASC LIMIT $1`, [limit])).rows;
    let processed = 0;
    for (const attempt of rows) {
      processed++;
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
        if (error instanceof PaymentDeclinedException) {
          await this.records.markFailed(attempt.sessionId, attempt.invoiceId, attempt.attemptId, error);
        }
      }
    }
    return processed;
  }
}
