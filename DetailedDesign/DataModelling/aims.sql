-- GENERATED FRESH-SCHEMA REFERENCE. Existing databases must use the checksummed migration runner.
-- Derived verbatim from Programming/database/migrations; do not apply over existing tables.
BEGIN;

-- 001_design_schema.sql
-- 1. Bảng Role
CREATE TABLE "Role" (
    "roleId" SERIAL PRIMARY KEY,
    "roleName" VARCHAR(50) NOT NULL UNIQUE
);

-- 2. Bảng UserAccount
CREATE TABLE "UserAccount" (
    "userId" SERIAL PRIMARY KEY,
    "roleId" INTEGER NOT NULL,
    "email" VARCHAR(254) NOT NULL UNIQUE,
    "passwordHash" VARCHAR(255) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK ("status" IN ('ACTIVE','BLOCKED','DEACTIVATED')),
    CONSTRAINT "fk_UserAccount_Role" FOREIGN KEY ("roleId") REFERENCES "Role" ("roleId") ON DELETE RESTRICT
);
CREATE UNIQUE INDEX "uq_user_email_normalized" ON "UserAccount" (LOWER(BTRIM("email")));
CREATE INDEX "idx_UserAccount_roleId" ON "UserAccount" ("roleId");

-- 3. Bảng AuditLog
CREATE TABLE "AuditLog" (
    "auditLogId" SERIAL PRIMARY KEY,
    "userId" INTEGER NOT NULL,
    "action" VARCHAR(100) NOT NULL,
    "target" VARCHAR(100) NOT NULL,
    "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "details" TEXT,
    CONSTRAINT "fk_AuditLog_UserAccount" FOREIGN KEY ("userId") REFERENCES "UserAccount" ("userId") ON DELETE RESTRICT
);
CREATE INDEX "idx_AuditLog_userId" ON "AuditLog" ("userId");

-- 4. Bảng MediaProduct
CREATE TABLE "MediaProduct" (
    "productId" SERIAL PRIMARY KEY,
    "title" VARCHAR(255) NOT NULL,
    "category" VARCHAR(50) NOT NULL,
    "description" TEXT,
    "height" DOUBLE PRECISION,
    "width" DOUBLE PRECISION,
    "length" DOUBLE PRECISION,
    "weight" DOUBLE PRECISION,
    "barcode" VARCHAR(50),
    "originalValue" BIGINT NOT NULL,
    "currentPrice" BIGINT NOT NULL,
    "stockQuantity" INTEGER NOT NULL DEFAULT 0,
    "status" VARCHAR(20) NOT NULL DEFAULT 'AVAILABLE' CHECK ("status" IN ('AVAILABLE','OUT_OF_STOCK','DEACTIVATED'))
);

-- 5. Bảng StockAdjustment
CREATE TABLE "StockAdjustment" (
    "adjustmentId" SERIAL PRIMARY KEY,
    "productId" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,
    "quantityChange" INTEGER NOT NULL,
    "reason" VARCHAR(255) NOT NULL,
    "adjustedAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "fk_StockAdjustment_MediaProduct" FOREIGN KEY ("productId") REFERENCES "MediaProduct" ("productId") ON DELETE RESTRICT,
    CONSTRAINT "fk_StockAdjustment_UserAccount" FOREIGN KEY ("userId") REFERENCES "UserAccount" ("userId") ON DELETE RESTRICT
);
CREATE INDEX "idx_StockAdjustment_productId" ON "StockAdjustment" ("productId");
CREATE INDEX "idx_StockAdjustment_userId" ON "StockAdjustment" ("userId");

-- 6. Bảng ProductHistory
CREATE TABLE "ProductHistory" (
    "historyId" SERIAL PRIMARY KEY,
    "productId" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,
    "operationType" VARCHAR(50) NOT NULL,
    "changedAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "changeDetails" TEXT,
    CONSTRAINT "fk_ProductHistory_MediaProduct" FOREIGN KEY ("productId") REFERENCES "MediaProduct" ("productId") ON DELETE RESTRICT,
    CONSTRAINT "fk_ProductHistory_UserAccount" FOREIGN KEY ("userId") REFERENCES "UserAccount" ("userId") ON DELETE RESTRICT
);
CREATE INDEX "idx_ProductHistory_productId" ON "ProductHistory" ("productId");
CREATE INDEX "idx_ProductHistory_userId" ON "ProductHistory" ("userId");

