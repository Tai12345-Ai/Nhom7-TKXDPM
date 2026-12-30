const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');
const { migrate, seed } = require('../../../scripts/database.cjs');
const schema = 'aims_test_' + randomUUID().replaceAll('-','');
let admin, pool, app, base, first, second, product, newspaper, invoice;
const delivery = { receiverName:'Nguyễn An', phoneNumber:'0901 234 567', province:'Hà Nội', address:'12 Nguyễn Trãi, Thanh Xuân', email:'an@example.com', shippingInstructions:'' };
async function request(path, { cookie, body, method = 'GET', key, origin } = {}) {
  const response = await fetch(base + path, { method, headers: { ...(cookie ? { Cookie:cookie } : {}), ...(body !== undefined ? { 'Content-Type':'application/json' } : {}), ...(key ? { 'Idempotency-Key':key } : {}), ...(origin ? { Origin:origin } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status:response.status, data:await response.json(), cookie:response.headers.get('set-cookie')?.split(';')[0] };
}
before(async () => {
  // Every run creates and removes only its own random schema; no existing tables are reset.
  // Fail-safe isolation even when the operator's .env enables real providers/worker.
  // Set explicitly: CI has no .env, and the origin checks below need development mode.
  Object.assign(process.env, { NODE_ENV: 'development', APP_ORIGIN: 'http://localhost:4200' });
  process.env.OUTBOX_AUTO_DELIVERY = 'false';
  process.env.PAYMENT_RECONCILIATION = 'false';
  process.env.VIETQR_TEST_CALLBACK_ENABLED = 'false';
  for (const key of ['VIETQR_USERNAME', 'VIETQR_PASSWORD', 'VIETQR_BANK_CODE', 'VIETQR_BANK_ACCOUNT', 'VIETQR_ACCOUNT_NAME', 'VIETQR_CALLBACK_USERNAME', 'VIETQR_CALLBACK_PASSWORD', 'VIETQR_CALLBACK_SIGNING_KEY', 'PAYPAL_CLIENT_ID', 'PAYPAL_CLIENT_SECRET', 'PAYPAL_MERCHANT_ID', 'PAYPAL_VND_PER_USD', 'PAYPAL_QUOTE_SOURCE', 'PAYPAL_QUOTED_AT', 'PAYPAL_QUOTE_EXPIRES_AT', 'SMTP_HOST', 'SMTP_FROM']) process.env[key] = '';
  Object.assign(process.env, { VIETQR_CALLBACK_USERNAME: 'callback-user', VIETQR_CALLBACK_PASSWORD: 'callback-password', VIETQR_CALLBACK_SIGNING_KEY: 'k'.repeat(40) });
  admin = new Pool({ connectionString:process.env.DATABASE_URL });
  await admin.query(`CREATE SCHEMA "${schema}"`);
  process.env.PGOPTIONS = `-c search_path=${schema}`;
  pool = new Pool({ connectionString:process.env.DATABASE_URL, options:process.env.PGOPTIONS });
  await migrate(pool); await seed(pool);
  const { readFileSync } = require('node:fs');
  const { resolve } = require('node:path');
  const { createHash } = require('node:crypto');
  const migrationName = '001_design_schema.sql';
  const sql = readFileSync(resolve(__dirname, '../../../database/migrations', migrationName), 'utf8').replace(/\r\n/g, '\n');
  const canonical = createHash('sha256').update(sql).digest('hex');
  const legacy = createHash('sha256').update(sql.replace(/\n/g, '\r\n')).digest('hex');
  await pool.query('UPDATE "SchemaMigration" SET checksum=$1 WHERE name=$2', [legacy,migrationName]);
  await migrate(pool);
  assert.equal((await pool.query('SELECT checksum FROM "SchemaMigration" WHERE name=$1',[migrationName])).rows[0].checksum,canonical);
  await pool.query('UPDATE "SchemaMigration" SET checksum=$1 WHERE name=$2', ['changed-sql',migrationName]);
  await assert.rejects(()=>migrate(pool),/Applied migration changed/);
  await pool.query('UPDATE "SchemaMigration" SET checksum=$1 WHERE name=$2', [canonical,migrationName]);
  await migrate(pool); await seed(pool);
  const { createApp } = require('../dist/main');
  app = await createApp(); await app.listen(0,'127.0.0.1'); base = await app.getUrl(); base += '/api';
  first = (await request('/session',{method:'POST',body:{}})).cookie;
  second = (await request('/session',{method:'POST',body:{}})).cookie;
  const products = (await request('/products?q=Clean%20Code')).data.items; product = products[0];
  newspaper = (await request('/products?q=The%20Economist')).data.items[0];
});
after(async () => {
  if (app) await app.close();
  if (pool) await pool.end();
  if (admin) { await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); await admin.end(); }
  delete process.env.PGOPTIONS;
});
test('catalog pagination, filters, sort and multi-artist details', async () => {
  const result = await request('/products?sample=test'); assert.equal(result.status,200); assert.equal(result.data.items.length,20); assert.equal(result.data.total,24);
  assert.equal((await request('/products?page=2&sample=test')).data.items.length,4);
  const filtered = (await request('/products?category=BOOK&sort=price-asc&maxPrice=200000')).data.items;
  assert.ok(filtered.length); assert.ok(filtered.every(p => p.category==='BOOK' && p.currentPrice<=200000));
  assert.deepEqual(filtered.map(p=>p.currentPrice),filtered.map(p=>p.currentPrice).sort((a,b)=>a-b));
  const cd = (await request('/products?category=CD')).data.items[0]; assert.equal((await request('/products/'+cd.productId)).data.artists.length,2);
  assert.equal((await request('/products?sort=DROP%20TABLE')).status,400);
});
test('session ownership, validation and stock limits', async () => {
  assert.equal((await request('/cart')).status,401);
  assert.equal((await request('/cart/items',{method:'POST',cookie:first,body:{productId:product.productId,quantity:21}})).status,409);
  assert.equal((await request('/cart/items',{method:'POST',cookie:first,body:{productId:product.productId,quantity:1,currentPrice:1}})).status,400);
  assert.equal((await request('/cart/items',{method:'POST',cookie:first,body:{productId:product.productId,quantity:0}})).status,400);
  for (const p of [product,newspaper]) assert.equal((await request('/cart/items',{method:'POST',cookie:first,body:{productId:p.productId,quantity:1}})).status,201);
  assert.equal((await request('/cart',{cookie:second})).data.items.length,0);
  assert.equal((await request('/checkout/quote',{method:'POST',cookie:first,body:delivery})).data.totalAmount,225500);
  assert.equal((await request('/checkout/quote',{method:'POST',cookie:first,body:{...delivery,email:''}})).status,400);
  assert.equal((await request('/checkout/quote',{method:'POST',cookie:first,body:{...delivery,phoneNumber:'0123'}})).status,400);
  assert.equal((await request('/session',{method:'POST',body:{},origin:'https://untrusted.example'})).status,403);
  // Origin regression / EP: local development aliases share the configured port;
  // another port or loopback address remains untrusted.
  for (const origin of ['http://localhost:4200','http://127.0.0.1:4200']) {
    assert.equal((await request('/session',{method:'POST',body:{},origin})).status,201,origin);
  }
  for (const origin of ['http://localhost:4201','http://127.0.0.2:4200']) {
    assert.equal((await request('/session',{method:'POST',body:{},origin})).status,403,origin);
  }
  const { allowedAppOrigins } = require('../dist/main');
  assert.deepEqual(allowedAppOrigins('http://localhost:4200','production'),['http://localhost:4200']);
  assert.deepEqual(allowedAppOrigins('https://shop.example','development'),['https://shop.example']);
});
test('concurrent retry creates exactly one invoice and checks replay body', async () => {
  const key = randomUUID();
  const results = await Promise.all([1,2,3].map(()=>request('/checkout/invoices',{method:'POST',cookie:first,body:delivery,key})));
  assert.ok(results.every(r=>r.status===201)); invoice=results[0].data;
  assert.ok(results.every(r=>r.data.invoiceId===invoice.invoiceId)); assert.equal(invoice.totals.totalAmount,225500); assert.equal(invoice.status,'PENDING');
  assert.equal(Number((await pool.query('SELECT COUNT(*) FROM "Invoice"')).rows[0].count),1);
  assert.equal((await request('/checkout/invoices/'+invoice.invoiceId,{cookie:second})).status,404);
  assert.equal((await request('/checkout/invoices',{method:'POST',cookie:first,body:{...delivery,address:'Khác'},key})).status,409);
});
test('invoice snapshots survive catalog changes; replacing cancels previous invoice', async () => {
  await pool.query('UPDATE "MediaProduct" SET title=$1,"currentPrice"=130000 WHERE "productId"=$2',['Changed product',product.productId]);
  const snapshot=(await request('/checkout/invoices/'+invoice.invoiceId,{cookie:first})).data;
  assert.equal(snapshot.items.find(i=>i.productId===product.productId).title,'Clean Code'); assert.equal(snapshot.totals.totalAmount,225500);
  const next=await request('/checkout/invoices',{method:'POST',cookie:first,body:delivery,key:randomUUID()}); assert.equal(next.status,201); assert.equal(next.data.totals.totalAmount,236500);
  assert.equal((await request('/checkout/invoices/'+invoice.invoiceId,{cookie:first})).data.status,'CANCELLED'); invoice=next.data;
});
test('uncertain payment blocks new invoice; payment gateways are explicitly unavailable', async () => {
  await pool.query(`INSERT INTO "PaymentAttempt" ("invoiceId","paymentReference",gateway,environment,"merchantAccount",state,"amountVnd","providerAmount",currency,"vndPerUnit","quoteSource","quotedAt","quoteExpiresAt","createRequestId","captureRequestId") VALUES ($1,'TESTUNKNOWN','VIETQR','SANDBOX','test','UNKNOWN',$2::bigint,$2::bigint,'VND',1,'TEST',NOW(),NOW()+INTERVAL '1 hour',$3,$4)`,[invoice.invoiceId,invoice.totals.totalAmount,randomUUID(),randomUUID()]);
  assert.equal((await request('/checkout/invoices',{method:'POST',cookie:first,body:delivery,key:randomUUID()})).status,409);
  const methods=(await request('/payments/methods')).data;
  assert.equal(methods.vietqr.enabled,false); assert.equal(methods.paypal.enabled,false);
  assert.equal(methods.sandboxTestCallback,false);
  assert.equal((await request('/payments/success',{method:'POST',cookie:first,body:{}})).status,404);
});
test('bad input is answered with 4xx and Vietnamese messages, never 500', async () => {
  for (const path of ['/products/2147483648','/products?q=%00','/products/abc','/products?minPrice=abc']) { const r=await request(path); assert.equal(r.status,400,path); assert.doesNotMatch(JSON.stringify(r.data.message),/must|failed|expected/i,path); }
  assert.equal((await request('/staff/login',{method:'POST',body:{email:'a'.repeat(200000),password:'x'}})).status,413);
  assert.deepEqual((await request('/staff/login',{method:'POST',body:{email:'x',password:''}})).data.message,['Email không đúng định dạng.','Mật khẩu không được để trống.']);
  assert.equal((await request('/nope')).data.message,'Không tìm thấy đường dẫn này.');
});
test('security headers, token status, delivery fee by province and Vietnamese category search', async () => {
  const health=await fetch(base+'/health'); assert.equal(health.headers.get('x-powered-by'),null); assert.equal(health.headers.get('x-content-type-options'),'nosniff'); assert.equal(health.headers.get('x-frame-options'),'DENY');
  const token=await fetch(base+'/token_generate',{method:'POST',headers:{Authorization:'Basic '+Buffer.from('sai:sai').toString('base64')}}); assert.equal(token.status,401);
  const fee=await request('/checkout/delivery-fee?province='+encodeURIComponent('Hà Nội'),{cookie:first}); assert.equal(fee.status,200); assert.ok(fee.data.totalAmount>0);
  assert.equal((await request('/checkout/delivery-fee?province=Atlantis',{cookie:first})).status,400);
  const books=(await request('/products?q='+encodeURIComponent('sách'))).data; assert.ok(books.total>=7); assert.ok(books.items.every(p=>p.category==='BOOK')); assert.ok('availableStockQuantity' in books.items[0]);
});
