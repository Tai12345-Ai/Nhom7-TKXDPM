-- Mô hình dữ liệu nộp ở Lab 09 (20 bảng nghiệp vụ), khớp với ERD.png và DatabaseDescription.pdf cùng thư mục.
-- Chương trình hiện chạy 33 bảng; bản đầy đủ và đúng với code: Programming/database/schema/schema.sql.
-- 13 bảng thêm khi cài đặt:
--   Quan hệ nhiều tác giả/nghệ sĩ: BookAuthor, CDArtist
--   Phiên khách và giỏ hàng: CheckoutSession, CartLine, InvoiceAccess
--   Thanh toán: PaymentAttempt, StockReservation, ReconciliationCase, OutboxEvent
--   Nhân viên và giới hạn: StaffSession, PasswordReset, LoginThrottle, ProductDeletionQuota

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
    "email" VARCHAR(100) NOT NULL UNIQUE,
    "passwordHash" VARCHAR(255) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    CONSTRAINT "fk_UserAccount_Role" FOREIGN KEY ("roleId") REFERENCES "Role" ("roleId") ON DELETE RESTRICT
);
CREATE INDEX "idx_UserAccount_roleId" ON "UserAccount" ("roleId");

-- 3. Bảng AuditLog
CREATE TABLE "AuditLog" (
    "auditLogId" SERIAL PRIMARY KEY,
    "userId" INTEGER NOT NULL,
    "action" VARCHAR(100) NOT NULL,
    "target" VARCHAR(100) NOT NULL,
    "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "details" TEXT,
    CONSTRAINT "fk_AuditLog_UserAccount" FOREIGN KEY ("userId") REFERENCES "UserAccount" ("userId") ON DELETE CASCADE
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
    "originalValue" INTEGER NOT NULL,
    "currentPrice" INTEGER NOT NULL,
    "stockQuantity" INTEGER NOT NULL DEFAULT 0,
    "status" VARCHAR(20) NOT NULL DEFAULT 'AVAILABLE'
);

-- 5. Bảng StockAdjustment
CREATE TABLE "StockAdjustment" (
    "adjustmentId" SERIAL PRIMARY KEY,
    "productId" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,
    "quantityChange" INTEGER NOT NULL,
    "reason" VARCHAR(255) NOT NULL,
    "adjustedAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "fk_StockAdjustment_MediaProduct" FOREIGN KEY ("productId") REFERENCES "MediaProduct" ("productId") ON DELETE CASCADE,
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
    CONSTRAINT "fk_ProductHistory_MediaProduct" FOREIGN KEY ("productId") REFERENCES "MediaProduct" ("productId") ON DELETE CASCADE,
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
    "authorId" INTEGER,
    "coverType" VARCHAR(50) NOT NULL,
    "publisher" VARCHAR(100) NOT NULL,
    "publicationDate" DATE NOT NULL,
    "numberOfPages" INTEGER NOT NULL,
    "language" VARCHAR(50) NOT NULL,
    "genre" VARCHAR(50) NOT NULL,
    CONSTRAINT "fk_Book_MediaProduct" FOREIGN KEY ("productId") REFERENCES "MediaProduct" ("productId") ON DELETE CASCADE,
    CONSTRAINT "fk_Book_Author" FOREIGN KEY ("authorId") REFERENCES "Author" ("authorId") ON DELETE SET NULL
);
CREATE INDEX "idx_Book_authorId" ON "Book" ("authorId");

-- 8. Bảng Artist, CD & Track
CREATE TABLE "Artist" (
    "artistId" SERIAL PRIMARY KEY,
    "name" VARCHAR(100) NOT NULL
);

CREATE TABLE "CD" (
    "productId" INTEGER PRIMARY KEY,
    "artistId" INTEGER,
    "recordLabel" VARCHAR(100) NOT NULL,
    "genre" VARCHAR(50) NOT NULL,
    "releaseDate" DATE NOT NULL,
    CONSTRAINT "fk_CD_MediaProduct" FOREIGN KEY ("productId") REFERENCES "MediaProduct" ("productId") ON DELETE CASCADE,
    CONSTRAINT "fk_CD_Artist" FOREIGN KEY ("artistId") REFERENCES "Artist" ("artistId") ON DELETE SET NULL
);
CREATE INDEX "idx_CD_artistId" ON "CD" ("artistId");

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
    CONSTRAINT "fk_DVD_MediaProduct" FOREIGN KEY ("productId") REFERENCES "MediaProduct" ("productId") ON DELETE CASCADE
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
    CONSTRAINT "fk_Newspaper_MediaProduct" FOREIGN KEY ("productId") REFERENCES "MediaProduct" ("productId") ON DELETE CASCADE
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
    "email" VARCHAR(100),
    "shippingInstructions" VARCHAR(255)
);

