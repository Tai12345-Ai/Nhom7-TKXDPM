import { config } from 'dotenv';
import { resolve } from 'node:path';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { HttpTransport } from '../http-client';

export interface PayPalLocalSandboxOptions {
  clientId: string; clientSecret: string; merchantId: string; publicBaseUrl?: string; now?: () => number;
}
export interface SandboxResponse { status: number; body: any; contentType?: string; location?: string }
interface Amount { currency_code: string; value: string }
interface Capture { id: string; status: 'COMPLETED'; amount: Amount; final_capture: true; create_time: string }
interface Order {
  id: string; status: 'CREATED' | 'APPROVED' | 'COMPLETED' | 'VOIDED'; referenceId: string; amount: Amount;
  merchantId: string; returnUrl: string; cancelUrl: string; capture?: Capture; failNextCapture?: boolean;
  captureResponses: Map<string, SandboxResponse>;
}
interface CaptureRecord { id: string; amount: Amount; refunded: boolean; refundResponses: Map<string, SandboxResponse> }
interface Refund { id: string; status: 'COMPLETED'; amount: Amount }

const getHeader = (headers: Record<string, string | undefined>, name: string) =>
  Object.entries(headers).find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1];
const safeEqual = (a: string, b: string) => {
  const ba = Buffer.from(a), bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
};
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const parseJson = (body: unknown) => {
  if (typeof body !== 'string') return body;
  if (!body.trim()) return {};
  try { return JSON.parse(body); } catch { return undefined; }
};
const notFound = (): SandboxResponse => ({ status: 404, body: { name: 'RESOURCE_NOT_FOUND' } });
const unprocessable = (issue: string): SandboxResponse => ({ status: 422, body: { name: 'UNPROCESSABLE_ENTITY', details: [{ issue }] } });

