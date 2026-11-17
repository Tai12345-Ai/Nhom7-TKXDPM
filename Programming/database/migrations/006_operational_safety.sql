BEGIN;
ALTER TABLE "PaymentAttempt" ADD COLUMN "captureStartedAt" TIMESTAMPTZ;
COMMENT ON COLUMN "PaymentAttempt"."captureStartedAt" IS 'Local 60-second command lease. After expiry only read-only PayPal reconciliation is allowed; never a second blind capture.';
ALTER TABLE "ProductHistory" ADD CONSTRAINT "ck_history_product_identity"
  CHECK ("productId" IS NULL OR "productId"="productIdSnapshot");
ALTER TABLE "StockAdjustment" ADD CONSTRAINT "ck_adjustment_product_identity"
  CHECK ("productId" IS NULL OR "productId"="productIdSnapshot");
ALTER TABLE "InvoiceItem" ADD CONSTRAINT "ck_invoice_item_product_identity"
  CHECK ("productId" IS NULL OR "productId"="productIdSnapshot");
ALTER TABLE "StockReservation" ADD CONSTRAINT "ck_reservation_product_identity"
  CHECK ("productId" IS NULL OR "productId"="productIdSnapshot");
COMMIT;
