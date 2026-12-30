import { Injectable } from '@nestjs/common';
import { ResourceNotFoundException } from '../exceptions/aims.exceptions';
import { Database } from '../infrastructure/database';
import { normalizePrices, PRODUCT_COLUMNS, ProductDetailsReader } from '../products/product-details.reader';

/**
 * Product Manager xem chi tiết sản phẩm (UC11), kể cả sản phẩm đã ngừng bán.
 * Lab 12 - [SRP-05][DIP-04] ĐÃ SỬA: tách khỏi ProductCatalogController của khách nên package manager không còn phụ thuộc customer ở luồng này.
 */
@Injectable()
export class ManagedProductQuery {
  constructor(private readonly db: Database, private readonly reader: ProductDetailsReader) {}
  async getManagedProductDetails(productId: number) {
    const row = (await this.db.query(`SELECT ${PRODUCT_COLUMNS} FROM "MediaProduct" WHERE "productId"=$1`, [productId])).rows[0];
    if (!row) throw new ResourceNotFoundException('Không tìm thấy sản phẩm.');
    return this.reader.describe(normalizePrices(row));
  }
}