-- 7. Bảng Author & Book
CREATE TABLE "Author" (
    "authorId" SERIAL PRIMARY KEY,
    "name" VARCHAR(100) NOT NULL
);

CREATE TABLE "Book" (
    "productId" INTEGER PRIMARY KEY,
    "coverType" VARCHAR(50) NOT NULL,
    "publisher" VARCHAR(100) NOT NULL,
    "publicationDate" DATE NOT NULL,
    "numberOfPages" INTEGER NOT NULL,
    "language" VARCHAR(50) NOT NULL,
    "genre" VARCHAR(50) NOT NULL,
    CONSTRAINT "fk_Book_MediaProduct" FOREIGN KEY ("productId") REFERENCES "MediaProduct" ("productId") ON DELETE RESTRICT
);


-- 8. Bảng Artist, CD & Track
CREATE TABLE "Artist" (
    "artistId" SERIAL PRIMARY KEY,
    "name" VARCHAR(100) NOT NULL
);

CREATE TABLE "CD" (
    "productId" INTEGER PRIMARY KEY,
    "recordLabel" VARCHAR(100) NOT NULL,
    "genre" VARCHAR(50) NOT NULL,
    "releaseDate" DATE NOT NULL,
    CONSTRAINT "fk_CD_MediaProduct" FOREIGN KEY ("productId") REFERENCES "MediaProduct" ("productId") ON DELETE RESTRICT
);


CREATE TABLE "Track" (
    "trackId" SERIAL PRIMARY KEY,
    "productId" INTEGER NOT NULL,
    "title" VARCHAR(150) NOT NULL,
    "length" INTEGER NOT NULL,
    CONSTRAINT "fk_Track_CD" FOREIGN KEY ("productId") REFERENCES "CD" ("productId") ON DELETE CASCADE
);
CREATE INDEX "idx_Track_productId" ON "Track" ("productId");

-- 9. Bảng DVD
CREATE TABLE "DVD" (
    "productId" INTEGER PRIMARY KEY,
    "discType" VARCHAR(50) NOT NULL,
    "director" VARCHAR(100) NOT NULL,
    "runtime" INTEGER NOT NULL,
    "studio" VARCHAR(100) NOT NULL,
    "language" VARCHAR(50) NOT NULL,
    "subtitles" VARCHAR(100) NOT NULL,
    "releaseDate" DATE NOT NULL,
    "genre" VARCHAR(50) NOT NULL,
    CONSTRAINT "fk_DVD_MediaProduct" FOREIGN KEY ("productId") REFERENCES "MediaProduct" ("productId") ON DELETE RESTRICT
);

-- 10. Bảng Newspaper & NewspaperSection
CREATE TABLE "Newspaper" (
    "productId" INTEGER PRIMARY KEY,
    "editorInChief" VARCHAR(100) NOT NULL,
    "publisher" VARCHAR(100) NOT NULL,
    "publicationDate" DATE NOT NULL,
    "issueNumber" VARCHAR(50) NOT NULL,
    "publicationFrequency" VARCHAR(50) NOT NULL,
    "ISSN" VARCHAR(20) NOT NULL,
    "language" VARCHAR(50) NOT NULL,
    CONSTRAINT "fk_Newspaper_MediaProduct" FOREIGN KEY ("productId") REFERENCES "MediaProduct" ("productId") ON DELETE RESTRICT
);

CREATE TABLE "NewspaperSection" (
    "sectionId" SERIAL PRIMARY KEY,
    "productId" INTEGER NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    CONSTRAINT "fk_NewspaperSection_Newspaper" FOREIGN KEY ("productId") REFERENCES "Newspaper" ("productId") ON DELETE CASCADE
);
CREATE INDEX "idx_NewspaperSection_productId" ON "NewspaperSection" ("productId");

-- 11. Bảng DeliveryInfo
CREATE TABLE "DeliveryInfo" (
    "deliveryInfoId" SERIAL PRIMARY KEY,
    "receiverName" VARCHAR(100) NOT NULL,
    "phoneNumber" VARCHAR(20) NOT NULL,
    "province" VARCHAR(100) NOT NULL,
    "address" VARCHAR(255) NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "shippingInstructions" VARCHAR(500)
);

