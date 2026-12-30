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
const detailsReader = () => new (require('../dist/products/product-details.reader').ProductDetailsReader)(db, require('../dist/products/media-details.loader').defaultMediaDetailsLoaders());
test('DB-01 minimal Book permits optional fields to remain NULL', async () => {
  const { ProductManagementController } = require('../dist/manager/product-management.controller');
  const { productId } = await new ProductManagementController(db, detailsReader()).addProduct(await actor(), book());
  const row = (await pool.query('SELECT * FROM "Book" WHERE "productId"=$1', [productId])).rows[0];
  assert.equal(row.numberOfPages, null); assert.equal(row.language, null); assert.equal(row.genre, null);
  assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM "BookAuthor" WHERE "productId"=$1', [productId])).rows[0].n, 2);
});
test('DB-02 physical zero-stock deletion retains product history and stock-adjustment snapshots', async () => {
  const { ProductManagementController } = require('../dist/manager/product-management.controller'); const sut = new ProductManagementController(db, detailsReader());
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
  const { ProductManagementController } = require('../dist/manager/product-management.controller'); const sut = new ProductManagementController(db, detailsReader()); const user = await actor();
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
  const { productId } = await new ProductManagementController(db, detailsReader()).addProduct(user, book());
  await assert.rejects(() => pool.query('INSERT INTO "ProductHistory" ("productId","productIdSnapshot","userId","operationType") VALUES ($1,$2,$3,\'EDIT\')', [productId, productId + 1, user]), e => e.code === '23514');
});
test('DB-07 editing reuses authors, records old details, detects a second editor and can be sold again', async () => {
  const { ProductManagementController } = require('../dist/manager/product-management.controller'); const sut = new ProductManagementController(db, detailsReader()), user = await actor();
  const input = { ...book(), authors: ['Nguyễn Nhật Ánh DB-07'], stockQuantity: 5 }, { productId } = await sut.addProduct(user, input);
  const authors = async () => (await pool.query('SELECT 1 FROM "Author" WHERE "name"=\'Nguyễn Nhật Ánh DB-07\'')).rowCount;
  await pool.query('UPDATE "MediaProduct" SET "stockQuantity"=4 WHERE "productId"=$1', [productId]); // Khách vừa mua một cuốn trong lúc biểu mẫu đang mở.
  await sut.updateProduct(user, productId, { ...input, version: 1, details: { ...input.details, publisher: 'NXB Trẻ' } });
  assert.equal(await authors(), 1);
  const row = (await pool.query('SELECT "version","stockQuantity" FROM "MediaProduct" WHERE "productId"=$1', [productId])).rows[0]; assert.deepEqual(row, { version: 2, stockQuantity: 4 });
  await assert.rejects(() => sut.updateProduct(user, productId, { ...input, version: 1 }), /người khác sửa/);
  const edit = JSON.parse((await sut.getProductHistory(user, productId))[0].changeDetails);
  assert.equal(edit.before.details.publisher, 'P'); assert.deepEqual(edit.before.authors, ['Nguyễn Nhật Ánh DB-07']); assert.equal(edit.after.details.publisher, 'NXB Trẻ');
  await sut.adjustStock(user, productId, 3, 'Nhập thêm'); const [adjustment] = await sut.getStockAdjustments(user, productId);
  assert.equal(adjustment.quantityChange, 3); assert.equal(adjustment.reason, 'Nhập thêm'); assert.match(adjustment.changedBy, /@example.com$/);
  await sut.removeProducts(user, [productId]); assert.deepEqual(await sut.reactivateProduct(user, productId), { productId, status: 'AVAILABLE' });
  await assert.rejects(() => sut.reactivateProduct(user, productId), /đang được bán/);
  const found = await sut.listProducts(user, 1, input.barcode); assert.equal(found.total, 1); assert.equal(found.items[0].productId, productId);
});
test('DB-08 business timestamps keep the instant regardless of the server time zone', async () => {
  const columns = (await pool.query(`SELECT table_name||'.'||column_name AS c,data_type FROM information_schema.columns WHERE table_schema=$1 AND column_name IN ('createdAt','reviewedAt','changedAt','adjustedAt')`, [schema])).rows;
  assert.ok(columns.length >= 5); assert.deepEqual(columns.filter(c => c.data_type !== 'timestamp with time zone'), []);
});
test('DB-09 expired sessions are removed while sessions with an invoice are kept', async () => {
  const { DataRetentionJob } = require('../dist/infrastructure/data-retention.job');
  const session = async () => (await pool.query('INSERT INTO "CheckoutSession" ("tokenHash","createdAt") VALUES ($1,NOW()-INTERVAL \'8 days\') RETURNING "sessionId"', [randomUUID()])).rows[0].sessionId;
  const empty = await session(), bought = await session();
  const info = (await pool.query('INSERT INTO "DeliveryInfo" ("receiverName","phoneNumber","province","address","email") VALUES (\'A\',\'0901234567\',\'Hà Nội\',\'x\',\'a@example.com\') RETURNING "deliveryInfoId"')).rows[0].deliveryInfoId;
  const invoiceId = (await pool.query('INSERT INTO "Invoice" ("deliveryInfoId","subtotalExVAT","vatAmount","subtotalIncVAT","deliveryFee","totalAmount") VALUES ($1,100,10,110,0,110) RETURNING "invoiceId"', [info])).rows[0].invoiceId;
  await pool.query('INSERT INTO "InvoiceAccess" ("invoiceId","sessionId","requestKey","bodyHash","calculation","cartVersion") VALUES ($1,$2,$3,\'x\',\'{}\',0)', [invoiceId, bought, randomUUID()]);
  await new DataRetentionJob(db, {}).runOnce();
  assert.deepEqual((await pool.query('SELECT "sessionId" FROM "CheckoutSession" WHERE "sessionId"=ANY($1::uuid[])', [[empty, bought]])).rows.map(r => r.sessionId), [bought]);
});
