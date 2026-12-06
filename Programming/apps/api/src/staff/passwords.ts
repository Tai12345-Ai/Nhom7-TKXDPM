import { Injectable } from '@nestjs/common';
import { InvalidInputException } from '../exceptions/aims.exceptions';
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
const derive = promisify(scrypt);
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. AuthenticationController và UserAccountController đưa mật khẩu, kèm hash đã lưu khi verify.
 * - External. Dùng scrypt, randomBytes, timingSafeEqual và promisify của Node.js.
 *
 * Cohesion - Functional. Băm và xác minh theo định dạng scrypt có salt do cùng lớp sở hữu.
 */
@Injectable()
export class Passwords {
  async hash(password: string) {
    // Implementation policy: 12-128 characters. Never apply this course's sample name/address rules.
    if (typeof password !== 'string' || password.length < 12 || password.length > 128 || !password.trim()) throw new InvalidInputException('Mật khẩu cần từ 12 đến 128 ký tự.');
    const salt = randomBytes(16).toString('hex');
    const key = await derive(password, salt, 64) as Buffer;
    return `scrypt$${salt}$${key.toString('hex')}`;
  }
  async verify(password: string, encoded: string) {
    if (typeof password !== 'string' || password.length > 128 || typeof encoded !== 'string') return false;
    const [algorithm, salt, hash, extra] = encoded.split('$');
    if (algorithm !== 'scrypt' || extra !== undefined || !/^[a-f0-9]{32}$/.test(salt ?? '') || !/^[a-f0-9]{128}$/.test(hash ?? '')) return false;
    const actual = await derive(password, salt, 64) as Buffer;
    return timingSafeEqual(actual, Buffer.from(hash, 'hex'));
  }
}
