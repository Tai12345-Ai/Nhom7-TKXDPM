import { Inject, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from './config';
import { Database } from './database';

const EVERY_HOUR = 60 * 60 * 1000;

/**
 * Dọn các bản ghi tạm đã hết tác dụng: phiên khách, phiên nhân viên, mã đặt lại mật khẩu, bộ đếm đăng nhập sai.
 * Phiên đã có hóa đơn luôn được giữ vì là bằng chứng mua hàng (InvoiceAccess).
 *
 * Lab 11 - Coupling Common: các bảng phiên theo schema. Cohesion - Temporal: các việc dọn chạy cùng một chu kỳ.
 */
@Injectable()
export class DataRetentionJob implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  constructor(private readonly db: Database, @Inject(APP_CONFIG) private readonly config: AppConfig) {}
  onModuleInit() {
    if (!this.config.paymentReconciliation) return;
    const run = () => void this.runOnce().catch(() => { /* chu kỳ sau dọn tiếp */ });
    run(); this.timer = setInterval(run, EVERY_HOUR); this.timer.unref();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }
  /** Phiên trống (không giỏ, không hóa đơn) chỉ giữ 7 ngày vì mỗi lượt truy cập không có cookie đều tạo một phiên. */
  async runOnce(): Promise<number> {
    const statements = [
      `DELETE FROM "CheckoutSession" s WHERE (s."expiresAt"<=NOW() OR (s."createdAt"<NOW()-INTERVAL '7 days' AND NOT EXISTS (SELECT 1 FROM "CartLine" c WHERE c."sessionId"=s."sessionId")))
        AND NOT EXISTS (SELECT 1 FROM "InvoiceAccess" a WHERE a."sessionId"=s."sessionId")`,
      'DELETE FROM "StaffSession" WHERE "expiresAt"<=NOW()',
      `DELETE FROM "PasswordReset" WHERE "expiresAt"<NOW()-INTERVAL '7 days'`,
      `DELETE FROM "LoginThrottle" WHERE "updatedAt"<NOW()-INTERVAL '90 days'`,
    ];
    let removed = 0;
    for (const sql of statements) removed += (await this.db.query(sql)).rowCount ?? 0;
    return removed;
  }
}
