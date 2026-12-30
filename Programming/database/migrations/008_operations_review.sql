-- Kết quả đợt rà soát 2026-12-30: múi giờ, hạn giữ hàng, đối soát, khóa đăng nhập theo nguồn, phiên bản sản phẩm.
-- Chỉ bổ sung/chuyển kiểu; không sửa migration 001-007 đã có checksum.
BEGIN;

-- 1. Năm cột thời gian không có múi giờ. Giá trị cũ được ghi theo TimeZone của máy chủ PostgreSQL,
--    nên phép chuyển kiểu mặc định (cũng theo TimeZone đó) giữ đúng thời điểm.
ALTER TABLE "AuditLog" ALTER COLUMN "createdAt" TYPE TIMESTAMPTZ;
ALTER TABLE "StockAdjustment" ALTER COLUMN "adjustedAt" TYPE TIMESTAMPTZ;
ALTER TABLE "ProductHistory" ALTER COLUMN "changedAt" TYPE TIMESTAMPTZ;
ALTER TABLE "Order" ALTER COLUMN "createdAt" TYPE TIMESTAMPTZ, ALTER COLUMN "reviewedAt" TYPE TIMESTAMPTZ;

-- 2. Hạn giữ hàng 15 phút cho mọi lượt thanh toán; lượt đối soát xoay vòng.
ALTER TABLE "PaymentAttempt"
  ADD COLUMN "holdExpiresAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP + INTERVAL '15 minutes',
  ADD COLUMN "lastReconciledAt" TIMESTAMPTZ;
COMMENT ON COLUMN "PaymentAttempt"."holdExpiresAt" IS 'AIMS stock-hold deadline (not a provider QR expiry). READY attempts past it become EXPIRED and release stock; UNKNOWN/IN_PROGRESS keep the hold until reconciled.';
COMMENT ON TABLE "StockReservation" IS 'Reserve before exposing payment. Released on cancel/failure or 15 minutes after the attempt starts; uncertain outcomes keep the hold.';
-- Lượt thanh toán cổng chưa từng trả mã QR/đường dẫn duyệt thì khách không thể trả tiền: trả lại hàng đang giữ.
UPDATE "PaymentAttempt" SET "state"='FAILED'
 WHERE "state" IN ('INITIATING','UNKNOWN') AND (("gateway"='VIETQR' AND "qrCode" IS NULL) OR ("gateway"='PAYPAL' AND "providerOrderId" IS NULL));
UPDATE "StockReservation" r SET "state"='RELEASED' FROM "PaymentAttempt" a
 WHERE a."attemptId"=r."attemptId" AND r."state"='HELD' AND a."state"='FAILED';

-- 3. Kết quả xử lý hồ sơ đối soát.
ALTER TABLE "ReconciliationCase"
  ADD COLUMN "resolution" VARCHAR(20) CHECK ("resolution" IN ('ORDER_CREATED','PAYPAL_REFUNDED','MANUAL_REFUND','NO_ACTION')),
  ADD COLUMN "resolutionNote" VARCHAR(500),
  ADD COLUMN "resolvedAt" TIMESTAMPTZ,
  ADD COLUMN "resolvedByUserId" INTEGER REFERENCES "UserAccount"("userId") ON DELETE RESTRICT;
CREATE INDEX "idx_reconciliation_status" ON "ReconciliationCase"("status","caseId");
CREATE INDEX "idx_reconciliation_attempt" ON "ReconciliationCase"("attemptId");

-- 4. Outbox: ngừng gửi sau nhiều lần lỗi, thêm loại thông báo, xóa liên kết đặt lại mật khẩu (nay chỉ tạo lúc gửi).
ALTER TABLE "OutboxEvent" DROP CONSTRAINT IF EXISTS "OutboxEvent_state_check";
ALTER TABLE "OutboxEvent" ADD CONSTRAINT "OutboxEvent_state_check"
  CHECK ("state" IN ('PENDING','PROCESSING','SENT','FAILED','ABANDONED'));
ALTER TABLE "OutboxEvent" DROP CONSTRAINT IF EXISTS "OutboxEvent_eventType_check";
ALTER TABLE "OutboxEvent" ADD CONSTRAINT "OutboxEvent_eventType_check"
  CHECK ("eventType" IN (
    'PAYMENT_VERIFIED','INVOICE_EMAIL','ACCOUNT_EMAIL_CHANGED','PASSWORD_RESET','PASSWORD_CHANGED',
    'ORDER_DECISION','PAYPAL_REFUND','REFUND_COMPLETED','REFUND_FAILED_ALERT',
    'PAYMENT_REVIEW','PAYMENT_REVIEW_REFUNDED','ACCOUNT_CREATED','ACCOUNT_ROLE_CHANGED','ACCOUNT_STATUS_CHANGED'
  ));
UPDATE "OutboxEvent" SET "payload"="payload"-'resetUrl' WHERE "eventType"='PASSWORD_RESET';

-- 5. Tài khoản: đổi mật khẩu lần đầu; khóa tạm theo (tài khoản, nguồn) thay vì khóa cả tài khoản.
ALTER TABLE "UserAccount" ADD COLUMN "mustChangePassword" BOOLEAN NOT NULL DEFAULT FALSE;
CREATE TABLE "LoginThrottle" (
  "userId" INTEGER NOT NULL REFERENCES "UserAccount"("userId") ON DELETE CASCADE,
  "source" VARCHAR(64) NOT NULL,
  "failures" INTEGER NOT NULL DEFAULT 0 CHECK ("failures">=0),
  "lockedUntil" TIMESTAMPTZ,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("userId","source")
);
COMMENT ON TABLE "LoginThrottle" IS 'Failed sign-ins per account and client address, so a stranger cannot lock the owner out from another address.';

-- 6. Sản phẩm: phiên bản để phát hiện hai người cùng sửa; gộp tên tác giả/nghệ sĩ bị lặp sau mỗi lần sửa.
ALTER TABLE "MediaProduct" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;
UPDATE "Book" SET "coverType"=LOWER("coverType") WHERE "coverType"<>LOWER("coverType");
INSERT INTO "BookAuthor" ("productId","authorId")
  SELECT DISTINCT b."productId", k."keep" FROM "BookAuthor" b JOIN "Author" a USING ("authorId")
  JOIN (SELECT "name", MIN("authorId") AS "keep" FROM "Author" GROUP BY "name") k ON k."name"=a."name" ON CONFLICT DO NOTHING;
DELETE FROM "BookAuthor" WHERE "authorId" NOT IN (SELECT MIN("authorId") FROM "Author" GROUP BY "name");
DELETE FROM "Author" WHERE "authorId" NOT IN (SELECT MIN("authorId") FROM "Author" GROUP BY "name");
INSERT INTO "CDArtist" ("productId","artistId")
  SELECT DISTINCT c."productId", k."keep" FROM "CDArtist" c JOIN "Artist" a USING ("artistId")
  JOIN (SELECT "name", MIN("artistId") AS "keep" FROM "Artist" GROUP BY "name") k ON k."name"=a."name" ON CONFLICT DO NOTHING;
DELETE FROM "CDArtist" WHERE "artistId" NOT IN (SELECT MIN("artistId") FROM "Artist" GROUP BY "name");
DELETE FROM "Artist" WHERE "artistId" NOT IN (SELECT MIN("artistId") FROM "Artist" GROUP BY "name");

COMMIT;
