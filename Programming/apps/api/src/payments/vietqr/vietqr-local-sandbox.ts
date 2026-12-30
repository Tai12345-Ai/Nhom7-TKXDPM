import { config } from 'dotenv';
import { resolve } from 'node:path';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, IncomingMessage, Server } from 'node:http';
import { FetchTransport, HttpTransport, TransportRequest, TransportResponse } from '../http-client';
import { VietQRCallbackPayload } from './callback.service';

export interface VietQRLocalSandboxOptions {
  username: string; password: string; aimsBaseUrl: string;
  callbackUsername: string; callbackPassword: string;
  transport?: HttpTransport; publicBaseUrl?: string; now?: () => number;
}
export interface PendingSandboxQR {
  bankCode: string; bankAccount: string; userBankName: string; content: string;
  amount: number; orderId: string; transactionRefId: string; qrCode: string; qrLink: string; createdAt: number;
}

const TOKEN_TTL_SECONDS = 300;
const MAX_BODY_BYTES = 64 * 1024;
const same = (a: string, b: string) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());
const tlv = (tag: string, value: string) => `${tag}${String(value.length).padStart(2, '0')}${value}`;
const qrKey = (bankCode: string, bankAccount: string, amount: number, content: string) => `${bankCode}|${bankAccount}|${amount}|${content}`;

function readHeader(headers: Record<string, string | undefined>, name: string): string | undefined {
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) if (k.toLowerCase() === target) return v;
  return undefined;
}

function buildEmvQrPayload(bankCode: string, bankAccount: string, amount: number, content: string, orderId: string): string {
  const merchant = tlv('00', 'A000000727') + tlv('01', tlv('00', bankCode) + tlv('01', bankAccount));
  const body = `000201010212${tlv('38', merchant)}5303704${tlv('54', String(amount))}5802VN${tlv('62', tlv('01', orderId) + tlv('08', content))}6304`;
  return body + createHash('sha256').update(body).digest('hex').slice(0, 4).toUpperCase();
}

