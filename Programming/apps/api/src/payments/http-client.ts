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
    const body = await response.json();
    return { status: response.status, body };
  }
}
interface ClientOptions { baseUrl: string; tokenPath: string; username: string; password: string; formToken: boolean }

/** Shared HTTP mechanism; no invoice, stock, order or refund orchestration belongs here. */
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Control. ClientOptions.formToken do adapter cung cấp chọn encoding token. method/requestId điều
 *   chỉnh request gửi HttpTransport.
 * - Stamp. mapProviderError đọc details[0].issue từ body phản hồi provider và dùng HTTP status.
 * - Data. Chuyển URL và TransportRequest có method, headers, body khi cần. mapProviderError nhận
 *   status và body, rồi client ném lỗi payment tương ứng.
 * - External. Phụ thuộc token OAuth/Basic/Bearer, JSON và một số header idempotency của PayPal.
 *
 * Cohesion - Functional. Thực hiện yêu cầu HTTP có token, quản lý cache và xử lý vòng lặp làm mới
 * token.
 */
export class PaymentHttpClient {
  private token?: { value: string; expiresAt: number };
  private obtaining?: Promise<string>;
  constructor(private readonly options: ClientOptions, private readonly transport: HttpTransport, private readonly now = Date.now) {}
  private async send(path: string, init: TransportRequest) {
    try { return await this.transport.send(this.options.baseUrl + path, init); }
    catch (error) { if (error instanceof PaymentException) throw error; throw new PaymentOutcomeUnknownException(); }
  }
  private async obtainToken(): Promise<string> {
    const { username, password, tokenPath, formToken } = this.options;
    if (!username || !password) throw new PaymentConfigurationException();
    const response = await this.send(tokenPath, {
      method: 'POST', headers: {
        Authorization: 'Basic ' + Buffer.from(username + ':' + password).toString('base64'),
        'Content-Type': formToken ? 'application/x-www-form-urlencoded' : 'application/json',
      }, body: formToken ? 'grant_type=client_credentials' : '{}',
    });
    if (response.status < 200 || response.status >= 300) throw mapProviderError(response.status, response.body);
    const data = response.body;
    if (typeof data?.access_token !== 'string' || !data.access_token || data.token_type?.toLowerCase() !== 'bearer' || !Number.isFinite(data.expires_in) || data.expires_in <= 0) throw new InvalidPaymentException();
    this.token = { value: data.access_token, expiresAt: this.now() + Math.max(0, data.expires_in - 5) * 1000 };
    return this.token.value;
  }
  private async accessToken() {
    if (this.token && this.now() < this.token.expiresAt) return this.token.value;
    this.obtaining ??= this.obtainToken().finally(() => { this.obtaining = undefined; });
    return this.obtaining;
  }
  async request(path: string, body?: unknown, requestId?: string, method = 'POST'): Promise<any> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await this.accessToken();
      const response = await this.send(path, { method, headers: {
        Authorization: 'Bearer ' + token, 'Content-Type': 'application/json',
        ...(requestId ? { 'PayPal-Request-Id': requestId, Prefer: 'return=representation' } : {}),
      }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      if (response.status === 401 && attempt === 0) { this.token = undefined; continue; }
      if (response.status < 200 || response.status >= 300) throw mapProviderError(response.status, response.body);
      return response.body;
    }
    throw new PaymentOutcomeUnknownException();
  }
}
