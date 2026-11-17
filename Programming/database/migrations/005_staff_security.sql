BEGIN;
INSERT INTO "Role" ("roleName") VALUES ('ADMIN'),('PRODUCT_MANAGER') ON CONFLICT ("roleName") DO NOTHING;
ALTER TABLE "UserAccount" ADD COLUMN "loginFailures" INTEGER NOT NULL DEFAULT 0 CHECK ("loginFailures">=0),
  ADD COLUMN "lockedUntil" TIMESTAMPTZ;
CREATE TABLE "StaffSession" (
  "tokenHash" CHAR(64) PRIMARY KEY,
  "userId" INTEGER NOT NULL REFERENCES "UserAccount"("userId") ON DELETE RESTRICT,
  "expiresAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()+INTERVAL '8 hours'
);
CREATE INDEX "idx_staff_session_user" ON "StaffSession"("userId");
CREATE TABLE "PasswordReset" (
  "tokenHash" CHAR(64) PRIMARY KEY,
  "userId" INTEGER NOT NULL REFERENCES "UserAccount"("userId") ON DELETE RESTRICT,
  "expiresAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()+INTERVAL '30 minutes',
  "usedAt" TIMESTAMPTZ
);
-- Extend only the named CHECK. Passwords and tokens never appear in AuditLog.
ALTER TABLE "OutboxEvent" DROP CONSTRAINT "OutboxEvent_eventType_check";
ALTER TABLE "OutboxEvent" ADD CONSTRAINT "OutboxEvent_eventType_check" CHECK ("eventType" IN
  ('PAYMENT_VERIFIED','INVOICE_EMAIL','ACCOUNT_EMAIL_CHANGED','PASSWORD_RESET','PASSWORD_CHANGED','ORDER_DECISION','PAYPAL_REFUND'));
COMMIT;
