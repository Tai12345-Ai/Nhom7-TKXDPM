import { Module } from '@nestjs/common';
import { defaultMediaDetailsLoaders, MEDIA_DETAILS_LOADERS } from './media-details.loader';
import { ProductDetailsReader } from './product-details.reader';
import { StockReservationService } from './stock-reservation.service';

/** Phần sản phẩm và tồn kho dùng chung cho customer, manager và payments; không phụ thuộc ngược ba module đó. */
@Module({
  providers: [ProductDetailsReader, StockReservationService, { provide: MEDIA_DETAILS_LOADERS, useFactory: defaultMediaDetailsLoaders }],
  exports: [ProductDetailsReader, StockReservationService],
})
export class ProductsModule {}
