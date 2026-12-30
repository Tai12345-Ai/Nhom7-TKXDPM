const { test } = require('node:test');
const assert = require('node:assert/strict');
/*
 * Offline tests for VietQR Local Sandbox and DIP-03 shared VietQRApiClient injection.
 * Uses in-memory HttpTransport stubs only (zero real sockets; passes with scripts/no-unit-network.cjs).
 */
const config = (overrides = {}) => ({
  username: 'vqr-user', password: 'vqr-password', bankCode: 'MB', bankAccount: '123456789', userBankName: 'AIMS TEST', ...overrides,
});
const basic = (u, p) => 'Basic ' + Buffer.from(`${u}:${p}`).toString('base64');
const tokenRes = (token = 'cached-token') => ({ status: 200, body: { access_token: token, token_type: 'Bearer', expires_in: 300 } });

test('VQR-SB-01 VietQRApiClient uses custom apiBaseUrl and defaults to dev.vietqr.org', async () => {
  const { VietQRApiClient, VIETQR_SANDBOX_BASE_URL } = require('../dist/payments/vietqr/vietqr-api-client');
  const seen = [];
  const transport = { send: async url => { seen.push(url); return tokenRes(); } };
  await new VietQRApiClient({ username: 'u', password: 'p', apiBaseUrl: 'http://127.0.0.1:4101/' }, transport).obtainAccessToken();
  await new VietQRApiClient({ username: 'u', password: 'p' }, transport).obtainAccessToken();
  assert.equal(VIETQR_SANDBOX_BASE_URL, 'https://dev.vietqr.org');
  assert.deepEqual(seen, ['http://127.0.0.1:4101/vqr/api/token_generate', 'https://dev.vietqr.org/vqr/api/token_generate']);
});

test('VQR-SB-02 DIP-03 shared VietQRApiClient reuses one cached token across generateQRCode and simulatePayment', async () => {
  const { VietQRApiClient } = require('../dist/payments/vietqr/vietqr-api-client');
  const { VietQRPaymentService } = require('../dist/payments/vietqr/vietqr-payment.service');
  const { VietQRSandboxSimulator } = require('../dist/payments/vietqr/vietqr-sandbox-simulator');
  const calls = [];
  const responses = [
    tokenRes('shared-token'),
    { status: 200, body: { bankAccount: '123456789', amount: '225500', content: 'AIMS202', orderId: 'AIMS202', qrCode: '000201010212DEMO', qrLink: 'http://127.0.0.1:4101/vqr/qr/ref202', transactionRefId: 'ref202', transactionId: '' } },
    { status: 200, body: { status: 'TRIGGERED', transactionId: 'tx202' } },
  ];
  const transport = { send: async (url, init) => { calls.push({ url, auth: init.headers.Authorization }); return responses.shift(); } };
  const cfg = config({ apiBaseUrl: 'http://127.0.0.1:4101' });
  const shared = new VietQRApiClient(cfg, transport);
  const service = new VietQRPaymentService(cfg, transport, { readStatus: async () => ({ state: 'PENDING' }) }, { client: shared });
  const simulator = new VietQRSandboxSimulator(cfg, transport, shared);

  const qr = await service.generateQRCode({ paymentReference: 'AIMS202', amountVnd: 225500, content: 'AIMS202' });
  await simulator.simulatePayment({ bankAccount: qr.bankAccount, content: qr.content, amountVnd: qr.amountVnd });
  assert.equal(calls.filter(c => c.url.endsWith('/vqr/api/token_generate')).length, 1);
  assert.equal(calls[1].auth, 'Bearer shared-token');
  assert.equal(calls[2].auth, 'Bearer shared-token');
});

test('VQR-SB-03 createVietQRLocalSandbox rejects invalid Basic and invalid/expired Bearer with 401', async () => {
  const { createVietQRLocalSandbox } = require('../dist/payments/vietqr/vietqr-local-sandbox');
  let clock = 1_700_000_000_000;
  const sandbox = createVietQRLocalSandbox({
    username: 'vqr-user', password: 'vqr-password', aimsBaseUrl: 'http://aims.local',
    callbackUsername: 'cb-user', callbackPassword: 'cb-password', now: () => clock,
  });
  assert.equal((await sandbox.handle('POST', '/vqr/api/token_generate', { Authorization: basic('vqr-user', 'wrong') })).status, 401);
  assert.equal((await sandbox.handle('POST', '/vqr/api/qr/generate-customer', {}, {})).status, 401);
  assert.equal((await sandbox.handle('POST', '/vqr/bank/api/test/transaction-callback', { Authorization: 'Bearer foreign' }, {})).status, 401);
  const ok = await sandbox.handle('POST', '/vqr/api/token_generate', { Authorization: basic('vqr-user', 'vqr-password') });
  assert.equal(ok.status, 200);
  clock += 301_000;
  assert.equal((await sandbox.handle('POST', '/vqr/api/qr/generate-customer', { Authorization: 'Bearer ' + ok.body.access_token }, {})).status, 401);
});

