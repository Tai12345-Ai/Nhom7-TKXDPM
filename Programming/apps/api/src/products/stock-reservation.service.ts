import { Injectable } from '@nestjs/common';
import { Queryable } from '../infrastructure/database';
import { InsufficientStockException } from '../exceptions/aims.exceptions';

export interface StockItem { productId: number; quantity: number }

/**
 * Giữ hàng cho một lượt thanh toán: HELD → CONSUMED (đã bán) hoặc RELEASED (trả lại kho).
 * Mọi thao tác chạy trong transaction của bên gọi (client), không tự mở transaction.
 *
 * Lab 11 - Coupling: Data; Common trên bảng StockReservation, nay chỉ còn một lớp ghi. Cohesion: Communicational.
 * Lab 12 - [SRP-02] ĐÃ SỬA phần giữ kho: tách khỏi AIMSPaymentService; câu lệnh trả hàng trước đây lặp ở 4 lớp.
 */
@Injectable()
export class StockReservationService {
  /** Khóa sản phẩm và kiểm tra còn đủ hàng sau khi trừ phần người khác đang giữ. */
  async assertAvailable(client: Queryable, items: StockItem[]) {
    const ids = items.map(i => i.productId);
    const products = (await client.query('SELECT * FROM "MediaProduct" WHERE "productId"=ANY($1::int[]) ORDER BY "productId" FOR UPDATE', [ids])).rows;
    const reserved = (await client.query('SELECT "productId",SUM("quantity")::int AS "held" FROM "StockReservation" WHERE "productId"=ANY($1::int[]) AND "state"=\'HELD\' GROUP BY "productId"', [ids])).rows;
    for (const item of items) {
      const product = products.find(p => p.productId === item.productId), held = reserved.find(r => r.productId === item.productId)?.held ?? 0;
      if (!product || product.status !== 'AVAILABLE' || product.stockQuantity - held < item.quantity) throw new InsufficientStockException('Tồn kho không đủ để giữ chỗ thanh toán.');
    }
  }
  async hold(client: Queryable, attemptId: number, items: StockItem[]) {
    for (const item of items) await client.query('INSERT INTO "StockReservation" ("attemptId","productId","productIdSnapshot","quantity") VALUES ($1,$2,$2,$3)', [attemptId, item.productId, item.quantity]);
  }
  release(client: Queryable, attemptId: number) {
    return client.query('UPDATE "StockReservation" SET "state"=\'RELEASED\' WHERE "attemptId"=$1 AND "state"=\'HELD\'', [attemptId]);
  }
  /** Giữ lại hàng đã trả, dùng khi tiền VietQR về muộn. */
  holdAgain(client: Queryable, attemptId: number) {
    return client.query('UPDATE "StockReservation" SET "state"=\'HELD\' WHERE "attemptId"=$1 AND "state"=\'RELEASED\'', [attemptId]);
  }
  consume(client: Queryable, attemptId: number) {
    return client.query('UPDATE "StockReservation" SET "state"=\'CONSUMED\' WHERE "attemptId"=$1 AND "state"=\'HELD\'', [attemptId]);
  }
}
