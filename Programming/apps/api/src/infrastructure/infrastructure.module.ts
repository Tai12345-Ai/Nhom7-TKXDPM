import { Global, Module } from '@nestjs/common';
import { APP_CONFIG, AppConfig, loadConfig } from './config';
import { DataRetentionJob } from './data-retention.job';
import { Database } from './database';
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling - DI / phụ thuộc kiểu. Đăng ký Database và AppConfig cho container DI toàn cục.
 *
 * Cohesion - Temporal. Khởi tạo các dịch vụ hạ tầng dùng chung khi ứng dụng khởi động.
 */
@Global()
@Module({
  providers: [
    { provide: APP_CONFIG, useFactory: loadConfig },
    { provide: Database, inject: [APP_CONFIG], useFactory: (config: AppConfig) => new Database(config.databaseUrl) },
    DataRetentionJob,
  ],
  exports: [APP_CONFIG, Database],
})
export class InfrastructureModule {}
