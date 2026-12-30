import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Queryable } from '../infrastructure/database';

export const digest = (value: string) => createHash('sha256').update(value).digest('hex');

/**
 * Mở và khép hồ sơ đối soát (ReconciliationCase); một bằng chứng chỉ tạo một hồ sơ. Chạy trong transaction của bên gọi.
 *
 * Lab 11 - Coupling: Data. Cohesion: Communicational (cùng bảng ReconciliationCase).
 * Lab 12 - [SRP-02] ĐÃ SỬA phần đối soát: tách khỏi AIMSPaymentService; hoàn tiền và duyệt đơn dùng chung, không lặp câu INSERT.
 */
@Injectable()
export class ReconciliationRecorder {
  open(client: Queryable, attemptId: number | null, reason: string, evidence: unknown, evidenceKey = reason + ':' + digest(JSON.stringify(evidence))) {
    return client.query(`INSERT INTO "ReconciliationCase" ("attemptId","evidenceKey","reason","financialEvidence") VALUES ($1,$2,$3,$4) ON CONFLICT ("evidenceKey") DO NOTHING`, [attemptId, evidenceKey, reason, evidence]);
  }
  /** Khi cổng đã trả lời rõ ràng thì hồ sơ "chưa rõ kết quả" của lượt đó tự khép lại. */
  closeUnclear(client: Queryable, attemptId: number) {
    return client.query(`UPDATE "ReconciliationCase" SET "status"='RESOLVED',"resolution"='NO_ACTION',"resolutionNote"='Cổng thanh toán đã xác nhận kết quả.',"resolvedAt"=NOW()
      WHERE "attemptId"=$1 AND "status"='OPEN' AND "reason"='UNRESOLVED_CAPTURE'`, [attemptId]);
  }
  closeRefunded(client: Queryable, attemptId: number | null, note: string) {
    return client.query(`UPDATE "ReconciliationCase" SET "status"='RESOLVED',"resolution"='PAYPAL_REFUNDED',"resolutionNote"=$2,"resolvedAt"=NOW()
      WHERE "attemptId"=$1 AND "status"='OPEN' AND "reason" IN ('REFUND_FAILED','REFUND_UNKNOWN','FINALIZATION_FAILED')`, [attemptId, note]);
  }
}
