import { InvalidPaymentException, mapProviderError, PaymentConfigurationException, PaymentException, PaymentOutcomeUnknownException } from './payment.exceptions';

export interface TransportRequest { method: string; headers: Record<string, string>; body?: string }
export interface TransportResponse { status: number; body: any }
export interface HttpTransport { send(url: string, init: TransportRequest): Promise<TransportResponse> }
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. Gửi URL cùng TransportRequest. Trả status và body theo TransportResponse.
 * - External. Dùng fetch, AbortSignal và định dạng JSON của peer HTTP.
 *
 * Cohesion - Functional. Chuyển yêu cầu của HttpTransport thành fetch có giới hạn thời gian, rồi
 * trả status và JSON.
 */
export class FetchTransport implements HttpTransport {
  async send(url: string, init: TransportRequest): Promise<TransportResponse> {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000), redirect: 'error' });
    const text = await response.text();
    let body: any = null;
    if (text) {
      try { body = JSON.parse(text); }
      catch { body = { raw: text.slice(0, 500) }; }
    }
    return { status: response.status, body };
  }
}
/** How a provider wants its OAuth token requested (content type and body), supplied as data by each subsystem. */
export interface TokenRequestFormat { contentType: string; body: string }
export const FORM_CLIENT_CREDENTIALS: TokenRequestFormat = { contentType: 'application/x-www-form-urlencoded', body: 'grant_type=client_credentials' };
export const JSON_EMPTY_BODY: TokenRequestFormat = { contentType: 'application/json', body: '{}' };
export interface ClientOptions { baseUrl: string; tokenPath: string; username: string; password: string; tokenFormat: TokenRequestFormat;
  /** Mã lỗi riêng của cổng (nếu có), xét trước quy tắc HTTP chung. */
  mapIssue?: (body: unknown) => PaymentException | undefined;
}
export interface RequestOptions { method?: 'GET' | 'POST'; body?: unknown; headers?: Record<string, string> }

/** Shared HTTP mechanism; no invoice, stock, order or refund orchestration belongs here. */
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. ClientOptions.tokenFormat là dữ liệu (content type + body) do từng subsystem cung cấp, thay
 *   cho cờ formToken (control coupling). RequestOptions.headers do caller truyền nên header riêng của
 *   PayPal (PayPal-Request-Id, Prefer) không còn nằm trong client dùng chung.
 * - Data. Mã lỗi riêng của từng cổng được dịch bởi hàm mapIssue do subsystem truyền vào; phần chung chỉ dùng HTTP status.
 * - External. Phụ thuộc OAuth client_credentials (Basic → Bearer) và JSON.
 *
 * Cohesion - Functional. Thực hiện yêu cầu HTTP có token, quản lý cache và làm mới token khi 401.
 */
export class PaymentHttpClient {
  private token?: { value: string; expiresAt: number };
  private obtaining?: Promise<string>;
  constructor(private readonly options: ClientOptions, private readonly transport: HttpTransport, private readonly now = Date.now) {}
  private async send(path: string, init: TransportRequest) {
    try { return await this.transport.send(this.options.baseUrl + path, init); }
    catch (error) { if (error instanceof PaymentException) throw error; throw new PaymentOutcomeUnknownException(); }
  }
  private failure({ status, body }: TransportResponse): PaymentException {
    // 401/403 luôn là lỗi xác thực, kể cả khi cổng gửi kèm mã lỗi khác.
    return (status === 401 || status === 403 ? undefined : this.options.mapIssue?.(body)) ?? mapProviderError(status);
  }
  private async obtainToken(): Promise<string> {
    const { username, password, tokenPath, tokenFormat } = this.options;
    if (!username || !password) throw new PaymentConfigurationException();
    const response = await this.send(tokenPath, {
      method: 'POST', headers: { Authorization: 'Basic ' + Buffer.from(username + ':' + password).toString('base64'), 'Content-Type': tokenFormat.contentType },
      body: tokenFormat.body,
    });
    if (response.status < 200 || response.status >= 300) throw this.failure(response);
    const data = response.body;
    const expiresIn = Number(data?.expires_in);
    if (typeof data?.access_token !== 'string' || !data.access_token || data.token_type?.toLowerCase() !== 'bearer' || !Number.isFinite(expiresIn) || expiresIn <= 0) throw new InvalidPaymentException();
    this.token = { value: data.access_token, expiresAt: this.now() + Math.max(0, expiresIn - 5) * 1000 };
    return this.token.value;
  }
  /** Design op obtainAccessToken / getAccessToken: cached until shortly before expiry, single flight. */
  obtainAccessToken() {
    if (this.token && this.now() < this.token.expiresAt) return Promise.resolve(this.token.value);
    this.obtaining ??= this.obtainToken().finally(() => { this.obtaining = undefined; });
    return this.obtaining;
  }
  async request(path: string, options: RequestOptions = {}): Promise<any> {
    const { method = 'POST', body, headers = {} } = options;
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await this.obtainAccessToken();
      const response = await this.send(path, { method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', ...headers },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      if (response.status === 401 && attempt === 0) { this.token = undefined; continue; }
      if (response.status < 200 || response.status >= 300) throw this.failure(response);
      return response.body;
    }
    throw new PaymentOutcomeUnknownException();
  }
}
