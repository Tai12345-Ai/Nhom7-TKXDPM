import nodemailer from 'nodemailer';
import { PaymentConfigurationException } from '../payments/payment.exceptions';
export interface EmailMessage { to: string; subject: string; text: string; messageId: string }
export interface EmailSender { send(message: EmailMessage): Promise<void> }
export const EMAIL_SENDER = Symbol('EMAIL_SENDER');
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Common. Đọc SMTP_* và NODE_ENV từ process.env tại lần gửi.
 * - Data. OutboxDispatcher truyền to, subject, text, messageId qua EmailSender. Adapter dùng đủ các
 *   trường.
 * - External. Dùng nodemailer/SMTP. Hiện tái sử dụng PaymentConfigurationException khi thiếu cấu
 *   hình email.
 *
 * Cohesion - Functional. Chuyển EmailMessage thành một lần gửi qua SMTP và kiểm tra phản hồi chấp
 * nhận.
 */
export class SmtpEmailSender implements EmailSender {
  async send(message: EmailMessage) {
    if (!process.env.SMTP_HOST || !process.env.SMTP_FROM) throw new PaymentConfigurationException();
    const transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT ?? 587), secure: process.env.SMTP_SECURE === 'true',
      ...(process.env.SMTP_USER ? { auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } } : {}),
      requireTLS: process.env.NODE_ENV === 'production', connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 20000,
    });
    const result = await transport.sendMail({ from: process.env.SMTP_FROM, ...message });
    if (result.rejected?.length || !result.accepted?.length) throw new Error('EMAIL_REJECTED');
  }
}
