import { Body, Controller, Delete, Get, Module, Param, ParseIntPipe, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsIn, IsInt, IsString, Length, Max, Min } from 'class-validator';
import { Catalog } from '../catalog';
import { StaffModule } from '../staff/staff.module';
import { requireRole, StaffGuard, StaffRequest } from '../staff/auth';
import { ProductInput, ProductManager } from './products';
import { OrderReview } from './order-review';
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. ProductManagerController chuyển ids cho ProductManager.deleteMany.
 * - External. Các ràng buộc mảng dựa vào class-validator.
 *
 * Cohesion - Functional. Ràng buộc danh sách ID duy nhất và giới hạn một lần xóa.
 */
class DeleteProducts { @IsArray() @ArrayMinSize(1) @ArrayMaxSize(10) @ArrayUnique() @IsInt({ each: true }) ids!: number[]; }
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. ProductManagerController dùng cả change và reason để gọi adjustStock.
 * - External. Các decorator class-validator xác thực số nguyên và độ dài.
 *
 * Cohesion - Functional. Ràng buộc mức điều chỉnh tồn kho và lý do.
 */
class StockChange { @IsInt() @Min(-2147483647) @Max(2147483647) change!: number; @IsString() @Length(1, 255) reason!: string; }
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Control. decision là dữ liệu nghiệp vụ được dùng để chọn xử lý duyệt/từ chối trong OrderReview.
 * - Data. OrderReviewController chuyển decision, reason và orderId.
 * - External. IsIn, IsString và Length do class-validator cung cấp.
 *
 * Cohesion - Functional. Ràng buộc quyết định và chuỗi lý do gửi từ giao diện duyệt đơn.
 */
class OrderDecision { @IsIn(['APPROVED', 'REJECTED']) decision!: 'APPROVED' | 'REJECTED'; @IsString() @Length(0, 255) reason: string = ''; }
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Control. Gọi Catalog.details(id, true) để bao gồm hàng ngừng bán. ProductInput.category chọn
 *   nhánh dữ liệu loại sản phẩm.
 * - Stamp. StaffRequest do StaffGuard gắn StaffUser. requireRole chỉ đọc roleName. Controller còn
 *   dùng userId.
 * - Data. ProductManager nhận userId, productId, ProductInput hoặc các giá trị từ DeleteProducts và
 *   StockChange theo từng thao tác.
 * - External. Ràng buộc route, parsing và guard được khai báo qua NestJS.
 *
 * Cohesion - Communicational. Các endpoint thao tác trên danh mục sản phẩm của nhân viên, gồm kiểm
 * tra quyền, sửa, xóa và xem tồn/lịch sử.
 */
@Controller('staff/products')
@UseGuards(StaffGuard)
class ProductManagerController {
  constructor(private readonly products: ProductManager, private readonly catalog: Catalog) {}
  @Get() list(@Req() req: StaffRequest, @Query('page') page = '1') { return this.products.list(req.staff.userId, Number(page)); }
  @Get(':id') details(@Req() req: StaffRequest, @Param('id', ParseIntPipe) id: number) { requireRole(req.staff, 'PRODUCT_MANAGER'); return this.catalog.details(id, true); }
  @Post() create(@Req() req: StaffRequest, @Body() input: ProductInput) { requireRole(req.staff, 'PRODUCT_MANAGER'); return this.products.create(req.staff.userId, input); }
  @Put(':id') edit(@Req() req: StaffRequest, @Param('id', ParseIntPipe) id: number, @Body() input: ProductInput) { requireRole(req.staff, 'PRODUCT_MANAGER'); return this.products.edit(req.staff.userId, id, input); }
  @Delete() remove(@Req() req: StaffRequest, @Body() input: DeleteProducts) { requireRole(req.staff, 'PRODUCT_MANAGER'); return this.products.deleteMany(req.staff.userId, input.ids); }
  @Patch(':id/stock') stock(@Req() req: StaffRequest, @Param('id', ParseIntPipe) id: number, @Body() input: StockChange) { requireRole(req.staff, 'PRODUCT_MANAGER'); return this.products.adjustStock(req.staff.userId, id, input.change, input.reason); }
  @Get(':id/history') history(@Req() req: StaffRequest, @Param('id', ParseIntPipe) id: number) { requireRole(req.staff, 'PRODUCT_MANAGER'); return this.products.historyOf(req.staff.userId, id); }
}
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Control. OrderDecision.decision đổi quy trình duyệt hoặc từ chối trong OrderReview.decide.
 * - Stamp. Đọc StaffUser từ StaffRequest của StaffGuard. OrderReview chỉ cần quyền và định danh phù
 *   hợp thao tác.
 * - Data. Truyền page, orderId, decision và reason qua các endpoint tương ứng.
 * - External. Phụ thuộc routing và DTO binding của NestJS.
 *
 * Cohesion - Communicational. Danh sách, chi tiết và quyết định đều thao tác trên dữ liệu đơn hàng
 * của nhân viên.
 */
@Controller('staff/orders')
@UseGuards(StaffGuard)
class OrderReviewController {
  constructor(private readonly orders: OrderReview) {}
  @Get() pending(@Req() req: StaffRequest, @Query('page') page = '1') { return this.orders.pending(req.staff, Number(page)); }
  @Get(':id') details(@Req() req: StaffRequest, @Param('id', ParseIntPipe) id: number) { return this.orders.details(req.staff, id); }
  @Post(':id/decision') decide(@Req() req: StaffRequest, @Param('id', ParseIntPipe) id: number, @Body() input: OrderDecision) { return this.orders.decide(req.staff, id, input.decision, input.reason); }
}
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - DI / phụ thuộc kiểu. Import StaffModule. Đăng ký ProductManagerController,
 *   OrderReviewController, ProductManager, OrderReview và Catalog.
 *
 * Cohesion - Temporal. Nạp controllers và providers liên quan sản phẩm/duyệt đơn trong cùng thời
 * điểm đăng ký NestJS.
 */
@Module({ imports: [StaffModule], controllers: [ProductManagerController, OrderReviewController], providers: [ProductManager, Catalog, OrderReview] })
export class ProductManagerModule {}
