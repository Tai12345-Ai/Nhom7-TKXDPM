const assert = require('node:assert/strict');
const { randomUUID, createHash } = require('node:crypto');
const { mkdirSync, writeFileSync, readFileSync, readdirSync } = require('node:fs');
const { resolve } = require('node:path');
const { Pool } = require('pg');
const { migrate, seed } = require('./database.cjs');
const schema = 'aims_documentation_' + randomUUID().replaceAll('-', '');
const output = resolve(__dirname, '../database/schema');
async function main() {
  let admin, pool;
  try {
    admin = new Pool({ connectionString: process.env.DATABASE_URL }); await admin.query(`CREATE SCHEMA "${schema}"`);
    pool = new Pool({ connectionString: process.env.DATABASE_URL, options: '-c search_path=' + schema }); await migrate(pool); await seed(pool); await migrate(pool);
    const version = (await pool.query('SELECT current_setting(\'server_version\') AS version,current_setting(\'TimeZone\') AS timezone')).rows[0];
    const columns = (await pool.query('SELECT table_name,column_name,ordinal_position,data_type,udt_name,is_nullable,column_default,character_maximum_length,numeric_precision,numeric_scale FROM information_schema.columns WHERE table_schema=$1 ORDER BY table_name,ordinal_position', [schema])).rows;
    const constraints = (await pool.query('SELECT c.conname AS name,c.contype AS type,t.relname AS table,c.convalidated AS validated,pg_get_constraintdef(c.oid) AS definition FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname=$1 ORDER BY t.relname,c.conname', [schema])).rows;
    const indexes = (await pool.query('SELECT tablename,indexname,indexdef FROM pg_indexes WHERE schemaname=$1 ORDER BY tablename,indexname', [schema])).rows;
    const files = readdirSync(resolve(__dirname, '../database/migrations')).filter(n => n.endsWith('.sql')).sort();
    const source = files.map(name => { const sql = readFileSync(resolve(__dirname, '../database/migrations', name), 'utf8').replaceAll('\r\n', '\n'); return { name, checksum: createHash('sha256').update(sql).digest('hex'), sql }; });
    const normalize = value => JSON.parse(JSON.stringify(value).replaceAll(schema + '.', ''));
    const record = { generatedAt: new Date().toISOString(), validation: 'All migrations applied twice and seed applied in a new disposable PostgreSQL schema; no development rows changed.', schemaQualification: 'Transient schema qualifiers removed for portable documentation.', postgres: version, sourceMigrations: source.map(({ name, checksum }) => ({ name, checksum })), columns: normalize(columns), constraints: normalize(constraints), indexes: normalize(indexes) };
    // Read-only quality audit of the existing public schema. No corrective facts are invented for legacy products.
    const exists = (await admin.query("SELECT to_regclass('public.\"MediaProduct\"') AS name")).rows[0].name;
    if (exists) {
      record.existingDataQuality = (await admin.query(`SELECT
        (SELECT COUNT(*)::int FROM public."MediaProduct") AS "productCount",
        (SELECT COUNT(*)::int FROM public."MediaProduct" WHERE "description" IS NULL OR BTRIM("description")='' OR "barcode" IS NULL OR "height" IS NULL OR "width" IS NULL OR "length" IS NULL OR "weight" IS NULL OR "height"<=0 OR "width"<=0 OR "length"<=0 OR "weight"<=0) AS "missingRequiredFields",
        (SELECT COUNT(*)::int FROM (SELECT barcode FROM public."MediaProduct" WHERE barcode IS NOT NULL GROUP BY barcode HAVING COUNT(*)>1) d) AS "duplicateBarcodes",
        (SELECT COUNT(*)::int FROM public."DVD" WHERE "discType" NOT IN ('Blu-ray','HD-DVD')) AS "legacyDiscFormatsNeedingReview"`)).rows[0];
    }
    mkdirSync(output, { recursive: true }); writeFileSync(resolve(output, 'schema.json'), JSON.stringify(record, null, 2) + '\n');
    writeFileSync(resolve(output, 'schema.sql'), '-- GENERATED FRESH-SCHEMA REFERENCE. Existing databases must use the checksummed migration runner.\n-- Derived verbatim from Programming/database/migrations; do not apply over existing tables.\nBEGIN;\n' + source.map(({ name, sql }) => '\n-- ' + name + '\n' + sql.replace(/^\s*BEGIN;\s*/i, '').replace(/COMMIT;\s*$/i, '')).join('\n') + '\nCOMMIT;\n');
    console.log(JSON.stringify({ columns: columns.length, tables: new Set(columns.map(c => c.table_name)).size, constraints: constraints.length, migrations: files.length, existingDataQuality: record.existingDataQuality }));
  } finally { if (pool) await pool.end(); if (admin) { assert.match(schema, /^aims_documentation_[a-f0-9]{32}$/); await admin.query(`DROP SCHEMA "${schema}" CASCADE`); await admin.end(); } }
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });
