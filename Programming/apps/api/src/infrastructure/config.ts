import type { CurrencyQuote } from '../entities/currency-quote';

export interface VietQRSettings {
  username: string; password: string; bankCode: string; bankAccount: string; accountName: string;
  apiBaseUrl?: string;
  callbackUsername: string; callbackPassword: string; callbackSigningKey: string;
  /** Sandbox-only helper; never enabled in production. */
  sandboxCallbackEnabled: boolean;
}
export interface PayPalSettings {
  clientId: string; clientSecret: string; merchantId: string; returnUrl: string; cancelUrl: string; apiBaseUrl?: string; approvalHost?: string; allowInsecureLocalApproval?: boolean; quote?: CurrencyQuote;
}
export interface SmtpSettings { host: string; port: number; secure: boolean; user: string; password: string; from: string }
export interface AppConfig {
  production: boolean;
  appOrigin: string;
  databaseUrl: string | undefined;
  /** Địa chỉ API lắng nghe; mặc định chỉ máy này. */
  host: string;
  /** Số reverse proxy tin cậy đứng trước API (để lấy đúng địa chỉ người gọi); 0 là không có. */
  trustedProxies: number;
  outboxAutoDelivery: boolean;
  /** Các việc nền không gửi email: trả hàng hết hạn giữ, hỏi lại PayPal, hoàn tiền dở dang, dọn phiên cũ. Chỉ tắt khi kiểm thử. */
  paymentReconciliation: boolean;
  vietqr: VietQRSettings;
  paypal: PayPalSettings;
  smtp: SmtpSettings;
}
export const APP_CONFIG = Symbol('APP_CONFIG');

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - External. Là nơi duy nhất đọc process.env. Trước đây Sessions, StaffController, Administrator,
 *   SmtpEmailSender, PaymentsModule và PaymentController đều tự đọc biến môi trường (common coupling
 *   qua dữ liệu toàn cục). Nay các lớp nhận đúng phần cấu hình cần dùng qua DI (data coupling).
 *
 * Cohesion - Functional. Chỉ chuyển biến môi trường thành cấu hình có kiểu.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const production = env.NODE_ENV === 'production';
  const appOrigin = env.APP_ORIGIN ?? 'http://localhost:4200';
  return {
    production, appOrigin, databaseUrl: env.DATABASE_URL, outboxAutoDelivery: env.OUTBOX_AUTO_DELIVERY === 'true',
    host: env.HOST || '127.0.0.1', trustedProxies: Math.max(0, Math.trunc(Number(env.TRUSTED_PROXIES ?? 0)) || 0),
    paymentReconciliation: env.PAYMENT_RECONCILIATION !== 'false',
    vietqr: {
      username: env.VIETQR_USERNAME ?? '', password: env.VIETQR_PASSWORD ?? '', bankCode: env.VIETQR_BANK_CODE ?? '',
      bankAccount: env.VIETQR_BANK_ACCOUNT ?? '', accountName: env.VIETQR_ACCOUNT_NAME ?? '',
      apiBaseUrl: env.VIETQR_API_BASE_URL || 'https://dev.vietqr.org',
      callbackUsername: env.VIETQR_CALLBACK_USERNAME ?? '', callbackPassword: env.VIETQR_CALLBACK_PASSWORD ?? '',
      callbackSigningKey: env.VIETQR_CALLBACK_SIGNING_KEY ?? '',
      sandboxCallbackEnabled: !production && env.VIETQR_TEST_CALLBACK_ENABLED === 'true',
    },
    paypal: {
      clientId: env.PAYPAL_CLIENT_ID ?? '', clientSecret: env.PAYPAL_CLIENT_SECRET ?? '', merchantId: env.PAYPAL_MERCHANT_ID ?? '',
      returnUrl: appOrigin + '/payment-return', cancelUrl: appOrigin + '/payment-return',
      apiBaseUrl: env.PAYPAL_API_BASE_URL || 'https://api-m.sandbox.paypal.com',
      approvalHost: env.PAYPAL_APPROVAL_HOST || 'www.sandbox.paypal.com',
      allowInsecureLocalApproval: !production && ['localhost', '127.0.0.1'].includes(env.PAYPAL_APPROVAL_HOST || ''),
      quote: env.PAYPAL_VND_PER_USD && env.PAYPAL_QUOTE_SOURCE
        ? { vndPerUsd: env.PAYPAL_VND_PER_USD, source: env.PAYPAL_QUOTE_SOURCE, quotedAt: Date.parse(env.PAYPAL_QUOTED_AT ?? ''), expiresAt: Date.parse(env.PAYPAL_QUOTE_EXPIRES_AT ?? '') }
        : undefined,
    },
    smtp: {
      host: env.SMTP_HOST ?? '', port: Number(env.SMTP_PORT ?? 587), secure: env.SMTP_SECURE === 'true',
      user: env.SMTP_USER ?? '', password: env.SMTP_PASSWORD ?? '', from: env.SMTP_FROM ?? '',
    },
  };
}

export function vietqrEnabled(s: VietQRSettings): boolean {
  return Boolean(s.username && s.password && s.bankCode && s.bankAccount && s.accountName && s.callbackUsername && s.callbackPassword
    && Buffer.byteLength(s.callbackSigningKey) >= 32);
}
export function paypalEnabled(s: PayPalSettings): boolean {
  return Boolean(s.clientId && s.clientSecret && s.merchantId);
}
