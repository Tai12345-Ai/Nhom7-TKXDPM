import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { PaymentAuthenticationException, PaymentConfigurationException } from '../payment.exceptions';
export interface InboundAuthConfig { username: string; password: string; signingKey: string }
const same = (a: string, b: string) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. VietQRCallbackController gửi giá trị header. InboundAuthConfig cung cấp username,
 *   password, signingKey. Hai lỗi payment phân biệt thiếu cấu hình và xác thực không đạt.
 * - External. Phụ thuộc Basic/Bearer và API crypto của Node.js.
 *
 * Cohesion - Functional. Cấp và xác minh token callback theo cùng chính sách định danh, chữ ký và
 * thời hạn.
 */
export class VietQRInboundAuth {
  constructor(private readonly config: InboundAuthConfig, private readonly now = Date.now) {}
  private configured() {
    if (!this.config.username || !this.config.password || Buffer.byteLength(this.config.signingKey) < 32) throw new PaymentConfigurationException();
  }
  issueToken(basic: string) {
    this.configured();
    if (typeof basic !== 'string' || !basic.startsWith('Basic ') || !same(Buffer.from(basic.slice(6), 'base64').toString('utf8'), this.config.username + ':' + this.config.password)) throw new PaymentAuthenticationException();
    // Opaque signed token is an AIMS implementation choice. VietQR requires a Bearer, not a specific JWT format.
    const payload = Buffer.from(JSON.stringify({ exp: this.now() + 300000, aud: 'vietqr-callback', nonce: randomBytes(16).toString('hex') })).toString('base64url');
    const signature = createHmac('sha256', this.config.signingKey).update(payload).digest('base64url');
    return { access_token: payload + '.' + signature, token_type: 'Bearer', expires_in: 300 };
  }
  verifyBearer(header: string) {
    this.configured();
    try {
      if (typeof header !== 'string' || !header.startsWith('Bearer ')) throw new Error();
      const parts = header.slice(7).split('.');
      if (parts.length !== 2 || !same(parts[1], createHmac('sha256', this.config.signingKey).update(parts[0]).digest('base64url'))) throw new Error();
      const body = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
      if (body.aud !== 'vietqr-callback' || !Number.isSafeInteger(body.exp) || body.exp <= this.now()) throw new Error();
    } catch { throw new PaymentAuthenticationException(); }
  }
}
