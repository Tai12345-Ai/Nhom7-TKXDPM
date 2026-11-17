BEGIN;
ALTER TABLE "InvoiceAccess" ADD COLUMN "cartVersion" INTEGER;
COMMENT ON COLUMN "InvoiceAccess"."cartVersion" IS 'NULL means legacy invoice with unknown cart version; regenerate before initiating payment.';
ALTER TABLE "PaymentAttempt" ALTER COLUMN "quoteExpiresAt" DROP NOT NULL;
ALTER TABLE "PaymentAttempt" ADD COLUMN "qrCode" TEXT,
  ADD COLUMN "captureState" VARCHAR(20) NOT NULL DEFAULT 'READY'
    CHECK ("captureState" IN ('READY','IN_PROGRESS','UNKNOWN','COMPLETED'));
ALTER TABLE "PaymentAttempt" ADD CONSTRAINT "ck_paypal_quote_expiry"
  CHECK ("gateway"<>'PAYPAL' OR "quoteExpiresAt" IS NOT NULL);
ALTER TABLE "PaymentAttempt" ADD CONSTRAINT "uq_attempt_financial_identity"
  UNIQUE ("attemptId","invoiceId","gateway","environment","merchantAccount");
ALTER TABLE "PaymentTransaction" ADD CONSTRAINT "fk_transaction_attempt_identity"
  FOREIGN KEY ("attemptId","invoiceId","gateway","environment","merchantAccount")
  REFERENCES "PaymentAttempt"("attemptId","invoiceId","gateway","environment","merchantAccount") ON DELETE RESTRICT;

CREATE TABLE "StockReservation" (
  "attemptId" INTEGER NOT NULL REFERENCES "PaymentAttempt"("attemptId") ON DELETE RESTRICT,
  "productId" INTEGER REFERENCES "MediaProduct"("productId") ON DELETE SET NULL,
  "productIdSnapshot" INTEGER NOT NULL,
  "quantity" INTEGER NOT NULL CHECK ("quantity">0),
  "state" VARCHAR(10) NOT NULL DEFAULT 'HELD' CHECK ("state" IN ('HELD','CONSUMED','RELEASED')),
  PRIMARY KEY ("attemptId","productIdSnapshot"),
  CHECK ("state"<>'HELD' OR "productId" IS NOT NULL)
);
CREATE INDEX "idx_reservation_held" ON "StockReservation"("productId") WHERE "state"='HELD';
COMMENT ON TABLE "StockReservation" IS 'Reserve before exposing payment. Unknown outcomes retain holds; no provider QR expiry or automatic hold expiry is invented.';
COMMIT;