export function createVietQRLocalSandbox(options: VietQRLocalSandboxOptions) {
  const transport = options.transport ?? new FetchTransport();
  const now = options.now ?? Date.now;
  const aimsBase = options.aimsBaseUrl.replace(/\/+$/, '');
  const publicBase = (options.publicBaseUrl || 'http://127.0.0.1:4101').replace(/\/+$/, '');
  const tokens = new Map<string, number>();
  const pending = new Map<string, PendingSandboxQR>();
  let qrSeq = 0;
  let txSeq = 0;

  const verifyBearer = (headers: Record<string, string | undefined>): boolean => {
    const auth = readHeader(headers, 'authorization');
    if (typeof auth !== 'string' || !auth.startsWith('Bearer ')) return false;
    const token = auth.slice(7);
    const expiresAt = tokens.get(token);
    if (!expiresAt || expiresAt <= now()) { tokens.delete(token); return false; }
    return true;
  };

  async function handle(
    method: string, path: string, headers: Record<string, string | undefined>, body?: unknown,
  ): Promise<{ status: number; body: any }> {
    const verb = method.toUpperCase();
    const pathname = path.split('?')[0];

    if (verb === 'POST' && pathname === '/vqr/api/token_generate') {
      const auth = readHeader(headers, 'authorization');
      if (typeof auth !== 'string' || !auth.startsWith('Basic ')
        || !same(Buffer.from(auth.slice(6), 'base64').toString('utf8'), `${options.username}:${options.password}`)) {
        return { status: 401, body: { error: 'UNAUTHORIZED', message: 'Invalid sandbox credentials' } };
      }
      const token = 'vqr_local_' + randomBytes(24).toString('hex');
      tokens.set(token, now() + TOKEN_TTL_SECONDS * 1000);
      return { status: 200, body: { access_token: token, token_type: 'Bearer', expires_in: TOKEN_TTL_SECONDS } };
    }

    if (verb === 'POST' && pathname === '/vqr/api/qr/generate-customer') {
      if (!verifyBearer(headers)) return { status: 401, body: { error: 'UNAUTHORIZED', message: 'Invalid or expired token' } };
      const req = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
      const required = ['bankCode', 'bankAccount', 'userBankName', 'content', 'orderId'] as const;
      const amount = Number(req.amount);
      if (required.some(k => typeof req[k] !== 'string' || !(req[k] as string).trim()) || !Number.isSafeInteger(amount) || amount <= 0) {
        return { status: 400, body: { error: 'BAD_REQUEST', message: 'Missing or invalid QR generation fields' } };
      }
      const [bankCode, bankAccount, userBankName, content, orderId] = required.map(k => req[k] as string);
      const transactionRefId = `LOCALREF${++qrSeq}_${orderId}`;
      const record: PendingSandboxQR = {
        bankCode, bankAccount, userBankName, content, amount, orderId, transactionRefId,
        qrCode: buildEmvQrPayload(bankCode, bankAccount, amount, content, orderId),
        qrLink: `${publicBase}/vqr/qr/${encodeURIComponent(transactionRefId)}`,
        createdAt: now(),
      };
      pending.set(qrKey(bankCode, bankAccount, amount, content), record);
      return {
        status: 200,
        body: {
          bankAccount, amount: String(amount), content, orderId,
          qrCode: record.qrCode, qrLink: record.qrLink, transactionRefId, transactionId: '',
        },
      };
    }

    if (verb === 'POST' && pathname === '/vqr/bank/api/test/transaction-callback') {
      if (!verifyBearer(headers)) return { status: 401, body: { error: 'UNAUTHORIZED', message: 'Invalid or expired token' } };
      const req = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
      const record = pending.get(qrKey(String(req.bankCode ?? ''), String(req.bankAccount ?? ''), Number(req.amount), String(req.content ?? '')));
      if (!record) return { status: 404, body: { error: 'NOT_FOUND', message: 'No matching pending QR code' } };
      const transactionId = `LOCALTX${++txSeq}_${record.orderId}`;
      try {
        const basic = Buffer.from(`${options.callbackUsername}:${options.callbackPassword}`).toString('base64');
        const tokenRes = await transport.send(`${aimsBase}/api/token_generate`, {
          method: 'POST', headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/json' }, body: '{}',
        });
        const accessToken = tokenRes.body?.access_token;
        if (tokenRes.status < 200 || tokenRes.status >= 300 || typeof accessToken !== 'string' || !accessToken) {
          return { status: 502, body: { error: 'CALLBACK_TOKEN_FAILED', callbackStatus: tokenRes.status, callbackBody: tokenRes.body } };
        }
        const payload: VietQRCallbackPayload = {
          bankaccount: record.bankAccount, content: record.content, transactionid: transactionId,
          referencenumber: record.transactionRefId, orderId: record.orderId, amount: record.amount,
          transactiontime: now(), transType: 'C',
        };
        const syncRes = await transport.send(`${aimsBase}/bank/api/transaction-sync`, {
          method: 'POST', headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (syncRes.status < 200 || syncRes.status >= 300) {
          return { status: 502, body: { error: 'CALLBACK_SYNC_FAILED', transactionId, callbackStatus: syncRes.status, callbackBody: syncRes.body } };
        }
        return { status: 200, body: { status: 'TRIGGERED', transactionId, callbackStatus: syncRes.status, callbackBody: syncRes.body } };
      } catch (err) {
        return { status: 502, body: { error: 'CALLBACK_TRANSPORT_ERROR', message: err instanceof Error ? err.message : 'Callback failed' } };
      }
    }

    return { status: 404, body: { error: 'NOT_FOUND', message: `Unknown route ${verb} ${pathname}` } };
  }

  return {
    handle,
    asTransport: (): HttpTransport => ({
      send: async (url: string, init: TransportRequest): Promise<TransportResponse> =>
        handle(init.method, new URL(url).pathname, init.headers ?? {}, init.body ? JSON.parse(init.body) : undefined),
    }),
    listPending: (): PendingSandboxQR[] => Array.from(pending.values()),
  };
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
    if ((size += buf.length) > MAX_BODY_BYTES) throw new Error('BODY_TOO_LARGE');
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  return raw ? JSON.parse(raw) : undefined;
}

export function startVietQRLocalSandbox(
  options: VietQRLocalSandboxOptions & { port?: number; host?: string },
): Promise<{ server: Server; url: string; sandbox: ReturnType<typeof createVietQRLocalSandbox>; close: () => Promise<void> }> {
  const port = options.port ?? 4101;
  const host = options.host ?? '127.0.0.1';
  const sandbox = createVietQRLocalSandbox({ ...options, publicBaseUrl: options.publicBaseUrl ?? `http://${host}:${port}` });
  const server = createServer(async (req, res) => {
    let body: unknown;
    try { body = await readJsonBody(req); }
    catch { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'INVALID_JSON' })); return; }
    const headers: Record<string, string | undefined> = {};
    for (const [k, v] of Object.entries(req.headers)) headers[k] = Array.isArray(v) ? v.join(', ') : v;
    const result = await sandbox.handle(req.method ?? 'GET', req.url ?? '/', headers, body);
    res.writeHead(result.status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(result.body));
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      const addr = server.address();
      const boundPort = typeof addr === 'object' && addr ? addr.port : port;
      resolve({
        server, sandbox, url: `http://${host}:${boundPort}`,
        close: () => new Promise<void>((res, rej) => server.close(err => (err ? rej(err) : res()))),
      });
    });
  });
}

if (require.main === module) {
  config({ path: resolve(__dirname, '../../../../../.env'), quiet: true });
  const port = Number(process.env.VIETQR_LOCAL_SANDBOX_PORT || 4101);
  const host = process.env.VIETQR_LOCAL_SANDBOX_HOST || '127.0.0.1';
  startVietQRLocalSandbox({
    port, host,
    username: process.env.VIETQR_USERNAME || 'vietqr-local',
    password: process.env.VIETQR_PASSWORD || 'vietqr-local-secret',
    aimsBaseUrl: process.env.AIMS_API_BASE_URL || 'http://127.0.0.1:3000',
    callbackUsername: process.env.VIETQR_CALLBACK_USERNAME || 'vietqr-callback',
    callbackPassword: process.env.VIETQR_CALLBACK_PASSWORD || 'vietqr-callback-secret',
  }).then(({ url }) => console.log(`VietQR local sandbox listening at ${url}`), err => { console.error(err); process.exit(1); });
}
