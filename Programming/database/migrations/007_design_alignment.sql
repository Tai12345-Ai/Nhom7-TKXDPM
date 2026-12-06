-- Additive alignment migration: snapshots in ProductHistory, EXPIRED state in PaymentAttempt,
-- and post-refund notification event types in OutboxEvent.
BEGIN;

ALTER TABLE "ProductHistory"
  ADD COLUMN IF NOT EXISTS "productTitleSnapshot" VARCHAR(255),
  ADD COLUMN IF NOT EXISTS "barcodeSnapshot" VARCHAR(50);

UPDATE "ProductHistory" h
SET "productTitleSnapshot" = COALESCE(h."productTitleSnapshot", p."title"),
    "barcodeSnapshot" = COALESCE(h."barcodeSnapshot", p."barcode")
FROM "MediaProduct" p
WHERE h."productId" = p."productId"
  AND (h."productTitleSnapshot" IS NULL OR h."barcodeSnapshot" IS NULL);

ALTER TABLE "PaymentAttempt" DROP CONSTRAINT IF EXISTS "PaymentAttempt_state_check";
ALTER TABLE "PaymentAttempt" ADD CONSTRAINT "PaymentAttempt_state_check"
  CHECK ("state" IN ('INITIATING','PENDING','SUCCESS','FAILED','SUPERSEDED','UNKNOWN','EXPIRED'));

ALTER TABLE "OutboxEvent" DROP CONSTRAINT IF EXISTS "OutboxEvent_eventType_check";
ALTER TABLE "OutboxEvent" ADD CONSTRAINT "OutboxEvent_eventType_check"
  CHECK ("eventType" IN (
    'PAYMENT_VERIFIED','INVOICE_EMAIL','ACCOUNT_EMAIL_CHANGED','PASSWORD_RESET','PASSWORD_CHANGED',
    'ORDER_DECISION','PAYPAL_REFUND','REFUND_COMPLETED','REFUND_FAILED_ALERT'
  ));

COMMIT;
