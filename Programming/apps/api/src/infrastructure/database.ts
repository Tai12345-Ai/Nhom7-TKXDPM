import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { Pool, PoolClient, QueryResult } from 'pg';
import { loadConfig } from './config';

/** The only database capability callers need: run one parameterized statement. */
export interface Queryable { query(sql: string, params?: unknown[]): Promise<QueryResult<any>> }

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - External. Phụ thuộc Pool/PoolClient của pg, nhưng chỉ lộ ra hai thao tác query và transaction.
 *   Trước đây pool công khai nên mọi caller dùng thẳng API quản lý kết nối của pg (db.pool.query).
 * - Data. query nhận câu SQL và tham số. transaction nhận một hàm làm việc trên Queryable.
 *
 * Cohesion - Functional. Quản lý kết nối PostgreSQL và vòng đời transaction (commit, rollback, trả
 * client về pool).
 */
/**
 * Lab 12 - SOLID · PIC: cả nhóm
 * [SRP][OCP] Đạt. [ISP] Đạt: Queryable chỉ có một operation query.
 * [LSP-02] VI PHẠM. Database và client trong transaction() cùng là Queryable nhưng không cùng ngữ nghĩa:
 *   qua Database mỗi câu lệnh tự commit nên SELECT ... FOR UPDATE (requireActiveRole) nhả khóa ngay và
 *   enqueueOutboxEvent không còn nguyên tử. → Cải tiến: tách TransactionContext cho hàm cần transaction.
 * [DIP-07] VI PHẠM nhẹ. Giá trị mặc định của constructor gọi loadConfig() (đọc process.env).
 *   → Cải tiến: bỏ mặc định, chỉ nhận connectionString từ InfrastructureModule.
 */
@Injectable()
export class Database implements OnModuleDestroy, Queryable {
  private readonly pool: Pool;
  constructor(connectionString: string | undefined = loadConfig().databaseUrl) {
    this.pool = new Pool({ connectionString, max: 10 });
  }
  query(sql: string, params?: unknown[]) { return this.pool.query(sql, params); }
  async transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try { await client.query('BEGIN'); const result = await work(client); await client.query('COMMIT'); return result; }
    catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  }
  async onModuleDestroy() { await this.pool.end(); }
}
