import 'reflect-metadata';
import { config } from 'dotenv';
import { resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { RequestMethod, ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { Request, Response, NextFunction } from 'express';
import { AppModule } from './app.module';
import { ApplicationErrorFilter } from './exceptions/application-error.filter';
import { loadConfig } from './infrastructure/config';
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
  const app = await NestFactory.create(AppModule, { logger: ['error', 'warn', 'log'] });
  app.setGlobalPrefix('api', { exclude: [{ path: 'bank/api/transaction-sync', method: RequestMethod.POST }] });
  app.use(cookieParser());
  const origin = loadConfig().appOrigin;
  const allowedOrigins = allowedAppOrigins(origin, process.env.NODE_ENV);
  app.enableCors({ origin: allowedOrigins, credentials: true });
  app.use((request: Request, response: Response, next: NextFunction) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && request.headers.origin && !allowedOrigins.includes(request.headers.origin)) return response.status(403).json({ message: 'Origin không được phép.' });
    next();
  });
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
  app.useGlobalFilters(new ApplicationErrorFilter());
  app.enableShutdownHooks();
  return app;
}
if (require.main === module) void createApp().then(app => app.listen(Number(process.env.PORT ?? 3000), '127.0.0.1'));
