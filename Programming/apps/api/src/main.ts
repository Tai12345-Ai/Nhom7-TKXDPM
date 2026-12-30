import 'reflect-metadata';
import { config } from 'dotenv';
import { resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { RequestMethod, ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { Request, Response, NextFunction } from 'express';
import { AppModule } from './app.module';
import { ApplicationErrorFilter } from './exceptions/application-error.filter';
import { loadConfig } from './infrastructure/config';
import { validationException } from './infrastructure/validation-messages';
config({ path: resolve(__dirname, '../../../.env'), quiet: true });
export function allowedAppOrigins(origin: string, environment: string | undefined): string[] {
  const origins = new Set([origin]);
  const configured = new URL(origin);
  if (environment === 'development' && ['localhost', '127.0.0.1'].includes(configured.hostname)) {
    for (const host of ['localhost', '127.0.0.1']) {
      const alias = new URL(configured.origin); alias.hostname = host;
      origins.add(alias.origin);
    }
  }
  return [...origins];
}
export async function createApp() {
  const settings = loadConfig();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ['error', 'warn', 'log'] });
  app.setGlobalPrefix('api', { exclude: [{ path: 'bank/api/transaction-sync', method: RequestMethod.POST }] });
  app.disable('x-powered-by');
  if (settings.trustedProxies) app.set('trust proxy', settings.trustedProxies);
  // API chỉ trả JSON: không cho nhúng, không đoán kiểu nội dung, không lưu bản sao dữ liệu riêng tư.
  app.use((_request: Request, response: Response, next: NextFunction) => {
    response.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'", 'Cache-Control': 'no-store' });
    if (settings.production) response.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    next();
  });
  app.use(cookieParser());
  const origin = settings.appOrigin;
  const allowedOrigins = allowedAppOrigins(origin, process.env.NODE_ENV);
  app.enableCors({ origin: allowedOrigins, credentials: true });
  app.use((request: Request, response: Response, next: NextFunction) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && request.headers.origin && !allowedOrigins.includes(request.headers.origin)) return response.status(403).json({ message: 'Origin không được phép.' });
    next();
  });
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true, exceptionFactory: validationException }));
  app.useGlobalFilters(new ApplicationErrorFilter());
  app.enableShutdownHooks();
  return app;
}
if (require.main === module) void createApp().then(app => app.listen(Number(process.env.PORT ?? 3000), loadConfig().host));
