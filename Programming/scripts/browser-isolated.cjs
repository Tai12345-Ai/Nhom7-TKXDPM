// Build first. This harness owns only its random schema and child process, never the user's running app.
// --payments: chạy payment.spec.cjs với hai sandbox VietQR/PayPal local, không ghi đè bằng chứng trong tests/evidence.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');
const { createServer, request } = require('node:http');
const { readFileSync, existsSync, statSync, mkdirSync, writeFileSync } = require('node:fs');
const { resolve, dirname, extname, sep } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { Pool } = require('pg');
const { migrate, seed } = require('./database.cjs');
const root = resolve(__dirname, '..'), repo = resolve(root, '..');
const schema = 'aims_browser_' + randomUUID().replaceAll('-', '');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
async function freePort() { const server = createServer(); await new Promise(r => server.listen(0, '127.0.0.1', r)); const port = server.address().port; await new Promise(r => server.close(r)); return port; }
const PAYMENTS = process.argv.includes('--payments'), EVIDENCE = !PAYMENTS && !process.argv.includes('--no-evidence');
/** Dựng hai cổng giả lập trong tiến trình này và trả về cấu hình tương ứng cho API. */
async function startSandboxes(apiPort) {
  const { startVietQRLocalSandbox } = require('../apps/api/dist/payments/vietqr/vietqr-local-sandbox'), { startPayPalLocalSandbox } = require('../apps/api/dist/payments/paypal/paypal-local-sandbox');
  const qrPort = await freePort(), cardPort = await freePort(), iso = ms => new Date(Date.now() + ms).toISOString();
  const qr = await startVietQRLocalSandbox({ port: qrPort, username: 'qa-qr', password: 'qa-qr', aimsBaseUrl: 'http://127.0.0.1:' + apiPort, callbackUsername: 'qa-cb', callbackPassword: 'qa-cb' });
  const card = await startPayPalLocalSandbox({ port: cardPort, clientId: 'qa-pp', clientSecret: 'qa-pp', merchantId: 'QAMERCHANT1' });
  return { servers: [qr.server, card.server], env: {
    VIETQR_API_BASE_URL: 'http://127.0.0.1:' + qrPort, VIETQR_USERNAME: 'qa-qr', VIETQR_PASSWORD: 'qa-qr', VIETQR_BANK_CODE: 'MB', VIETQR_BANK_ACCOUNT: '123456', VIETQR_ACCOUNT_NAME: 'AIMS QA',
    VIETQR_CALLBACK_USERNAME: 'qa-cb', VIETQR_CALLBACK_PASSWORD: 'qa-cb', VIETQR_CALLBACK_SIGNING_KEY: randomUUID() + randomUUID(), VIETQR_TEST_CALLBACK_ENABLED: 'true',
    PAYPAL_API_BASE_URL: 'http://localhost:' + cardPort, PAYPAL_APPROVAL_HOST: 'localhost', PAYPAL_CLIENT_ID: 'qa-pp', PAYPAL_CLIENT_SECRET: 'qa-pp', PAYPAL_MERCHANT_ID: 'QAMERCHANT1',
    PAYPAL_VND_PER_USD: '25000', PAYPAL_QUOTE_SOURCE: 'QA', PAYPAL_QUOTED_AT: iso(-60000), PAYPAL_QUOTE_EXPIRES_AT: iso(3600000) } };
}
async function main() {
  let admin, pool, api, web, sandboxes; const beganAt = new Date().toISOString();
  const evidence = resolve(root, 'tests/evidence'); mkdirSync(evidence, { recursive: true });
  try {
    admin = new Pool({ connectionString: process.env.DATABASE_URL }); await admin.query(`CREATE SCHEMA "${schema}"`);
    pool = new Pool({ connectionString: process.env.DATABASE_URL, options: '-c search_path=' + schema }); await migrate(pool); await seed(pool);
    const { Passwords } = require('../apps/api/dist/staff/passwords'); const passwords = new Passwords();
    const qaPassword = 'AIMS-QA-Password-2026';
    for (const [email, roleName] of [['qa-manager@example.com', 'PRODUCT_MANAGER'], ['qa-admin@example.com', 'ADMIN']]) await pool.query('INSERT INTO "UserAccount" (email,"passwordHash","roleId") SELECT $1,$2,"roleId" FROM "Role" WHERE "roleName"=$3', [email, await passwords.hash(qaPassword), roleName]);
    const apiPort = await freePort(), webPort = await freePort(), dist = resolve(root, 'apps/web/dist/browser');
    web = createServer((req, res) => {
      if (req.url.startsWith('/api/') || req.url.startsWith('/bank/api/')) {
        const proxy = request({ hostname: '127.0.0.1', port: apiPort, path: req.url, method: req.method, headers: req.headers }, upstream => { res.writeHead(upstream.statusCode, upstream.headers); upstream.pipe(res); });
        proxy.on('error', () => { res.statusCode = 502; res.end('API not ready'); }); req.pipe(proxy); return;
      }
      const file = resolve(dist, '.' + decodeURIComponent(req.url.split('?')[0]));
      if (file !== dist && !file.startsWith(dist + sep)) { res.statusCode = 403; res.end(); return; }
      const target = existsSync(file) && statSync(file).isFile() ? file : resolve(dist, 'index.html');
      res.setHeader('Content-Type', mime[extname(target)] ?? 'application/octet-stream'); res.end(readFileSync(target));
    });
    await new Promise(r => web.listen(webPort, '127.0.0.1', r));
    const env = { ...process.env, PORT: String(apiPort), APP_ORIGIN: `http://127.0.0.1:${webPort}`, NODE_ENV: 'test', PGOPTIONS: '-c search_path=' + schema, OUTBOX_AUTO_DELIVERY: 'false', PAYMENT_RECONCILIATION: 'false', VIETQR_TEST_CALLBACK_ENABLED: 'false' };
    for (const key of ['VIETQR_USERNAME', 'VIETQR_PASSWORD', 'VIETQR_BANK_CODE', 'VIETQR_BANK_ACCOUNT', 'VIETQR_ACCOUNT_NAME', 'VIETQR_CALLBACK_USERNAME', 'VIETQR_CALLBACK_PASSWORD', 'VIETQR_CALLBACK_SIGNING_KEY', 'PAYPAL_CLIENT_ID', 'PAYPAL_CLIENT_SECRET', 'PAYPAL_MERCHANT_ID', 'PAYPAL_VND_PER_USD', 'PAYPAL_QUOTE_SOURCE', 'PAYPAL_QUOTED_AT', 'PAYPAL_QUOTE_EXPIRES_AT', 'SMTP_HOST', 'SMTP_FROM']) env[key] = '';
    if (PAYMENTS) { sandboxes = await startSandboxes(apiPort); Object.assign(env, sandboxes.env, { AIMS_QA_PAYMENTS: 'true' }); }
    let apiOutput = '';
    api = spawn(process.execPath, ['apps/api/dist/main.js'], { cwd: root, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    api.stdout.on('data', c => { apiOutput += c; }); api.stderr.on('data', c => { apiOutput += c; });
    let ready = false;
    for (let i = 0; i < 100; i++) { try { const r = await fetch(`http://127.0.0.1:${apiPort}/api/health`); if (r.ok) { ready = true; break; } } catch {} await delay(200); }
    if (!ready) throw new Error('Isolated API failed to start: ' + apiOutput);
    const pkgPath = require.resolve('@playwright/test/package.json'), pkg = JSON.parse(readFileSync(pkgPath));
    const cli = resolve(dirname(pkgPath), typeof pkg.bin === 'string' ? pkg.bin : pkg.bin.playwright);
    let browserOutput = '';
    const child = spawn(process.execPath, [cli, 'test', '--output', 'test-results/' + (PAYMENTS ? 'payments' : 'main'), ...(PAYMENTS ? ['payment.spec.cjs'] : [])], { cwd: root, env: { ...env, AIMS_BROWSER_BASE_URL: env.APP_ORIGIN, AIMS_QA_STAFF_PASSWORD: qaPassword }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', c => { browserOutput += c; process.stdout.write(c); }); child.stderr.on('data', c => { browserOutput += c; process.stderr.write(c); });
    const exitCode = await new Promise((r, reject) => { child.on('exit', r); child.on('error', reject); });
    if (EVIDENCE) writeFileSync(resolve(evidence, 'browser.txt'), browserOutput);
    if (EVIDENCE) writeFileSync(resolve(evidence, 'browser-results.json'), JSON.stringify({ beganAt, finishedAt: new Date().toISOString(), exitCode, baseUrl: env.APP_ORIGIN, database: 'disposable schema; destroyed after execution', payments: 'disabled real adapters; explicit UI doubles only', stdout: 'browser.txt' }, null, 2));
    process.exitCode = exitCode ?? 1;
  } finally {
    if (api) { const exited = new Promise(r => api.once('exit', r)); api.kill(); await Promise.race([exited, delay(5000)]); }
    for (const server of sandboxes?.servers ?? []) { server.closeAllConnections(); await new Promise(r => server.close(r)); }
    if (web) await new Promise(r => web.close(r));
    if (pool) await pool.end();
    if (admin) { assert.match(schema, /^aims_browser_[a-f0-9]{32}$/); await admin.query(`DROP SCHEMA "${schema}" CASCADE`); await admin.end(); }
  }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
