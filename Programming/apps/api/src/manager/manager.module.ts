import { Body, Controller, Delete, Get, Inject, Injectable, Module, OnModuleDestroy, OnModuleInit, Param, ParseIntPipe, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsIn, IsInt, IsOptional, IsString, Length, Max, MaxLength, Min } from 'class-validator';
import { CustomerModule } from '../customer/customer.module';
import { ProductCatalogController } from '../customer/product-catalog.controller';
import { APP_CONFIG, AppConfig } from '../infrastructure/config';
import { NotificationsModule } from '../notifications/notifications.module';
import { OutboxDispatcher } from '../notifications/outbox';
import { PaymentsModule } from '../payments/payments.module';
import { StaffModule } from '../staff/staff.module';
import { StaffGuard } from '../staff/authentication.controller';
import { requireRole, StaffRequest } from '../staff/staff-authorization';
import { OrderReviewService } from './order-review.service';
import { PendingOrderController } from './pending-order.controller';
import { RECONCILIATION_ACTIONS, ReconciliationAction, ReconciliationService } from './reconciliation.service';
import { ProductInput, ProductManagementController } from './product-management.controller';

/** Lab 11 - Coupling Data / Cohesion Functional: ràng buộc 1–10 id duy nhất cho một lần xóa. */
class DeleteProducts { @IsArray() @ArrayMinSize(1) @ArrayMaxSize(10) @ArrayUnique() @IsInt({ each: true }) ids!: number[]; }
/** Lab 11 - Coupling Data / Cohesion Functional: mức điều chỉnh tồn kho và lý do. */
class StockChange { @IsInt() @Min(-2147483647) @Max(2147483647) change!: number; @IsString() @Length(1, 255) reason!: string; }
/** Lab 11 - Coupling Data / Cohesion Functional: lý do từ chối (UC17). */
class RejectOrder { @IsString() @Length(1, 255) reason!: string; }
/** Lab 11 - Coupling Data / Cohesion Functional: cách khép một hồ sơ đối soát và ghi chú. */
class ResolveCase { @IsIn([...RECONCILIATION_ACTIONS]) action!: ReconciliationAction; @IsOptional() @IsString() @MaxLength(500) note?: string; }

/**
 * Boundary HTTP cho ProductListScreen, ProductFormDialog, StockAdjustmentDialog, ProductHistoryScreen.
 *
 * Lab 11 - Coupling - Data: chỉ chuyển userId, id, DTO. requireRole ở boundary là kiểm tra sớm; control
 * class vẫn tự kiểm tra lại trong transaction. Cohesion - Communicational: cùng dữ liệu sản phẩm.
 */
/**
 * Lab 12 - SOLID · PIC: Vũ Tuấn Minh (UC11), Đỗ Văn Tài (UC04)
 * [DIP-04] VI PHẠM. Boundary của package manager phụ thuộc lớp cụ thể ProductCatalogController của package
 *   customer (getManagedProductDetails). Hai package bị gắn với nhau qua chi tiết hiện thực.
 *   → Cải tiến: interface IManagedProductQuery do manager định nghĩa; customer (hoặc repository) hiện thực.
 * [SRP][OCP][LSP][ISP] Đạt. Chỉ chuyển HTTP ↔ lời gọi control class.
 */
@Controller('staff/products')
@UseGuards(StaffGuard)
export class ProductManagementApi {
  constructor(private readonly products: ProductManagementController, private readonly catalog: ProductCatalogController) {}
  @Get() list(@Req() req: StaffRequest, @Query('page') page = '1', @Query('q') q = '') { return this.products.listProducts(req.staff.userId, Number(page), q); }
  @Get(':id') details(@Req() req: StaffRequest, @Param('id', ParseIntPipe) id: number) { requireRole(req.staff, 'PRODUCT_MANAGER'); return this.catalog.getManagedProductDetails(id); }
  @Post() create(@Req() req: StaffRequest, @Body() input: ProductInput) { requireRole(req.staff, 'PRODUCT_MANAGER'); return this.products.addProduct(req.staff.userId, input); }
  @Put(':id') edit(@Req() req: StaffRequest, @Param('id', ParseIntPipe) id: number, @Body() input: ProductInput) { requireRole(req.staff, 'PRODUCT_MANAGER'); return this.products.updateProduct(req.staff.userId, id, input); }
  @Delete() remove(@Req() req: StaffRequest, @Body() input: DeleteProducts) { requireRole(req.staff, 'PRODUCT_MANAGER'); return this.products.removeProducts(req.staff.userId, input.ids); }
  @Patch(':id/stock') stock(@Req() req: StaffRequest, @Param('id', ParseIntPipe) id: number, @Body() input: StockChange) { requireRole(req.staff, 'PRODUCT_MANAGER'); return this.products.adjustStock(req.staff.userId, id, input.change, input.reason); }
  @Post(':id/reactivate') reactivate(@Req() req: StaffRequest, @Param('id', ParseIntPipe) id: number) { requireRole(req.staff, 'PRODUCT_MANAGER'); return this.products.reactivateProduct(req.staff.userId, id); }
  @Get(':id/stock-adjustments') adjustments(@Req() req: StaffRequest, @Param('id', ParseIntPipe) id: number) { requireRole(req.staff, 'PRODUCT_MANAGER'); return this.products.getStockAdjustments(req.staff.userId, id); }
  @Get(':id/history') history(@Req() req: StaffRequest, @Param('id', ParseIntPipe) id: number) { requireRole(req.staff, 'PRODUCT_MANAGER'); return this.products.getProductHistory(req.staff.userId, id); }
}

