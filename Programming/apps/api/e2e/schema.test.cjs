// INTEGRATION tests: real PostgreSQL, isolated random schema. Never counted as unit results.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');
const { migrate } = require('../../../scripts/database.cjs');
const schema = 'aims_schema_' + randomUUID().replaceAll('-', '');
let admin, pool, db;
before(async () => {
  admin = new Pool({ connectionString: process.env.DATABASE_URL });
  await admin.query(`CREATE SCHEMA "${schema}"`);
  pool = new Pool({ connectionString: process.env.DATABASE_URL, options: '-c search_path=' + schema });
  await migrate(pool);
  db = { query: (sql, params) => pool.query(sql, params), transaction: async work => { const c = await pool.connect(); try { await c.query('BEGIN'); const value = await work(c); await c.query('COMMIT'); return value; } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); } } };
});
after(async () => { if (pool) await pool.end(); if (admin) { assert.match(schema, /^aims_schema_[a-f0-9]{32}$/); await admin.query(`DROP SCHEMA "${schema}" CASCADE`); await admin.end(); } });
async function actor() {
  const role = (await pool.query('INSERT INTO "Role" ("roleName") VALUES (\'PRODUCT_MANAGER\') ON CONFLICT ("roleName") DO UPDATE SET "roleName"=EXCLUDED."roleName" RETURNING "roleId"')).rows[0];
  return (await pool.query('INSERT INTO "UserAccount" ("roleId","email","passwordHash") VALUES ($1,$2,\'test-only-not-a-login-hash\') RETURNING "userId"', [role.roleId, randomUUID() + '@example.com'])).rows[0].userId;
}
function book() { return { title: 'Book', category: 'BOOK', description: 'Description', height: 20, width: 10, length: 2, weight: 1, barcode: randomUUID(), originalValue: 100000, currentPrice: 100000, stockQuantity: 0, details: { coverType: 'paperback', publisher: 'P', publicationDate: '2026-01-01' }, authors: ['A', 'B'] }; }
test('DB-01 minimal Book permits optional fields to remain NULL', async () => {
  const { ProductManagementController } = require('../dist/manager/product-management.controller');
  const { productId } = await new ProductManagementController(db).addProduct(await actor(), book());
  const row = (await pool.query('SELECT * FROM "Book" WHERE "productId"=$1', [productId])).rows[0];
  assert.equal(row.numberOfPages, null); assert.equal(row.language, null); assert.equal(row.genre, null);
  assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM "BookAuthor" WHERE "productId"=$1', [productId])).rows[0].n, 2);
});
test('DB-02 physical zero-stock deletion retains product history and stock-adjustment snapshots', async () => {
  const { ProductManagementController } = require('../dist/manager/product-management.controller'); const sut = new ProductManagementController(db);
  const user = await actor(), { productId } = await sut.addProduct(user, book());
  await sut.adjustStock(user, productId, 1, 'Received'); await sut.adjustStock(user, productId, -1, 'Damaged');
  await sut.removeProducts(user, [productId]);
  assert.equal((await pool.query('SELECT 1 FROM "MediaProduct" WHERE "productId"=$1', [productId])).rowCount, 0);
  const rows = await pool.query('SELECT * FROM "ProductHistory" WHERE "productIdSnapshot"=$1', [productId]);
  assert.equal(rows.rowCount, 2); assert.ok(rows.rows.every(r => r.productId === null));
  assert.equal((await pool.query('SELECT 1 FROM "StockAdjustment" WHERE "productIdSnapshot"=$1', [productId])).rowCount, 2);
});
test('DB-03 invalid product price is rejected by PostgreSQL independent of service validation', async () => {
  await assert.rejects(() => pool.query('INSERT INTO "MediaProduct" (title,category,"originalValue","currentPrice") VALUES (\'Bad\',\'BOOK\',100000,59999)'), e => e.code === '23514');
});
test('DB-04 concurrent delete quota never exceeds twenty for the same manager', async () => {
  const { ProductManagementController } = require('../dist/manager/product-management.controller'); const sut = new ProductManagementController(db); const user = await actor();
  const ids = []; for (let i = 0; i < 21; i++) ids.push((await sut.addProduct(user, book())).productId);
  await sut.removeProducts(user, ids.slice(0, 10));
  const results = await Promise.allSettled([sut.removeProducts(user, ids.slice(10, 20)), sut.removeProducts(user, [ids[20]])]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  const count = (await pool.query('SELECT "deletedCount" FROM "ProductDeletionQuota" WHERE "userId"=$1', [user])).rows[0].deletedCount;
  assert.ok(count <= 20);
});
test('DB-05 migrations can be reapplied without changing existing data', async () => {
  const before = (await pool.query('SELECT COUNT(*)::int AS n FROM "ProductHistory"')).rows[0].n;
  await migrate(pool);
  assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM "ProductHistory"')).rows[0].n, before);
});
test('DB-06 live product reference cannot disagree with its historical identity snapshot', async () => {
  const { ProductManagementController } = require('../dist/manager/product-management.controller'); const user = await actor();
  const { productId } = await new ProductManagementController(db).addProduct(user, book());
  await assert.rejects(() => pool.query('INSERT INTO "ProductHistory" ("productId","productIdSnapshot","userId","operationType") VALUES ($1,$2,$3,\'EDIT\')', [productId, productId + 1, user]), e => e.code === '23514');
});
