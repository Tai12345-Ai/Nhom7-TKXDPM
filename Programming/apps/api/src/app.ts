import { Body, Controller, Delete, Get, Headers, Module, Param, ParseIntPipe, Patch, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { Request, Response } from 'express';
import { Database } from './database';
import { Cart } from './cart';
import { Catalog } from './catalog';
import { Checkout } from './checkout';
import { AddItem, CatalogQuery, DeliveryInput, UpdateItem } from './dto';
import { CustomerGuard, CustomerRequest, Sessions } from './session';
import { DELIVERY_LOCATIONS } from './delivery-locations';
import { DatabaseModule } from './database.module';
import { PaymentsModule } from './payments/payments.module';
import { StaffModule } from './staff/staff.module';
import { ProductManagerModule } from './product-manager/product-manager.module';
import { AdminModule } from './admin/admin.module';
import { NotificationsModule } from './notifications/notifications.module';

@Controller()
class PublicController {
  constructor(private readonly db: Database, private readonly sessions: Sessions, private readonly catalog: Catalog) {}
  @Get('health') async health() { await this.db.pool.query('SELECT 1'); return { status: 'ok', database: 'connected' }; }
  @Post('session') session(@Req() request: Request, @Res({ passthrough: true }) response: Response) { return this.sessions.resume(request, response); }
  @Get('products') products(@Query() query: CatalogQuery) { return this.catalog.list(query); }
  @Get('products/:id') details(@Param('id', ParseIntPipe) id: number) { return this.catalog.details(id); }
  @Get('delivery-locations') locations() { return DELIVERY_LOCATIONS; }
}
@Controller('cart')
@UseGuards(CustomerGuard)
class CartController {
  constructor(private readonly cart: Cart) {}
  @Get() get(@Req() request: CustomerRequest) { return this.cart.get(request.sessionId); }
  @Post('items') add(@Req() request: CustomerRequest, @Body() input: AddItem) { return this.cart.set(request.sessionId, input.productId, input.quantity, true); }
  @Patch('items/:id') update(@Req() request: CustomerRequest, @Param('id', ParseIntPipe) id: number, @Body() input: UpdateItem) { return this.cart.set(request.sessionId, id, input.quantity, false); }
  @Delete('items/:id') remove(@Req() request: CustomerRequest, @Param('id', ParseIntPipe) id: number) { return this.cart.remove(request.sessionId, id); }
}
@Controller('checkout')
@UseGuards(CustomerGuard)
class CheckoutController {
  constructor(private readonly checkout: Checkout) {}
  @Post('quote') quote(@Req() request: CustomerRequest, @Body() input: DeliveryInput) { return this.checkout.quote(request.sessionId, input); }
  @Post('invoices') create(@Req() request: CustomerRequest, @Body() input: DeliveryInput, @Headers('idempotency-key') key: string) { return this.checkout.create(request.sessionId, input, key); }
  @Get('invoices/:id') get(@Req() request: CustomerRequest, @Param('id', ParseIntPipe) id: number) { return this.checkout.get(request.sessionId, id); }
}
@Module({ imports: [DatabaseModule, PaymentsModule, StaffModule, ProductManagerModule, AdminModule, NotificationsModule], controllers: [PublicController, CartController, CheckoutController], providers: [Sessions, CustomerGuard, Catalog, Cart, Checkout] })
export class AppModule {}