export function createPayPalLocalSandbox(options: PayPalLocalSandboxOptions) {
  const baseUrl = (options.publicBaseUrl || 'http://localhost:4102').replace(/\/+$/, '');
  const now = options.now || Date.now;
  const tokens = new Map<string, number>(), orders = new Map<string, Order>(), createResponses = new Map<string, SandboxResponse>();
  const captures = new Map<string, CaptureRecord>(), refunds = new Map<string, Refund>();
  let seq = 0;

  const nextId = (prefix: string) => `${prefix}_${++seq}_${randomBytes(4).toString('hex')}`;
  const isAuthorized = (headers: Record<string, string | undefined>) => {
    const auth = getHeader(headers, 'authorization');
    const exp = auth?.startsWith('Bearer ') ? tokens.get(auth.slice(7)) : undefined;
    return exp !== undefined && now() < exp;
  };
  const toOrderPayload = (order: Order) => ({
    id: order.id, status: order.status,
    purchase_units: [{ reference_id: order.referenceId, payee: { merchant_id: order.merchantId }, amount: order.amount,
      ...(order.capture ? { payments: { captures: [order.capture] } } : {}) }],
  });
  const requireOrder = (orderId: string) => {
    const order = orders.get(orderId);
    if (!order) throw new Error(`Unknown PayPal sandbox order: ${orderId}`);
    return order;
  };

  function approveOrder(orderId: string): { redirectUrl: string } {
    const order = requireOrder(orderId);
    if (order.status === 'CREATED') order.status = 'APPROVED';
    const url = new URL(order.returnUrl || baseUrl);
    url.searchParams.set('token', order.id);
    return { redirectUrl: url.toString() };
  }
  function cancelOrder(orderId: string): { redirectUrl: string } {
    const order = requireOrder(orderId);
    if (order.status === 'CREATED') order.status = 'VOIDED';
    return { redirectUrl: order.cancelUrl };
  }
  function failNextCapture(orderId: string): void { requireOrder(orderId).failNextCapture = true; }

  async function handle(method: string, path: string, headers: Record<string, string | undefined>, body?: unknown): Promise<SandboxResponse> {
    const upper = method.toUpperCase(), url = new URL(path, baseUrl), pathname = url.pathname;

    if (upper === 'POST' && pathname === '/v1/oauth2/token') {
      const auth = getHeader(headers, 'authorization') || '';
      const decoded = auth.startsWith('Basic ') ? Buffer.from(auth.slice(6), 'base64').toString('utf8') : '';
      const hasGrant = typeof body === 'string'
        ? new URLSearchParams(body).get('grant_type') === 'client_credentials'
        : (body as Record<string, unknown> | null)?.grant_type === 'client_credentials';
      if (!safeEqual(decoded, `${options.clientId}:${options.clientSecret}`) || !hasGrant) {
        return { status: 401, body: { error: 'invalid_client', error_description: 'Client Authentication failed' } };
      }
      const token = nextId('LOCALTOK');
      tokens.set(token, now() + 300_000);
      return { status: 200, body: { access_token: token, token_type: 'Bearer', expires_in: 300 } };
    }

    if (upper === 'GET' && pathname === '/checkoutnow') {
      const order = orders.get(url.searchParams.get('token') || '');
      if (!order) return { status: 404, contentType: 'text/html; charset=utf-8', body: '<!doctype html><html><body><h1>Order not found</h1></body></html>' };
      const encoded = encodeURIComponent(order.id);
      const html = `<!doctype html><html><head><meta charset="utf-8"><title>PayPal Local Sandbox</title></head><body>`
        + `<h1>PayPal Local Sandbox</h1><p>Reference: <strong>${escapeHtml(order.referenceId)}</strong></p>`
        + `<p>Amount: <strong>${escapeHtml(order.amount.value)} ${escapeHtml(order.amount.currency_code)}</strong></p>`
        + `<form method="POST" action="/checkoutnow/approve?token=${encoded}"><button type="submit">Approve &amp; Pay Now</button></form>`
        + `<form method="POST" action="/checkoutnow/cancel?token=${encoded}"><button type="submit">Cancel &amp; Return</button></form>`
        + `</body></html>`;
      return { status: 200, contentType: 'text/html; charset=utf-8', body: html };
    }
    if (upper === 'POST' && (pathname === '/checkoutnow/approve' || pathname === '/checkoutnow/cancel')) {
      const token = url.searchParams.get('token') || '';
      if (!orders.has(token)) return notFound();
      const { redirectUrl } = pathname.endsWith('/approve') ? approveOrder(token) : cancelOrder(token);
      return { status: 302, body: null, location: redirectUrl };
    }

    if (!isAuthorized(headers)) return { status: 401, body: { name: 'AUTHENTICATION_FAILURE' } };
    const requestId = getHeader(headers, 'paypal-request-id');

    if (upper === 'POST' && pathname === '/v2/checkout/orders') {
      if (requestId && createResponses.has(requestId)) return createResponses.get(requestId)!;
      const parsed = parseJson(body), unit = parsed?.purchase_units?.[0];
      if (!unit?.reference_id || !unit?.amount?.value || !unit?.amount?.currency_code) return { status: 400, body: { name: 'INVALID_REQUEST' } };
      const ctx = parsed?.payment_source?.paypal?.experience_context ?? parsed?.application_context ?? {};
      const id = nextId('LOCALORD');
      orders.set(id, {
        id, status: 'CREATED', referenceId: unit.reference_id,
        amount: { currency_code: unit.amount.currency_code, value: unit.amount.value },
        merchantId: unit.payee?.merchant_id || options.merchantId,
        returnUrl: ctx.return_url || '', cancelUrl: ctx.cancel_url || '', captureResponses: new Map(),
      });
      const res: SandboxResponse = { status: 201, body: { id, status: 'CREATED', links: [{ rel: 'approve', href: `${baseUrl}/checkoutnow?token=${encodeURIComponent(id)}` }] } };
      if (requestId) createResponses.set(requestId, res);
      return res;
    }

    const orderMatch = pathname.match(/^\/v2\/checkout\/orders\/([^/]+)(\/capture)?$/);
    if (orderMatch) {
      const order = orders.get(decodeURIComponent(orderMatch[1]));
      if (!order) return notFound();
      if (upper === 'GET' && !orderMatch[2]) return { status: 200, body: toOrderPayload(order) };
      if (upper === 'POST' && orderMatch[2]) {
        if (requestId && order.captureResponses.has(requestId)) return order.captureResponses.get(requestId)!;
        if (order.status === 'COMPLETED') return unprocessable('ORDER_ALREADY_CAPTURED');
        if (order.status === 'VOIDED' || order.failNextCapture) { order.failNextCapture = false; return unprocessable('INSTRUMENT_DECLINED'); }
        if (order.status === 'CREATED') return unprocessable('ORDER_NOT_APPROVED');
        const captureId = nextId('LOCALCAP');
        order.capture = { id: captureId, status: 'COMPLETED', amount: { ...order.amount }, final_capture: true, create_time: new Date(now()).toISOString() };
        order.status = 'COMPLETED';
        captures.set(captureId, { id: captureId, amount: { ...order.amount }, refunded: false, refundResponses: new Map() });
        const res: SandboxResponse = { status: 201, body: toOrderPayload(order) };
        if (requestId) order.captureResponses.set(requestId, res);
        return res;
      }
    }

    const refundMatch = upper === 'POST' && pathname.match(/^\/v2\/payments\/captures\/([^/]+)\/refund$/);
    if (refundMatch) {
      const cap = captures.get(decodeURIComponent(refundMatch[1]));
      if (!cap) return notFound();
      if (requestId && cap.refundResponses.has(requestId)) return cap.refundResponses.get(requestId)!;
      if (cap.refunded) return unprocessable('CAPTURE_FULLY_REFUNDED');
      const refund: Refund = { id: nextId('LOCALREF'), status: 'COMPLETED', amount: { ...cap.amount } };
      cap.refunded = true;
      refunds.set(refund.id, refund);
      const res: SandboxResponse = { status: 201, body: refund };
      if (requestId) cap.refundResponses.set(requestId, res);
      return res;
    }

    const refundGet = upper === 'GET' && pathname.match(/^\/v2\/payments\/refunds\/([^/]+)$/);
    if (refundGet) {
      const refund = refunds.get(decodeURIComponent(refundGet[1]));
      return refund ? { status: 200, body: refund } : notFound();
    }
    return notFound();
  }

  const asTransport = (): HttpTransport => ({
    send: async (url, init) => {
      const parsed = new URL(url);
      const res = await handle(init.method, parsed.pathname + parsed.search, init.headers, init.body);
      return { status: res.status, body: res.body };
    },
  });
  return { handle, asTransport, approveOrder, cancelOrder, failNextCapture };
}

