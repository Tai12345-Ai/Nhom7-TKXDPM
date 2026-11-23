import { Global, Module } from '@nestjs/common';
import { Database } from './database';
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - DI / phụ thuộc kiểu. Metadata NestJS tham chiếu Database. Các lớp dùng Database qua DI.
 *
 * Cohesion - Temporal. Đăng ký và export Database cho container DI toàn cục tại thời điểm khởi tạo.
 */
@Global()
@Module({ providers: [Database], exports: [Database] })
export class DatabaseModule {}
