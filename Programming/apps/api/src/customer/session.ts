import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Request } from 'express';
import { createHash, randomBytes } from 'node:crypto';
import { Database } from '../infrastructure/database';
import { AuthenticationException } from '../exceptions/aims.exceptions';
export type CustomerRequest = Request & { sessionId: string };
export const CUSTOMER_SESSION_COOKIE = 'aims_session';
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. find nhận đúng token cookie; resume nhận token hiện có và trả token mới (nếu cần tạo).
 *   Trước đây find/resume nhận nguyên Express Request/Response (stamp coupling) và tự đặt cookie.
 * - External. Bảng CheckoutSession qua Database.query; digest/token dùng node:crypto.
 *
 * Cohesion - Functional. Tìm hoặc tạo phiên khách theo token hash và hạn phiên.
 */
@Injectable()
export class Sessions {
  constructor(private readonly db: Database) {}
  async find(token: unknown): Promise<string | null> {
    if (typeof token !== 'string' || token.length !== 64) return null;
    const result = await this.db.query('SELECT "sessionId" FROM "CheckoutSession" WHERE "tokenHash"=$1 AND "expiresAt">NOW()', [digest(token)]);
    return result.rows[0]?.sessionId ?? null;
  }
  /** Returns a new token only when the presented one is missing or expired. */
  async resume(token: unknown): Promise<{ newToken?: string }> {
    if (await this.find(token)) return {};
    const newToken = randomBytes(32).toString('hex');
    await this.db.query('INSERT INTO "CheckoutSession" ("tokenHash") VALUES ($1)', [digest(newToken)]);
    return { newToken };
  }
}
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. Chỉ chuyển cookie aims_session cho Sessions.find và gắn sessionId vào CustomerRequest.
 * - External. ExecutionContext của NestJS.
 *
 * Cohesion - Functional. Chặn yêu cầu thiếu phiên khách hợp lệ.
 */
@Injectable()
export class CustomerGuard implements CanActivate {
  constructor(private readonly sessions: Sessions) {}
  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<CustomerRequest>();
    const session = await this.sessions.find(request.cookies?.[CUSTOMER_SESSION_COOKIE]);
    if (!session) throw new AuthenticationException('Phiên mua hàng đã hết hạn. Vui lòng tải lại trang.');
    request.sessionId = session; return true;
  }
}
