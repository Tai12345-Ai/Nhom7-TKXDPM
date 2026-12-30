import { Body, Controller, Delete, Get, Headers, Inject, Param, ParseIntPipe, Patch, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { Request, Response } from 'express';
import { APP_CONFIG, AppConfig } from '../infrastructure/config';
import { Database } from '../infrastructure/database';
import { DELIVERY_LOCATIONS } from '../entities/delivery-locations';
import { CartController } from './cart.controller';
import { ProductCatalogController } from './product-catalog.controller';
import { PlaceOrderController } from './place-order.controller';
import { AddItem, CatalogQuery, DeliveryFeeQuery, DeliveryInput, UpdateItem } from './customer.dto';
import { CUSTOMER_SESSION_COOKIE, CustomerGuard, CustomerRequest, Sessions } from './session';

/*
 * Boundary HTTP phía server cho các màn hình khách hàng (CustomerHomePage, ProductDetailDialog,
 * CartScreen, DeliveryInfoForm, InvoiceScreen). Mỗi lớp chỉ chuyển đổi HTTP ↔ lời gọi control class.
 *
 * Lab 11 - Cohesion. PublicController cũ gộp health check, tạo phiên, danh mục và địa bàn (coincidental
 * cohesion). Nay tách thành HealthApi, SessionApi, ProductCatalogApi, DeliveryLocationApi; mỗi lớp
 * có một chức năng (functional). CartApi và CheckoutApi giữ communicational cohesion (cùng giỏ /
 * cùng hóa đơn của một phiên).
 * Lab 11 - Coupling. Data: chỉ chuyển sessionId, id, DTO. External: routing NestJS, Express.
 */
@Controller('health')
export class HealthApi {
  constructor(private readonly db: Database) {}
  @Get() async health() { await this.db.query('SELECT 1'); return { status: 'ok', database: 'connected' }; }
}

/**
 * Lab 12 - SOLID · PIC: Dương Thanh Minh
 * [ISP-06] VI PHẠM nhẹ. Nhận toàn bộ AppConfig (DB URL, khóa VietQR/PayPal/SMTP) chỉ để đọc cờ production
 *   khi đặt cookie. → Cải tiến: inject token hẹp COOKIE_POLICY {secure, maxAge} như PaymentSettings đã làm.
 * [SRP][OCP][LSP][DIP] Đạt. Boundary mỏng, phụ thuộc Sessions qua DI.
 */
@Controller('session')
export class SessionApi {
  constructor(private readonly sessions: Sessions, @Inject(APP_CONFIG) private readonly config: AppConfig) {}
  @Post() async resume(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const { newToken } = await this.sessions.resume(request.cookies?.[CUSTOMER_SESSION_COOKIE]);
    if (newToken) response.cookie(CUSTOMER_SESSION_COOKIE, newToken, { httpOnly: true, sameSite: 'lax', secure: this.config.production, maxAge: 30 * 24 * 60 * 60 * 1000, path: '/' });
    return { ready: true };
  }
}

@Controller('products')
export class ProductCatalogApi {
  constructor(private readonly catalog: ProductCatalogController) {}
  @Get() search(@Query() query: CatalogQuery) { return this.catalog.searchProducts(query); }
  @Get(':id') details(@Param('id', ParseIntPipe) id: number) { return this.catalog.getProductDetails(id); }
}

@Controller('delivery-locations')
export class DeliveryLocationApi {
  @Get() locations() { return DELIVERY_LOCATIONS; }
}

@Controller('cart')
@UseGuards(CustomerGuard)
export class CartApi {
  constructor(private readonly cart: CartController) {}
  @Get() get(@Req() request: CustomerRequest) { return this.cart.getCart(request.sessionId); }
  @Post('items') add(@Req() request: CustomerRequest, @Body() input: AddItem) { return this.cart.addItem(request.sessionId, input.productId, input.quantity); }
  @Patch('items/:id') update(@Req() request: CustomerRequest, @Param('id', ParseIntPipe) id: number, @Body() input: UpdateItem) { return this.cart.updateQuantity(request.sessionId, id, input.quantity); }
  @Delete('items/:id') remove(@Req() request: CustomerRequest, @Param('id', ParseIntPipe) id: number) { return this.cart.removeItem(request.sessionId, id); }
}

@Controller('checkout')
@UseGuards(CustomerGuard)
export class CheckoutApi {
  constructor(private readonly placeOrder: PlaceOrderController) {}
  @Post('quote') quote(@Req() request: CustomerRequest, @Body() input: DeliveryInput) { return this.placeOrder.calculateDeliveryFee(request.sessionId, input); }
  @Get('delivery-fee') fee(@Req() request: CustomerRequest, @Query() query: DeliveryFeeQuery) { return this.placeOrder.calculateFeeForProvince(request.sessionId, query.province); }
  @Post('invoices') create(@Req() request: CustomerRequest, @Body() input: DeliveryInput, @Headers('idempotency-key') key: string) { return this.placeOrder.prepareInvoice(request.sessionId, input, key); }
  @Get('invoices/:id') get(@Req() request: CustomerRequest, @Param('id', ParseIntPipe) id: number) { return this.placeOrder.getInvoice(request.sessionId, id); }
}