-- 12. Bảng Invoice
CREATE TABLE "Invoice" (
    "invoiceId" SERIAL PRIMARY KEY,
    "deliveryInfoId" INTEGER NOT NULL,
    "subtotalExVAT" BIGINT NOT NULL,
    "vatAmount" BIGINT NOT NULL,
    "subtotalIncVAT" BIGINT NOT NULL,
    "deliveryFee" BIGINT NOT NULL,
    "totalAmount" BIGINT NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK ("status" IN ('PENDING','PAID','CANCELLED')),
    CONSTRAINT "fk_Invoice_DeliveryInfo" FOREIGN KEY ("deliveryInfoId") REFERENCES "DeliveryInfo" ("deliveryInfoId") ON DELETE RESTRICT
);
CREATE INDEX "idx_Invoice_deliveryInfoId" ON "Invoice" ("deliveryInfoId");

-- 13. Bảng InvoiceItem
CREATE TABLE "InvoiceItem" (
    "invoiceItemId" SERIAL PRIMARY KEY,
    "invoiceId" INTEGER NOT NULL,
    "productId" INTEGER NOT NULL,
    "productTitleSnapshot" VARCHAR(255) NOT NULL,
    "unitPriceExVAT" BIGINT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "lineAmount" BIGINT NOT NULL,
    CONSTRAINT "fk_InvoiceItem_Invoice" FOREIGN KEY ("invoiceId") REFERENCES "Invoice" ("invoiceId") ON DELETE CASCADE,
    CONSTRAINT "fk_InvoiceItem_MediaProduct" FOREIGN KEY ("productId") REFERENCES "MediaProduct" ("productId") ON DELETE RESTRICT
);
CREATE INDEX "idx_InvoiceItem_invoiceId" ON "InvoiceItem" ("invoiceId");
CREATE INDEX "idx_InvoiceItem_productId" ON "InvoiceItem" ("productId");

-- 14. Bảng Order
CREATE TABLE "Order" (
    "orderId" SERIAL PRIMARY KEY,
    "invoiceId" INTEGER NOT NULL UNIQUE,
    "userId" INTEGER,
    "status" VARCHAR(30) NOT NULL DEFAULT 'PENDING' CHECK ("status" IN ('PENDING','APPROVED','REJECTED')),
    "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP,
    "rejectionReason" VARCHAR(255),
    CONSTRAINT "fk_Order_Invoice" FOREIGN KEY ("invoiceId") REFERENCES "Invoice" ("invoiceId") ON DELETE RESTRICT,
    CONSTRAINT "fk_Order_UserAccount" FOREIGN KEY ("userId") REFERENCES "UserAccount" ("userId") ON DELETE SET NULL
);
CREATE INDEX "idx_Order_invoiceId" ON "Order" ("invoiceId");
CREATE INDEX "idx_Order_userId" ON "Order" ("userId");

-- 15. Many-to-many credits. Products are deactivated instead of physically deleted.
CREATE TABLE "BookAuthor" (
    "productId" INTEGER NOT NULL REFERENCES "Book"("productId") ON DELETE RESTRICT,
    "authorId" INTEGER NOT NULL REFERENCES "Author"("authorId") ON DELETE RESTRICT,
    PRIMARY KEY ("productId", "authorId")
);
CREATE TABLE "CDArtist" (
    "productId" INTEGER NOT NULL REFERENCES "CD"("productId") ON DELETE RESTRICT,
    "artistId" INTEGER NOT NULL REFERENCES "Artist"("artistId") ON DELETE RESTRICT,
    PRIMARY KEY ("productId", "artistId")
);

-- An invoice is immutable once exposed for payment. Edits cancel the old pending
-- invoice and allocate a new invoice; historical attempts remain searchable.
ALTER TABLE "Invoice" ADD COLUMN "finalizationState" VARCHAR(24) NOT NULL DEFAULT 'NOT_STARTED'
    CHECK ("finalizationState" IN ('NOT_STARTED','QUEUED','COMPLETED','NEEDS_REVIEW'));
ALTER TABLE "MediaProduct" ADD CONSTRAINT "ck_product_price"
    CHECK ("originalValue" > 0 AND "currentPrice" BETWEEN CEIL("originalValue"::NUMERIC*0.6) AND FLOOR("originalValue"::NUMERIC*1.2));
