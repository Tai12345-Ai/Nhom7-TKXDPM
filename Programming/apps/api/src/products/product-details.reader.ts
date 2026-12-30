import { Inject, Injectable } from '@nestjs/common';
import { money } from '../entities/money';
import { Database, Queryable } from '../infrastructure/database';
import { MEDIA_DETAILS_LOADERS, MediaDetails, MediaDetailsLoaders, noMediaDetails } from './media-details.loader';

/** Số còn mua được = tồn kho trừ phần đang giữ cho các lượt thanh toán chưa xong. */
export const PRODUCT_COLUMNS = `*,GREATEST(0,"stockQuantity"-COALESCE((SELECT SUM(r."quantity") FROM "StockReservation" r WHERE r."productId"="MediaProduct"."productId" AND r."state"='HELD'),0))::int AS "availableStockQuantity"`;
/** Giá BIGINT của PostgreSQL về dạng chuỗi; chuẩn hóa một chỗ cho danh mục, chi tiết và màn hình quản lý. */
export function normalizePrices(row: any) { return { ...row, currentPrice: money(row.currentPrice), originalValue: money(row.originalValue) }; }

/**
 * Ghép dòng MediaProduct với thông tin riêng theo loại. Dùng chung cho khách (UC04), Product Manager và lịch sử sản phẩm (UC11).
 *
 * Lab 11 - Coupling: Data; DI (danh sách MediaDetailsLoader). Cohesion: Functional.
 * Lab 12 - [SRP-05] ĐÃ SỬA: việc ghép chi tiết rời khỏi ProductCatalogController. [OCP-02] ĐÃ SỬA: tra loader theo category.
 */
@Injectable()
export class ProductDetailsReader {
  constructor(private readonly db: Database, @Inject(MEDIA_DETAILS_LOADERS) private readonly loaders: MediaDetailsLoaders) {}
  /** db: truyền client của transaction đang mở khi cần đọc cùng khóa (lịch sử sản phẩm). */
  async describe(row: any, db: Queryable = this.db): Promise<any> {
    return { ...row, ...await this.mediaDetails(db, row.category, row.productId) };
  }
  private mediaDetails(db: Queryable, category: string, productId: number): Promise<MediaDetails> {
    return Object.hasOwn(this.loaders, category) ? this.loaders[category].load(db, productId) : Promise.resolve(noMediaDetails());
  }
}
