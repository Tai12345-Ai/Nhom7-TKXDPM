BEGIN;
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
COMMIT;