ALTER TABLE "MediaProduct" ADD CONSTRAINT "ck_product_stock" CHECK ("stockQuantity" >= 0);
ALTER TABLE "InvoiceItem" ADD CONSTRAINT "ck_invoice_line" CHECK
    ("quantity" > 0 AND "unitPriceExVAT" >= 0 AND "lineAmount" = "unitPriceExVAT" * "quantity");
ALTER TABLE "Invoice" ADD CONSTRAINT "ck_invoice_total" CHECK
    ("subtotalExVAT" >= 0 AND "vatAmount" >= 0 AND "deliveryFee" >= 0
     AND "subtotalIncVAT" = "subtotalExVAT" + "vatAmount"
     AND "totalAmount" = "subtotalIncVAT" + "deliveryFee");

-- 16. Durable initiation record, allocated BEFORE a provider call.
CREATE TABLE "PaymentAttempt" (
    "attemptId" SERIAL PRIMARY KEY,
    "invoiceId" INTEGER NOT NULL REFERENCES "Invoice"("invoiceId") ON DELETE RESTRICT,
    "paymentReference" VARCHAR(13) NOT NULL UNIQUE CHECK ("paymentReference" ~ '^[A-Za-z0-9]{1,13}$'),
    "gateway" VARCHAR(10) NOT NULL CHECK ("gateway" IN ('VIETQR','PAYPAL')),
    "environment" VARCHAR(10) NOT NULL CHECK ("environment" IN ('SANDBOX','LIVE')),
    "merchantAccount" VARCHAR(100) NOT NULL,
    "state" VARCHAR(20) NOT NULL DEFAULT 'INITIATING'
       CHECK ("state" IN ('INITIATING','PENDING','SUCCESS','FAILED','SUPERSEDED','UNKNOWN')),
    "amountVnd" BIGINT NOT NULL CHECK ("amountVnd" > 0),
    "providerAmount" NUMERIC(20,2) NOT NULL CHECK ("providerAmount" > 0),
    "currency" CHAR(3) NOT NULL CHECK ("currency" IN ('VND','USD')),
    "vndPerUnit" NUMERIC(20,8) NOT NULL CHECK ("vndPerUnit" > 0),
    "quoteSource" VARCHAR(100) NOT NULL,
    "quotedAt" TIMESTAMPTZ NOT NULL,
    "quoteExpiresAt" TIMESTAMPTZ NOT NULL,
    "content" VARCHAR(255),
    "qrReference" VARCHAR(100),
    "bankAccount" VARCHAR(100),
    "referenceNumber" VARCHAR(100),
    "providerOrderId" VARCHAR(100),
    "approvalUrl" TEXT,
    "returnStateHash" VARCHAR(128),
    "createRequestId" VARCHAR(108) NOT NULL UNIQUE,
    "captureRequestId" VARCHAR(108) NOT NULL UNIQUE,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK ("quoteExpiresAt" > "quotedAt"),
    CHECK (("gateway"='VIETQR' AND "currency"='VND' AND "vndPerUnit"=1 AND "providerAmount"="amountVnd")
        OR ("gateway"='PAYPAL' AND "currency"='USD')),
    CHECK ("gateway"<>'VIETQR' OR "state" NOT IN ('PENDING','SUCCESS')
        OR ("bankAccount" IS NOT NULL AND "content" IS NOT NULL AND "qrReference" IS NOT NULL)),
    CHECK ("gateway"<>'PAYPAL' OR "state" NOT IN ('PENDING','SUCCESS')
        OR ("providerOrderId" IS NOT NULL AND "approvalUrl" IS NOT NULL AND "returnStateHash" IS NOT NULL))
);
CREATE INDEX "idx_attempt_invoice" ON "PaymentAttempt"("invoiceId");
CREATE UNIQUE INDEX "uq_attempt_active" ON "PaymentAttempt"("invoiceId")
    WHERE "state" IN ('INITIATING','PENDING','UNKNOWN');
CREATE UNIQUE INDEX "uq_paypal_order" ON "PaymentAttempt"("environment","merchantAccount","providerOrderId")
    WHERE "providerOrderId" IS NOT NULL;

