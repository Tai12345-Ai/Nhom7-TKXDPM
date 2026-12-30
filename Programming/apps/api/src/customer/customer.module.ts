import { Module } from '@nestjs/common';
import { ORDER_FINALIZER } from '../payments/payment.ports';
import { CartController } from './cart.controller';
import { ProductCatalogController } from './product-catalog.controller';
import { PlaceOrderController } from './place-order.controller';
import { CustomerGuard, Sessions } from './session';
import { CartApi, CheckoutApi, DeliveryLocationApi, HealthApi, ProductCatalogApi, SessionApi } from './customer.api';
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling - DI. Export Sessions/CustomerGuard (cho PaymentsModule), ProductCatalogController (cho
 * ManagerModule), PlaceOrderController (cho ReconciliationService chốt lại đơn đã trả tiền) và
 * ORDER_FINALIZER — payments chỉ thấy interface IOrderFinalizer, không thấy PlaceOrderController.
 *
 * Cohesion - Functional (mức package). Toàn bộ luồng mua hàng của khách: phiên, danh mục, giỏ, đặt
 * hàng.
 */
@Module({
  controllers: [HealthApi, SessionApi, ProductCatalogApi, DeliveryLocationApi, CartApi, CheckoutApi],
  providers: [Sessions, CustomerGuard, CartController, ProductCatalogController, PlaceOrderController,
    { provide: ORDER_FINALIZER, useExisting: PlaceOrderController }],
  exports: [Sessions, CustomerGuard, ProductCatalogController, PlaceOrderController, ORDER_FINALIZER],
})
export class CustomerModule {}