-- 12. Bảng Invoice
CREATE TABLE "Invoice" (
    "invoiceId" SERIAL PRIMARY KEY,
    "deliveryInfoId" INTEGER NOT NULL,
    "subtotalExVAT" INTEGER NOT NULL,
    "vatAmount" INTEGER NOT NULL,
    "subtotalIncVAT" INTEGER NOT NULL,
    "deliveryFee" INTEGER NOT NULL,
    "totalAmount" INTEGER NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    CONSTRAINT "fk_Invoice_DeliveryInfo" FOREIGN KEY ("deliveryInfoId") REFERENCES "DeliveryInfo" ("deliveryInfoId") ON DELETE RESTRICT
);
CREATE INDEX "idx_Invoice_deliveryInfoId" ON "Invoice" ("deliveryInfoId");

-- 13. Bảng InvoiceItem
CREATE TABLE "InvoiceItem" (
    "invoiceItemId" SERIAL PRIMARY KEY,
    "invoiceId" INTEGER NOT NULL,
    "productId" INTEGER NOT NULL,
    "productTitleSnapshot" VARCHAR(255) NOT NULL,
    "unitPriceExVAT" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL,
    "lineAmount" INTEGER NOT NULL,
    CONSTRAINT "fk_InvoiceItem_Invoice" FOREIGN KEY ("invoiceId") REFERENCES "Invoice" ("invoiceId") ON DELETE CASCADE,
    CONSTRAINT "fk_InvoiceItem_MediaProduct" FOREIGN KEY ("productId") REFERENCES "MediaProduct" ("productId") ON DELETE RESTRICT
);
CREATE INDEX "idx_InvoiceItem_invoiceId" ON "InvoiceItem" ("invoiceId");
CREATE INDEX "idx_InvoiceItem_productId" ON "InvoiceItem" ("productId");

-- 14. Bảng Order
CREATE TABLE "Order" (
    "orderId" SERIAL PRIMARY KEY,
    "invoiceId" INTEGER NOT NULL,
    "userId" INTEGER,
    "status" VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP,
    "rejectionReason" VARCHAR(255),
    CONSTRAINT "fk_Order_Invoice" FOREIGN KEY ("invoiceId") REFERENCES "Invoice" ("invoiceId") ON DELETE RESTRICT,
    CONSTRAINT "fk_Order_UserAccount" FOREIGN KEY ("userId") REFERENCES "UserAccount" ("userId") ON DELETE SET NULL
);
CREATE INDEX "idx_Order_invoiceId" ON "Order" ("invoiceId");
CREATE INDEX "idx_Order_userId" ON "Order" ("userId");

-- 15. Bảng PaymentTransaction
CREATE TABLE "PaymentTransaction" (
    "paymentTransactionId" SERIAL PRIMARY KEY,
    "invoiceId" INTEGER NOT NULL,
    "gateway" VARCHAR(50) NOT NULL,
    "providerTransactionId" VARCHAR(100) NOT NULL,
    "content" VARCHAR(255) NOT NULL,
    "amount" INTEGER NOT NULL,
    "status" VARCHAR(20) NOT NULL,
    "transactionDateTime" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "fk_PaymentTransaction_Invoice" FOREIGN KEY ("invoiceId") REFERENCES "Invoice" ("invoiceId") ON DELETE CASCADE
);
CREATE INDEX "idx_PaymentTransaction_invoiceId" ON "PaymentTransaction" ("invoiceId");

-- 16. Bảng RefundTransaction
CREATE TABLE "RefundTransaction" (
    "refundTransactionId" SERIAL PRIMARY KEY,
    "paymentTransactionId" INTEGER NOT NULL,
    "providerRefundId" VARCHAR(100) NOT NULL,
    "amount" INTEGER NOT NULL,
    "status" VARCHAR(20) NOT NULL,
    "refundDateTime" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "fk_RefundTransaction_PaymentTransaction" FOREIGN KEY ("paymentTransactionId") REFERENCES "PaymentTransaction" ("paymentTransactionId") ON DELETE CASCADE
);
CREATE INDEX "idx_RefundTransaction_paymentTransactionId" ON "RefundTransaction" ("paymentTransactionId");

COMMIT;