-- 17. Accepted evidence only. Pending attempts do not need a transaction ID.
CREATE TABLE "PaymentTransaction" (
    "paymentTransactionId" SERIAL PRIMARY KEY,
    "attemptId" INTEGER NOT NULL UNIQUE REFERENCES "PaymentAttempt"("attemptId") ON DELETE RESTRICT,
    "invoiceId" INTEGER NOT NULL UNIQUE REFERENCES "Invoice"("invoiceId") ON DELETE RESTRICT,
    "gateway" VARCHAR(10) NOT NULL CHECK ("gateway" IN ('VIETQR','PAYPAL')),
    "environment" VARCHAR(10) NOT NULL CHECK ("environment" IN ('SANDBOX','LIVE')),
    "merchantAccount" VARCHAR(100) NOT NULL,
    "providerTransactionId" VARCHAR(100) NOT NULL,
    "providerOrderId" VARCHAR(100),
    "captureId" VARCHAR(100),
    "referenceNumber" VARCHAR(100),
    "content" VARCHAR(255) NOT NULL,
    "amount" BIGINT NOT NULL CHECK ("amount" > 0),
    "providerAmount" NUMERIC(20,2) NOT NULL CHECK ("providerAmount" > 0),
    "currency" CHAR(3) NOT NULL CHECK ("currency" IN ('VND','USD')),
    "status" VARCHAR(20) NOT NULL DEFAULT 'SUCCESS' CHECK ("status"='SUCCESS'),
    "transactionDateTime" TIMESTAMPTZ NOT NULL,
    UNIQUE ("gateway","environment","merchantAccount","providerTransactionId"),
    CHECK ("gateway"<>'PAYPAL' OR ("captureId" IS NOT NULL AND "providerOrderId" IS NOT NULL AND "providerTransactionId"="captureId"))
);

-- 18. One full refund command per successful payment. PENDING/UNKNOWN retain
-- the original request ID and are reconciled before retrying any external call.
CREATE TABLE "RefundTransaction" (
    "refundTransactionId" SERIAL PRIMARY KEY,
    "paymentTransactionId" INTEGER NOT NULL UNIQUE REFERENCES "PaymentTransaction"("paymentTransactionId") ON DELETE RESTRICT,
    "providerRefundId" VARCHAR(100),
    "refundRequestId" VARCHAR(108) NOT NULL UNIQUE,
    "amount" BIGINT NOT NULL CHECK ("amount" > 0),
    "providerAmount" NUMERIC(20,2) NOT NULL CHECK ("providerAmount" > 0),
    "currency" CHAR(3) NOT NULL CHECK ("currency" IN ('VND','USD')),
    "status" VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK ("status" IN ('PENDING','SUCCESS','FAILED','UNKNOWN')),
    "refundDateTime" TIMESTAMPTZ,
    CHECK ("status"<>'SUCCESS' OR ("providerRefundId" IS NOT NULL AND "refundDateTime" IS NOT NULL))
);

-- 19. Transactional outbox: business changes and commands commit together.
CREATE TABLE "OutboxEvent" (
    "eventId" BIGSERIAL PRIMARY KEY,
    "dedupKey" VARCHAR(160) NOT NULL UNIQUE,
    "eventType" VARCHAR(40) NOT NULL CHECK ("eventType" IN
       ('PAYMENT_VERIFIED','INVOICE_EMAIL','ACCOUNT_EMAIL_CHANGED','ORDER_DECISION','PAYPAL_REFUND')),
    "aggregateId" INTEGER NOT NULL,
    "payload" JSONB NOT NULL,
    "state" VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK ("state" IN ('PENDING','PROCESSING','SENT','FAILED')),
    "attempts" INTEGER NOT NULL DEFAULT 0 CHECK ("attempts">=0),
    "availableAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedUntil" TIMESTAMPTZ,
    "leaseToken" UUID,
    "lastError" VARCHAR(500),
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMPTZ,
    CHECK ("state"<>'PROCESSING' OR ("lockedUntil" IS NOT NULL AND "leaseToken" IS NOT NULL))
);
CREATE INDEX "idx_outbox_delivery" ON "OutboxEvent"("state","availableAt");