export function startPayPalLocalSandbox(options: PayPalLocalSandboxOptions & { port?: number; host?: string }) {
  const port = options.port ?? 4102, host = options.host ?? '127.0.0.1';
  const publicBaseUrl = options.publicBaseUrl || `http://${options.host || 'localhost'}:${port}`;
  const sandbox = createPayPalLocalSandbox({ ...options, publicBaseUrl });
  const server = createServer(async (req, res) => {
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      const raw = chunks.length ? Buffer.concat(chunks).toString('utf8') : undefined;
      const headers: Record<string, string | undefined> = {};
      for (const [k, v] of Object.entries(req.headers)) headers[k] = Array.isArray(v) ? v.join(', ') : v;
      const out = await sandbox.handle(req.method || 'GET', req.url || '/', headers, raw);
      const resHeaders: Record<string, string> = {};
      if (out.location) resHeaders.Location = out.location;
      if (out.contentType) resHeaders['Content-Type'] = out.contentType;
      else if (out.body !== undefined && out.body !== null) resHeaders['Content-Type'] = 'application/json; charset=utf-8';
      res.writeHead(out.status, resHeaders);
      res.end(out.body === undefined || out.body === null ? undefined : (typeof out.body === 'string' && out.contentType ? out.body : JSON.stringify(out.body)));
    } catch {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ name: 'INTERNAL_SERVER_ERROR' }));
    }
  });
  server.listen(port, host);
  return { server, sandbox, baseUrl: publicBaseUrl };
}

if (require.main === module) {
  config({ path: resolve(__dirname, '../../../../../.env'), quiet: true });
  const port = Number(process.env.PAYPAL_LOCAL_SANDBOX_PORT || 4102);
  const { baseUrl } = startPayPalLocalSandbox({
    port, clientId: process.env.PAYPAL_CLIENT_ID || 'local-paypal-client',
    clientSecret: process.env.PAYPAL_CLIENT_SECRET || 'local-paypal-secret',
    merchantId: process.env.PAYPAL_MERCHANT_ID || 'LOCAL_MERCHANT_1',
  });
  console.log(`PayPal local sandbox listening at ${baseUrl}`);
}
