import { Body, Controller, Delete, Get, Module, Param, ParseIntPipe, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsIn, IsInt, IsString, Length, Max, Min } from 'class-validator';
import { Catalog } from '../catalog';
import { StaffModule } from '../staff/staff.module';
import { requireRole, StaffGuard, StaffRequest } from '../staff/auth';
import { ProductInput, ProductManager } from './products';
import { OrderReview } from './order-review';
class DeleteProducts { @IsArray() @ArrayMinSize(1) @ArrayMaxSize(10) @ArrayUnique() @IsInt({ each: true }) ids!: number[]; }
class StockChange { @IsInt() @Min(-2147483647) @Max(2147483647) change!: number; @IsString() @Length(1, 255) reason!: string; }
class OrderDecision { @IsIn(['APPROVED', 'REJECTED']) decision!: 'APPROVED' | 'REJECTED'; @IsString() @Length(0, 255) reason: string = ''; }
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
@Controller('staff/orders')
@UseGuards(StaffGuard)
class OrderReviewController {
  constructor(private readonly orders: OrderReview) {}
  @Get() pending(@Req() req: StaffRequest, @Query('page') page = '1') { return this.orders.pending(req.staff, Number(page)); }
  @Get(':id') details(@Req() req: StaffRequest, @Param('id', ParseIntPipe) id: number) { return this.orders.details(req.staff, id); }
  @Post(':id/decision') decide(@Req() req: StaffRequest, @Param('id', ParseIntPipe) id: number, @Body() input: OrderDecision) { return this.orders.decide(req.staff, id, input.decision, input.reason); }
}
@Module({ imports: [StaffModule], controllers: [ProductManagerController, OrderReviewController], providers: [ProductManager, Catalog, OrderReview] })
export class ProductManagerModule {}