-- 20. Unmatched, conflicting, superseded or stock-conflict money is retained.
CREATE TABLE "ReconciliationCase" (
    "caseId" BIGSERIAL PRIMARY KEY,
    "attemptId" INTEGER REFERENCES "PaymentAttempt"("attemptId") ON DELETE RESTRICT,
    "evidenceKey" VARCHAR(200) NOT NULL UNIQUE,
    "reason" VARCHAR(100) NOT NULL,
    "financialEvidence" JSONB NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK ("status" IN ('OPEN','RESOLVED')),
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

COMMENT ON COLUMN "PaymentAttempt"."vndPerUnit" IS 'Immutable quote: VND per one USD; VIETQR uses 1. USD = round(amountVnd / vndPerUnit, 2), HALF_UP.';
COMMENT ON COLUMN "PaymentTransaction"."providerTransactionId" IS 'VietQR transactionid; PayPal completed capture.id. Never a PayPal order ID.';
COMMENT ON COLUMN "Invoice"."finalizationState" IS 'Paid receipt may precede order finalization; S09 requires COMPLETED. NEEDS_REVIEW preserves paid evidence.';


-- 002_guest_checkout.sql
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


-- 003_product_integrity_and_history.sql
-- Do not edit checksummed migrations 001/002. No history rows are deleted.
-- Optional fields follow Problem Statement v3.2 and SRS Table 19.
ALTER TABLE "Book" ALTER COLUMN "numberOfPages" DROP NOT NULL,
  ALTER COLUMN "language" DROP NOT NULL, ALTER COLUMN "genre" DROP NOT NULL;
ALTER TABLE "CD" ALTER COLUMN "releaseDate" DROP NOT NULL;
ALTER TABLE "DVD" ALTER COLUMN "releaseDate" DROP NOT NULL, ALTER COLUMN "genre" DROP NOT NULL;
ALTER TABLE "Newspaper" ALTER COLUMN "issueNumber" DROP NOT NULL,
  ALTER COLUMN "publicationFrequency" DROP NOT NULL, ALTER COLUMN "ISSN" DROP NOT NULL,
  ALTER COLUMN "language" DROP NOT NULL;

-- NOT VALID preserves legacy rows needing a data-quality review, while enforcing future writes.
-- Never invent descriptions, dimensions, barcodes or physical disc formats for existing products.
ALTER TABLE "MediaProduct" ADD CONSTRAINT "ck_product_required_fields" CHECK (
  "category" IN ('BOOK','CD','DVD','NEWSPAPER') AND LENGTH(BTRIM("title"))>0
  AND "description" IS NOT NULL AND LENGTH(BTRIM("description"))>0
  AND "barcode" IS NOT NULL AND LENGTH(BTRIM("barcode"))>0
  AND "height" IS NOT NULL AND "height">0 AND "height"<'Infinity'::float8
  AND "width" IS NOT NULL AND "width">0 AND "width"<'Infinity'::float8
  AND "length" IS NOT NULL AND "length">0 AND "length"<'Infinity'::float8
  AND "weight" IS NOT NULL AND "weight">0 AND "weight"<'Infinity'::float8
) NOT VALID;
-- If duplicate existing barcodes prevent this index, stop and review; never silently deduplicate.
CREATE UNIQUE INDEX "uq_product_barcode" ON "MediaProduct" ("barcode");
ALTER TABLE "Book" ADD CONSTRAINT "ck_book_optional_pages" CHECK ("numberOfPages" IS NULL OR "numberOfPages">0) NOT VALID;
ALTER TABLE "DVD" ADD CONSTRAINT "ck_dvd_type" CHECK ("discType" IN ('Blu-ray','HD-DVD')) NOT VALID;

-- A nullable live FK plus a required identity snapshot reconciles physical deletion and historical traceability.
ALTER TABLE "ProductHistory" ADD COLUMN "productIdSnapshot" INTEGER;
UPDATE "ProductHistory" SET "productIdSnapshot"="productId";
ALTER TABLE "ProductHistory" ALTER COLUMN "productIdSnapshot" SET NOT NULL,
  ALTER COLUMN "productId" DROP NOT NULL, DROP CONSTRAINT "fk_ProductHistory_MediaProduct";
ALTER TABLE "ProductHistory" ADD CONSTRAINT "fk_ProductHistory_MediaProduct"
  FOREIGN KEY ("productId") REFERENCES "MediaProduct"("productId") ON DELETE SET NULL;
CREATE INDEX "idx_history_snapshot" ON "ProductHistory"("productIdSnapshot","historyId");
ALTER TABLE "StockAdjustment" ADD COLUMN "productIdSnapshot" INTEGER;
UPDATE "StockAdjustment" SET "productIdSnapshot"="productId";
ALTER TABLE "StockAdjustment" ALTER COLUMN "productIdSnapshot" SET NOT NULL,
  ALTER COLUMN "productId" DROP NOT NULL, DROP CONSTRAINT "fk_StockAdjustment_MediaProduct";
ALTER TABLE "StockAdjustment" ADD CONSTRAINT "fk_StockAdjustment_MediaProduct"
  FOREIGN KEY ("productId") REFERENCES "MediaProduct"("productId") ON DELETE SET NULL;
ALTER TABLE "StockAdjustment" ADD CONSTRAINT "ck_stock_adjustment_reason"
  CHECK ("quantityChange"<>0 AND LENGTH(BTRIM("reason"))>0) NOT VALID;
ALTER TABLE "InvoiceItem" ADD COLUMN "productIdSnapshot" INTEGER;
UPDATE "InvoiceItem" SET "productIdSnapshot"="productId";
ALTER TABLE "InvoiceItem" ALTER COLUMN "productIdSnapshot" SET NOT NULL,
  ALTER COLUMN "productId" DROP NOT NULL,
  DROP CONSTRAINT "fk_InvoiceItem_MediaProduct", DROP CONSTRAINT "fk_InvoiceItem_Invoice";
ALTER TABLE "InvoiceItem" ADD CONSTRAINT "fk_InvoiceItem_MediaProduct"
  FOREIGN KEY ("productId") REFERENCES "MediaProduct"("productId") ON DELETE SET NULL;
ALTER TABLE "InvoiceItem" ADD CONSTRAINT "fk_InvoiceItem_Invoice"
  FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("invoiceId") ON DELETE RESTRICT;

-- Only exclusively owned, nonhistorical subtype records cascade.
ALTER TABLE "Book" DROP CONSTRAINT "fk_Book_MediaProduct";
ALTER TABLE "Book" ADD CONSTRAINT "fk_Book_MediaProduct" FOREIGN KEY ("productId") REFERENCES "MediaProduct"("productId") ON DELETE CASCADE;
ALTER TABLE "CD" DROP CONSTRAINT "fk_CD_MediaProduct";
ALTER TABLE "CD" ADD CONSTRAINT "fk_CD_MediaProduct" FOREIGN KEY ("productId") REFERENCES "MediaProduct"("productId") ON DELETE CASCADE;
ALTER TABLE "DVD" DROP CONSTRAINT "fk_DVD_MediaProduct";
ALTER TABLE "DVD" ADD CONSTRAINT "fk_DVD_MediaProduct" FOREIGN KEY ("productId") REFERENCES "MediaProduct"("productId") ON DELETE CASCADE;
ALTER TABLE "Newspaper" DROP CONSTRAINT "fk_Newspaper_MediaProduct";
ALTER TABLE "Newspaper" ADD CONSTRAINT "fk_Newspaper_MediaProduct" FOREIGN KEY ("productId") REFERENCES "MediaProduct"("productId") ON DELETE CASCADE;
ALTER TABLE "BookAuthor" DROP CONSTRAINT "BookAuthor_productId_fkey";
ALTER TABLE "BookAuthor" ADD CONSTRAINT "BookAuthor_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Book"("productId") ON DELETE CASCADE;
ALTER TABLE "CDArtist" DROP CONSTRAINT "CDArtist_productId_fkey";
ALTER TABLE "CDArtist" ADD CONSTRAINT "CDArtist_productId_fkey" FOREIGN KEY ("productId") REFERENCES "CD"("productId") ON DELETE CASCADE;

CREATE TABLE "ProductDeletionQuota" (
  "userId" INTEGER NOT NULL REFERENCES "UserAccount"("userId") ON DELETE RESTRICT,
  "businessDate" DATE NOT NULL,
  "deletedCount" INTEGER NOT NULL CHECK ("deletedCount" BETWEEN 0 AND 20),
  PRIMARY KEY ("userId","businessDate")
);
COMMENT ON TABLE "ProductDeletionQuota" IS 'Per-manager delete/deactivate requests; calendar day in Asia/Ho_Chi_Minh. Both outcomes count to prevent bypass.';


-- 004_payment_reservations.sql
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


-- 005_staff_security.sql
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


-- 006_operational_safety.sql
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


-- 007_design_alignment.sql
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



-- 008_operations_review.sql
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