/**
 * Boundary HTTP cho PendingOrderListScreen và OrderDetailScreen (requestApprove / requestReject).
 *
 * Lab 11 - Coupling - Data. Route /approve và /reject thay cho /decision {decision} (control coupling).
 * Cohesion - Communicational: cùng danh sách đơn chờ duyệt.
 */
@Controller('staff/orders')
@UseGuards(StaffGuard)
export class PendingOrderApi {
  constructor(private readonly orders: PendingOrderController) {}
  @Get() pending(@Req() req: StaffRequest, @Query('page') page = '1', @Query('status') status = 'PENDING') { return this.orders.listPendingOrders(req.staff, Number(page), status); }
  @Get(':id') details(@Req() req: StaffRequest, @Param('id', ParseIntPipe) id: number) { return this.orders.viewOrderDetails(req.staff, id); }
  @Post(':id/approve') approve(@Req() req: StaffRequest, @Param('id', ParseIntPipe) id: number) { return this.orders.approveOrder(req.staff, id); }
  @Post(':id/reject') reject(@Req() req: StaffRequest, @Param('id', ParseIntPipe) id: number, @Body() input: RejectOrder) { return this.orders.rejectOrder(req.staff, id, input.reason); }
  @Post(':id/retry-refund') retryRefund(@Req() req: StaffRequest, @Param('id', ParseIntPipe) id: number) { return this.orders.retryRefund(req.staff, id); }
}

/** Boundary HTTP cho ReconciliationListScreen. Lab 11 - Coupling Data / Cohesion Communicational: cùng hồ sơ đối soát. */
@Controller('staff/reconciliation')
@UseGuards(StaffGuard)
export class ReconciliationApi {
  constructor(private readonly cases: ReconciliationService) {}
  @Get() list(@Req() req: StaffRequest, @Query('status') status = 'OPEN', @Query('page') page = '1') { return this.cases.listCases(req.staff, status, Number(page)); }
  @Post(':id/resolve') resolve(@Req() req: StaffRequest, @Param('id', ParseIntPipe) id: number, @Body() input: ResolveCase) { return this.cases.resolve(req.staff, id, input.action, input.note ?? ''); }
}

/**
 * Subscribes OrderReviewService.retryRefund to PAYPAL_REFUND outbox events (inversion: notifications knows nothing about refunds).
 * Hoàn tiền dở dang được thử lại mỗi 30 giây kể cả khi OUTBOX_AUTO_DELIVERY (gửi email) đang tắt.
 */
@Injectable()
class RefundOutboxSubscriber implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>; private running = false;
  constructor(private readonly outbox: OutboxDispatcher, private readonly reviews: OrderReviewService, @Inject(APP_CONFIG) private readonly config: AppConfig) {}
  onModuleInit() {
    this.outbox.register('PAYPAL_REFUND', event => this.reviews.retryRefund(Number(event.aggregateId)));
    if (!this.config.paymentReconciliation) return;
    this.timer = setInterval(() => {
      if (this.running) return; this.running = true;
      void this.outbox.runOnce(['PAYPAL_REFUND']).catch(() => { /* jobs stay durable for retry */ }).finally(() => { this.running = false; });
    }, 30_000); this.timer.unref();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }
}

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling - DI. Dùng StaffGuard (StaffModule), ProductCatalogController (CustomerModule), IPaymentCard
 * (PaymentsModule) và OutboxDispatcher (NotificationsModule) qua export của từng module.
 *
 * Cohesion - Functional (mức package). Nghiệp vụ của Product Manager: sản phẩm, tồn kho, duyệt đơn, đối soát thanh toán.
 */
@Module({
  imports: [StaffModule, CustomerModule, PaymentsModule, NotificationsModule],
  controllers: [ProductManagementApi, PendingOrderApi, ReconciliationApi],
  providers: [ProductManagementController, PendingOrderController, OrderReviewService, ReconciliationService, RefundOutboxSubscriber],
})
export class ManagerModule {}
