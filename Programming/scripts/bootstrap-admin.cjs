// Explicit operator command; never creates a default/passwordless administrator on application startup.
const { isEmail } = require('class-validator');
const { resolve } = require('node:path');
require('dotenv').config({ path: resolve(__dirname, '../.env'), quiet: true });
async function main() {
  const email = process.env.AIMS_ADMIN_EMAIL, password = process.env.AIMS_ADMIN_PASSWORD;
  if (!email || !isEmail(email) || !password) throw new Error('Set AIMS_ADMIN_EMAIL and AIMS_ADMIN_PASSWORD explicitly; credentials are never logged.');
  const { Database } = require('../apps/api/dist/infrastructure/database'), { Passwords } = require('../apps/api/dist/staff/passwords');
  const db = new Database(process.env.DATABASE_URL);
  try {
    const hash = await new Passwords().hash(password);
    await db.transaction(async client => {
      await client.query('SELECT pg_advisory_xact_lock(18887,2)');
      const exists = await client.query('SELECT 1 FROM "UserAccount" u JOIN "Role" r USING ("roleId") WHERE r."roleName"=\'ADMIN\' AND u."status"=\'ACTIVE\'');
      if (exists.rowCount) throw new Error('An active Administrator already exists; use account management.');
      const account = (await client.query('INSERT INTO "UserAccount" ("email","passwordHash","roleId") SELECT $1,$2,"roleId" FROM "Role" WHERE "roleName"=\'ADMIN\' RETURNING "userId"', [email.trim(), hash])).rows[0];
      if (!account) throw new Error('Run database migrations before bootstrap.');
      await client.query('INSERT INTO "AuditLog" ("userId","action","target") VALUES ($1,\'ADMIN_BOOTSTRAPPED\',$2)', [account.userId, String(account.userId)]);
    }); console.log('Initial Administrator created; use /staff to log in.');
  } finally { await db.onModuleDestroy(); }
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });
