import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Common. Lấy DATABASE_URL từ process.env khi tạo pool.
 * - External. Dùng Pool và PoolClient của pg. pool công khai cho các caller query nên bề mặt phụ
 *   thuộc bao gồm cả API quản lý kết nối.
 *
 * Cohesion - Functional. Quản lý kết nối PostgreSQL và vòng đời transaction, bao gồm commit,
 * rollback và trả client về pool.
 */
@Injectable()
export class Database implements OnModuleDestroy {
  readonly pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 10 });
  async transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try { await client.query('BEGIN'); const result = await work(client); await client.query('COMMIT'); return result; }
    catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  }
  async onModuleDestroy() { await this.pool.end(); }
}