test('VQR-SB-04 full offline E2E round-trip via sandbox.asTransport and in-memory AIMS callback', async () => {
  const { createVietQRLocalSandbox } = require('../dist/payments/vietqr/vietqr-local-sandbox');
  const { VietQRApiClient } = require('../dist/payments/vietqr/vietqr-api-client');
  const { VietQRPaymentService } = require('../dist/payments/vietqr/vietqr-payment.service');
  const { VietQRSandboxSimulator } = require('../dist/payments/vietqr/vietqr-sandbox-simulator');
  const { VietQRInboundAuth } = require('../dist/payments/vietqr/inbound-auth');
  const { VietQRCallbackService } = require('../dist/payments/vietqr/callback.service');

  const pendingByRef = new Map();
  const recorded = [];
  const inboundAuth = new VietQRInboundAuth({ username: 'cb-user', password: 'cb-secret', signingKey: 'k'.repeat(64) });
  const callbacks = new VietQRCallbackService({
    findPending: async ref => pendingByRef.get(ref) ?? null,
    recordSuccessIfNew: async p => { recorded.push(p); return { outcome: 'RECORDED', receipt: p.providerTransactionId }; },
    recordRejected: async () => { throw new Error('unexpected rejection'); },
  });
  const aimsTransport = {
    send: async (url, init) => {
      const { pathname } = new URL(url);
      if (pathname === '/api/token_generate') return { status: 200, body: inboundAuth.issueToken(init.headers.Authorization) };
      if (pathname === '/bank/api/transaction-sync') {
        inboundAuth.verifyBearer(init.headers.Authorization);
        return { status: 200, body: await callbacks.process(JSON.parse(init.body)) };
      }
      return { status: 404, body: { error: 'NOT_FOUND' } };
    },
  };
  const sandbox = createVietQRLocalSandbox({
    username: 'vqr-user', password: 'vqr-password', aimsBaseUrl: 'http://aims.local',
    callbackUsername: 'cb-user', callbackPassword: 'cb-secret', transport: aimsTransport, publicBaseUrl: 'http://vietqr.local',
  });
  const cfg = config({ apiBaseUrl: 'http://vietqr.local' });
  const shared = new VietQRApiClient(cfg, sandbox.asTransport());
  const service = new VietQRPaymentService(cfg, sandbox.asTransport(), { readStatus: async () => ({ state: 'PENDING' }) }, { client: shared });
  const simulator = new VietQRSandboxSimulator(cfg, sandbox.asTransport(), shared);

  const qr = await service.generateQRCode({ paymentReference: 'AIMS901', amountVnd: 150000, content: 'AIMS901' });
  assert.equal(qr.state, 'PENDING');
  assert.match(qr.qrCode, /^000201010212/);
  assert.equal(sandbox.listPending().length, 1);
  pendingByRef.set(qr.paymentReference, { gateway: 'VIETQR', paymentReference: qr.paymentReference, amountVnd: qr.amountVnd, bankAccount: qr.bankAccount, content: qr.content });

  await simulator.simulatePayment({ bankAccount: qr.bankAccount, content: qr.content, amountVnd: qr.amountVnd });
  assert.equal(recorded.length, 1);
  assert.equal(recorded[0].gateway, 'VIETQR');
  assert.equal(recorded[0].paymentReference, 'AIMS901');
  assert.equal(recorded[0].amount, '150000');
  assert.equal(recorded[0].currency, 'VND');
  assert.equal(recorded[0].referenceNumber, qr.qrReference);
});

test('VQR-SB-05 test/transaction-callback returns 404 when no matching pending QR exists', async () => {
  const { createVietQRLocalSandbox } = require('../dist/payments/vietqr/vietqr-local-sandbox');
  let callbackCalls = 0;
  const sandbox = createVietQRLocalSandbox({
    username: 'vqr-user', password: 'vqr-password', aimsBaseUrl: 'http://aims.local',
    callbackUsername: 'cb-user', callbackPassword: 'cb-secret',
    transport: { send: async () => { callbackCalls++; return { status: 200, body: {} }; } },
  });
  const auth = await sandbox.handle('POST', '/vqr/api/token_generate', { Authorization: basic('vqr-user', 'vqr-password') });
  const res = await sandbox.handle('POST', '/vqr/bank/api/test/transaction-callback', {
    Authorization: 'Bearer ' + auth.body.access_token,
  }, { bankAccount: '123456789', content: 'UNKNOWN', amount: 150000, transType: 'C', bankCode: 'MB' });
  assert.equal(res.status, 404);
  assert.equal(callbackCalls, 0);
});
