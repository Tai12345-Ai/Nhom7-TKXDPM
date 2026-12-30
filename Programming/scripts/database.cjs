const { Pool } = require('pg');
const { readFileSync, readdirSync } = require('node:fs');
const { resolve } = require('node:path');
const { createHash } = require('node:crypto');
require('dotenv').config({ path: resolve(__dirname, '../.env'), quiet: true });
async function migrate(pool) {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock(18887,1)');
    await client.query('CREATE TABLE IF NOT EXISTS "SchemaMigration" (name TEXT PRIMARY KEY, checksum TEXT NOT NULL, "appliedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())');
    for (const name of readdirSync(resolve(__dirname, '../database/migrations')).filter(n => n.endsWith('.sql')).sort()) {
      const text = readFileSync(resolve(__dirname, '../database/migrations', name), 'utf8').replace(/\r\n/g, '\n');
      const checksum = createHash('sha256').update(text).digest('hex');
      const existing = (await client.query('SELECT checksum FROM "SchemaMigration" WHERE name=$1', [name])).rows[0];
      if (existing) {
        // Accept only the same SQL with legacy CRLF bytes; semantic edits still fail.
        const legacyChecksum = createHash('sha256').update(text.replace(/\n/g, '\r\n')).digest('hex');
        if (existing.checksum !== checksum && existing.checksum !== legacyChecksum) throw new Error(`Applied migration changed: ${name}. Add a new migration instead.`);
        if (existing.checksum !== checksum) await client.query('UPDATE "SchemaMigration" SET checksum=$1 WHERE name=$2', [checksum, name]);
        continue;
      }
      await client.query('BEGIN');
      try {
        await client.query(text.replace(/^\s*BEGIN;\s*/i, '').replace(/COMMIT;\s*$/i, ''));
        await client.query('INSERT INTO "SchemaMigration" (name,checksum) VALUES ($1,$2)', [name, checksum]);
        await client.query('COMMIT');
      } catch (error) { await client.query('ROLLBACK'); throw error; }
      console.log('Applied', name);
    }
  } finally { await client.query('SELECT pg_advisory_unlock(18887,1)'); client.release(); }
}
const titles = ['Clean Code','The Economist','Inception','Abbey Road','Design Patterns','Planet Earth II','Atomic Habits','Science Weekly','The Pragmatic Programmer','Kind of Blue','Interstellar','Daily Science','Refactoring','Random Access Memories','The Matrix','National Geographic','Dune','Thriller','Spirited Away','World News','Patterns of Enterprise Application Architecture','Blue Train','Arrival','Technology Review'];
const categories = ['BOOK','NEWSPAPER','DVD','CD','BOOK','DVD','BOOK','NEWSPAPER','BOOK','CD','DVD','NEWSPAPER','BOOK','CD','DVD','NEWSPAPER','BOOK','CD','DVD','NEWSPAPER','BOOK','CD','DVD','NEWSPAPER'];
async function seed(pool) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (let i = 0; i < titles.length; i++) {
      const barcode = `AIMS-DEMO-${String(i + 1).padStart(3, '0')}`;
      if ((await client.query('SELECT 1 FROM "MediaProduct" WHERE barcode=$1', [barcode])).rowCount) continue;
      const category = categories[i];
      const price = i === 0 ? 120000 : i === 1 ? 85000 : 90000 + i * 5000;
      const product = await client.query('INSERT INTO "MediaProduct" (title,category,description,height,width,length,weight,barcode,"originalValue","currentPrice","stockQuantity",status) VALUES ($1,$2,$3,23,16,3,0.7,$4,$5,$6,$7,$8) RETURNING "productId"', [titles[i], category, `Khám phá ${titles[i]} trong bộ sưu tập AIMS. Dữ liệu mẫu phục vụ phát triển và kiểm thử.`, barcode, Math.round(price * 1.1), price, i === 7 ? 0 : 20, i === 7 ? 'OUT_OF_STOCK' : 'AVAILABLE']);
      const id = product.rows[0].productId;
      if (category === 'BOOK') {
        await client.query('INSERT INTO "Book" ("productId","coverType",publisher,"publicationDate","numberOfPages",language,genre) VALUES ($1,\'paperback\',\'AIMS Demo Publisher\',\'2024-01-01\',320,\'English\',\'Reference\')', [id]);
        const author = await client.query('INSERT INTO "Author" (name) VALUES ($1) RETURNING "authorId"', [i === 0 ? 'Robert C. Martin' : `Author ${i + 1}`]);
        await client.query('INSERT INTO "BookAuthor" VALUES ($1,$2)', [id, author.rows[0].authorId]);
      } else if (category === 'CD') {
        await client.query('INSERT INTO "CD" ("productId","recordLabel",genre,"releaseDate") VALUES ($1,\'AIMS Records\',\'Album\',\'2024-01-01\')', [id]);
        for (const name of [`Artist ${i + 1}`, `Guest Artist ${i + 1}`]) {
          const artist = await client.query('INSERT INTO "Artist" (name) VALUES ($1) RETURNING "artistId"', [name]);
          await client.query('INSERT INTO "CDArtist" VALUES ($1,$2)', [id, artist.rows[0].artistId]);
        }
        await client.query('INSERT INTO "Track" ("productId",title,length) VALUES ($1,\'Opening track\',240)', [id]);
      } else if (category === 'DVD') {
        await client.query('INSERT INTO "DVD" ("productId","discType",director,runtime,studio,language,subtitles,"releaseDate",genre) VALUES ($1,\'Blu-ray\',\'Demo Director\',120,\'Demo Studio\',\'English\',\'Vietnamese\',\'2024-01-01\',\'Film\')', [id]);
      } else {
        await client.query('INSERT INTO "Newspaper" ("productId","editorInChief",publisher,"publicationDate","issueNumber","publicationFrequency","ISSN",language) VALUES ($1,\'Demo Editor\',\'AIMS Press\',\'2026-11-01\',\'01\',\'Weekly\',\'1234-5678\',\'English\')', [id]);
        await client.query('INSERT INTO "NewspaperSection" ("productId",name) VALUES ($1,\'Culture\')', [id]);
      }
    }
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
module.exports = { migrate, seed };
if (require.main === module) {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  // --no-seed (npm run db:migrate): chỉ nâng cấu trúc, không thêm lại 24 sản phẩm mẫu đã bị xóa/sửa.
  const withSeed = !process.argv.includes('--no-seed');
  migrate(pool).then(() => withSeed ? seed(pool) : undefined).then(() => console.log(withSeed ? 'Database ready: 24 demo products.' : 'Database ready: migrations applied, no demo data added.')).catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => pool.end());
}
