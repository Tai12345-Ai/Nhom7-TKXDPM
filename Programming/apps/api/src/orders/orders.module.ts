import { Module } from '@nestjs/common';
import { ProductsModule } from '../products/products.module';
import { OrderFinalizer } from './order-finalizer';
import { ORDER_FINALIZER } from './order-finalizer.port';

/**
 * Lab 11 - Coupling DI: PaymentsModule và ManagerModule chỉ nhận token ORDER_FINALIZER, không thấy lớp OrderFinalizer.
 * Cohesion Functional (mức package): biến hóa đơn đã trả tiền thành đơn hàng chờ duyệt.
 */
@Module({ imports: [ProductsModule], providers: [OrderFinalizer, { provide: ORDER_FINALIZER, useExisting: OrderFinalizer }], exports: [ORDER_FINALIZER] })
export class OrdersModule {}
