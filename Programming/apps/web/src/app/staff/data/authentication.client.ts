import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { isUnauthorized } from '../../core/http-error';
import { StaffUser } from '../../core/models';

/**
 * Proxy phía client của AuthenticationController (UC22 Log In, UC23 Change Password, đặt lại mật khẩu)
 * và giữ người dùng nhân viên hiện tại.
 *
 * Lab 11 - Cohesion Communicational: mọi operation xoay quanh danh tính/phiên nhân viên.
 * Lab 11 - Coupling Data: email/mật khẩu/token; màn hình đọc `user` chỉ-đọc.
 */
@Injectable({ providedIn: 'root' })
export class AuthenticationClient {
  private readonly http = inject(HttpClient);
  private readonly state = signal<StaffUser | null>(null);
  private checked: Promise<StaffUser | null> | undefined;
  readonly user = this.state.asReadonly();
  readonly role = computed(() => this.state()?.roleName ?? null);

  /** Đọc phiên hiện tại (một lần), trả null nếu chưa đăng nhập. Lỗi mạng/máy chủ được ném ra: khi đó chưa biết phiên còn hay hết. */
  currentUser(): Promise<StaffUser | null> {
    this.checked ??= firstValueFrom(this.http.get<StaffUser>('/api/staff/me'))
      .then(user => { this.state.set(user); return user; })
      .catch(error => {
        this.state.set(null);
        if (isUnauthorized(error)) return null;
        this.checked = undefined;
        throw error;
      });
    return this.checked;
  }

  async authenticate(email: string, password: string): Promise<StaffUser> {
    const user = await firstValueFrom(this.http.post<StaffUser>('/api/staff/login', { email, password }));
    this.state.set(user);
    this.checked = Promise.resolve(user);
    return user;
  }

  async logout(): Promise<void> {
    try { await firstValueFrom(this.http.post('/api/staff/logout', {})); }
    finally { this.forget(); }
  }

  /** Đổi mật khẩu thành công thì mọi phiên bị thu hồi – phải đăng nhập lại. */
  async changePassword(oldPassword: string, newPassword: string): Promise<void> {
    await firstValueFrom(this.http.post('/api/staff/change-password', { oldPassword, newPassword }));
    this.forget();
  }

  async resetPassword(token: string, newPassword: string): Promise<void> {
    await firstValueFrom(this.http.post('/api/staff/reset-password', { token, newPassword }));
  }

  /** Gọi khi máy chủ trả 401 (phiên hết hạn). */
  forget() { this.state.set(null); this.checked = Promise.resolve(null); }
}
