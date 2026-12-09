import nodemailer from 'nodemailer';
import { SmtpSettings } from '../infrastructure/config';
export interface EmailMessage { to: string; subject: string; text: string; messageId: string }
export interface EmailSender { send(message: EmailMessage): Promise<void> }
export const EMAIL_SENDER = Symbol('EMAIL_SENDER');
export class EmailConfigurationException extends Error {
  constructor() { super('SMTP chưa được cấu hình.'); this.name = 'EmailConfigurationException'; }
}
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. Nhận SmtpSettings qua constructor và EmailMessage khi gửi. Trước đây đọc process.env trực
 *   tiếp (common) và ném PaymentConfigurationException (phụ thuộc sai sang module payments).
 * - External. nodemailer/SMTP.
 *
 * Cohesion - Functional. Gửi một email qua SMTP.
 */
/**
 * Lab 12 - SOLID · PIC: cả nhóm
 * [SRP][OCP][LSP][ISP][DIP] Đạt. Hiện thực interface EmailSender một operation; NotificationService phụ
 *   thuộc abstraction qua token EMAIL_SENDER, có thể thay SMTP bằng dịch vụ khác mà không sửa nghiệp vụ.
 */
export class SmtpEmailSender implements EmailSender {
  constructor(private readonly smtp: SmtpSettings, private readonly requireTLS: boolean) {}
  async send(message: EmailMessage) {
    const { host, port, secure, user, password, from } = this.smtp;
    if (!host || !from) throw new EmailConfigurationException();
    const transport = nodemailer.createTransport({
      host, port, secure, ...(user ? { auth: { user, pass: password } } : {}),
      requireTLS: this.requireTLS, connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 20000,
    });
    const result = await transport.sendMail({ from, ...message });
    if (result.rejected?.length || !result.accepted?.length) throw new Error('EMAIL_REJECTED');
  }
}
