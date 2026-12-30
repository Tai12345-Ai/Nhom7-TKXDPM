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
    // Kết nối rảnh bị PostgreSQL ngắt phát sự kiện 'error'; không lắng nghe thì cả tiến trình API sẽ thoát.
    this.pool.on('error', error => console.error('[AIMS DB] Mất một kết nối rảnh, pool sẽ tự kết nối lại:', error.message));
  }
  query(sql: string, params?: unknown[]) { return this.pool.query(sql, params); }
  async transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    let broken: Error | undefined;
    const onError = (error: Error) => { broken = error; };
    client.on('error', onError);
    try { await client.query('BEGIN'); const result = await work(client); await client.query('COMMIT'); return result; }
    catch (error) {
      // Lỗi khi ROLLBACK (thường do mất kết nối) không được che lỗi gốc; kết nối hỏng thì bỏ khỏi pool.
      await client.query('ROLLBACK').catch((rollbackError: Error) => { broken ??= rollbackError; });
      throw error;
    } finally { client.off('error', onError); client.release(broken); }
  }
  async onModuleDestroy() { await this.pool.end(); }
}
