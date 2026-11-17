const { spawnSync } = require('node:child_process');
const { readFileSync, readdirSync, writeFileSync, mkdirSync } = require('node:fs');
const { resolve, relative, join } = require('node:path');
const { createHash } = require('node:crypto');
const root = resolve(__dirname, '..'), repo = resolve(root, '..');
const kind = process.argv[2] === 'integration' ? 'integration' : 'unit';
const directory = kind === 'unit' ? 'apps/api/test' : 'apps/api/e2e';
const files = readdirSync(resolve(root, directory)).filter(n => n.endsWith('.test.cjs')).sort().map(n => directory + '/' + n);
const args = [...(kind === 'unit' ? ['--require', './scripts/no-unit-network.cjs'] : []), '--test', '--test-reporter=tap', ...files];
const output = resolve(root, 'tests/evidence'); mkdirSync(output, { recursive: true });
const beganAt = new Date().toISOString();
const run = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', env: process.env, maxBuffer: 30 * 1024 * 1024 });
const stdout = (run.stdout ?? '') + (run.stderr ?? '');
writeFileSync(join(output, kind + '.tap'), stdout);
const results = [];
for (const line of stdout.split(/\r?\n/)) {
  const match = /^(not )?ok\s+\d+\s+-\s+(.+)$/.exec(line);
  if (match) results.push({ name: match[2], id: match[2].split(' ')[0], pass: !match[1] });
  else if (results.length && /^\s+duration_ms: /.test(line)) results.at(-1).durationMs = Number(line.split(':').slice(1).join(':').trim());
}
const summary = {};
for (const key of ['tests', 'suites', 'pass', 'fail', 'cancelled', 'skipped', 'todo', 'duration_ms']) {
  const match = new RegExp('^# ' + key + ' ([0-9.]+)', 'm').exec(stdout); summary[key] = match ? Number(match[1]) : null;
}
const walk = dir => readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]);
const sourceFiles = [...walk(join(root, 'apps/api/src')), ...walk(join(root, 'database/migrations')), ...files.map(f => join(root, f))].sort();
const hashes = Object.fromEntries(sourceFiles.map(file => [relative(repo, file).replaceAll('\\', '/'), createHash('sha256').update(readFileSync(file)).digest('hex')]));
const record = { kind, beganAt, finishedAt: new Date().toISOString(), command: ['node', ...args].join(' '), exitCode: run.status, nodeVersion: process.version, network: kind === 'unit' ? 'fetch and TCP disabled; dependencies mocked' : 'isolated PostgreSQL schemas; payment/email doubles or disabled providers/workers', totals: summary, results, sourceHashes: hashes };
writeFileSync(join(output, kind + '-results.json'), JSON.stringify(record, null, 2) + '\n');
console.log(`${kind}: ${summary.pass}/${summary.tests} passed; ${summary.fail} failed. Full TAP: Programming/tests/evidence/${kind}.tap`);
if (run.error) console.error(run.error.message);
if (summary.tests !== results.length) { console.error('Result parser count differs from runner count; inspect TAP before publishing.'); process.exitCode = 1; }
else process.exitCode = run.status ?? 1;
