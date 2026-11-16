BEGIN;
CREATE TABLE "CheckoutSession" (
  "sessionId" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "tokenHash" VARCHAR(64) NOT NULL UNIQUE,
  "cartVersion" INTEGER NOT NULL DEFAULT 0,
  "expiresAt" TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '30 days',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE "CartLine" (
  "sessionId" UUID NOT NULL REFERENCES "CheckoutSession"("sessionId") ON DELETE CASCADE,
  "productId" INTEGER NOT NULL REFERENCES "MediaProduct"("productId") ON DELETE RESTRICT,
  "quantity" INTEGER NOT NULL CHECK ("quantity" BETWEEN 1 AND 99),
  PRIMARY KEY ("sessionId","productId")
);
CREATE TABLE "InvoiceAccess" (
  "invoiceId" INTEGER PRIMARY KEY REFERENCES "Invoice"("invoiceId") ON DELETE RESTRICT,
  "sessionId" UUID NOT NULL REFERENCES "CheckoutSession"("sessionId") ON DELETE RESTRICT,
  "requestKey" UUID NOT NULL,
  "bodyHash" VARCHAR(64) NOT NULL,
  "calculation" JSONB NOT NULL,
  UNIQUE ("sessionId","requestKey")
);
COMMIT;
