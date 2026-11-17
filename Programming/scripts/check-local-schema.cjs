// Read-only diagnosis; never prints credentials or changes the database.
const { Pool } = require('pg');
require('./database.cjs');
(async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const migrations = (await pool.query('SELECT name FROM "SchemaMigration" ORDER BY name')).rows;
    const reservation = (await pool.query("SELECT to_regclass('public.\"StockReservation\"') AS name")).rows[0].name;
    const columns = (await pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='CheckoutSession' ORDER BY ordinal_position")).rows.map(r => r.column_name);
    console.log(JSON.stringify({ migrations: migrations.map(r => r.name), stockReservationExists: Boolean(reservation), checkoutSessionColumns: columns }, null, 2));
  } finally { await pool.end(); }
})().catch(e => { console.error(e.code ?? 'DATABASE_ERROR', e.message); process.exitCode = 1; });
