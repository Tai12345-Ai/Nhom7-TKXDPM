import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Request, Response } from 'express';
import { createHash, randomBytes } from 'node:crypto';
import { Database } from './database';
export type CustomerRequest = Request & { sessionId: string };
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Common. Ghi CheckoutSession để Cart, Checkout, AIMSPaymentService và OrderFinalizer dùng cùng
 *   phiên. Đọc NODE_ENV để cấu hình cookie.
 * - Stamp. find nhận Express Request nhưng đọc aims_session. resume dùng response.cookie để gửi
 *   token.
 * - External. Database.pool dùng bảng CheckoutSession. API cookie phụ thuộc Express và digest/token
 *   dùng node:crypto.
 *
 * Cohesion - Functional. Tìm hoặc tạo phiên khách theo cookie, token hash và hạn phiên.
 */
@Injectable()
export class Sessions {
  constructor(private readonly db: Database) {}
  async find(request: Request): Promise<string | null> {
    const token = request.cookies?.aims_session;
    if (typeof token !== 'string' || token.length !== 64) return null;
    const result = await this.db.pool.query('SELECT "sessionId" FROM "CheckoutSession" WHERE "tokenHash"=$1 AND "expiresAt">NOW()', [digest(token)]);
    return result.rows[0]?.sessionId ?? null;
  }
  async resume(request: Request, response: Response) {
    if (await this.find(request)) return { ready: true };
    const token = randomBytes(32).toString('hex');
    await this.db.pool.query('INSERT INTO "CheckoutSession" ("tokenHash") VALUES ($1)', [digest(token)]);
    response.cookie('aims_session', token, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 30 * 24 * 60 * 60 * 1000, path: '/' });
    return { ready: true };
  }
}
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Stamp. Chuyển CustomerRequest cho Sessions.find dù hàm chỉ cần cookie.
 * - Data. Dùng sessionId từ Sessions và truyền qua hợp đồng CustomerRequest cho CartController,
 *   CheckoutController và PaymentController.
 * - External. Đọc request và chấp nhận/từ chối qua ExecutionContext của NestJS.
 *
 * Cohesion - Functional. Chặn yêu cầu thiếu phiên khách hợp lệ và gắn sessionId cho các controller
 * tiếp theo.
 */
@Injectable()
export class CustomerGuard implements CanActivate {
  constructor(private readonly sessions: Sessions) {}
  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<CustomerRequest>();
    const session = await this.sessions.find(request);
    if (!session) throw new UnauthorizedException('Phiên mua hàng đã hết hạn. Vui lòng tải lại trang.');
    request.sessionId = session; return true;
  }
}
