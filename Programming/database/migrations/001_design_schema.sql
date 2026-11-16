BEGIN;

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
COMMIT;
