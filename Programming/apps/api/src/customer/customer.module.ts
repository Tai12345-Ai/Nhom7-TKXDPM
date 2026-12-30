import { Module } from '@nestjs/common';
import { CartController } from './cart.controller';
import { ProductCatalogController } from './product-catalog.controller';
import { CART_READER, PlaceOrderController } from './place-order.controller';
import { ProductsModule } from '../products/products.module';
import { SessionModule } from '../session/session.module';
import { CartApi, CheckoutApi, DeliveryLocationApi, HealthApi, ProductCatalogApi, SessionApi } from './customer.api';
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling - DI. Chỉ dùng ProductsModule và SessionModule; không phụ thuộc payments và không module nào phụ thuộc customer.
 *
 * Cohesion - Functional (mức package). Luồng mua hàng của khách: danh mục, giỏ, đặt hàng.
 */
@Module({
  imports: [ProductsModule, SessionModule],
  controllers: [HealthApi, SessionApi, ProductCatalogApi, DeliveryLocationApi, CartApi, CheckoutApi],
  providers: [CartController, { provide: CART_READER, useExisting: CartController }, ProductCatalogController, PlaceOrderController],
})
export class CustomerModule {}
