import 'reflect-metadata';
import { config } from 'dotenv';
import { resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { Request, Response, NextFunction } from 'express';
import { AppModule } from './app';
config({ path: resolve(__dirname, '../../../.env'), quiet: true });
export async function createApp() {
  const app = await NestFactory.create(AppModule, { logger: ['error', 'warn', 'log'] });
  app.setGlobalPrefix('api');
  app.use(cookieParser());
  const origin = process.env.APP_ORIGIN ?? 'http://localhost:4200';
  app.enableCors({ origin, credentials: true });
  app.use((request: Request, response: Response, next: NextFunction) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && request.headers.origin && request.headers.origin !== origin) return response.status(403).json({ message: 'Origin không được phép.' });
    next();
  });
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
  app.enableShutdownHooks();
  return app;
}
if (require.main === module) void createApp().then(app => app.listen(Number(process.env.PORT ?? 3000), '127.0.0.1'));
