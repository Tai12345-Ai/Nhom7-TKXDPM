import { Component, ElementRef, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { errorMessage } from '../core/http-error';
import { NoticeService } from '../core/notice.service';
import { focusFirstInvalid, showError } from '../ui/form-helpers';
import { AuthenticationClient } from './data/authentication.client';
import { ROLE_HOME } from './staff-access';

/**
 * LoginScreen (UC22 Log In): submitCredentials. Sai nhiều lần sẽ bị khóa tạm thời (máy chủ quyết định).
 * Lab 11 - Cohesion Functional; Coupling Data (email, password → AuthenticationClient.authenticate).
 */
@Component({
  selector: 'aims-login',
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <div class="auth-page">
      <form class="card auth-card form" [formGroup]="form" (ngSubmit)="submitCredentials()" novalidate>
        <a routerLink="/" class="brand"><span class="brand__mark" aria-hidden="true"><i></i><i></i><i></i></span><span class="brand__text"><strong>AIMS</strong><small>Khu vực nhân viên</small></span></a>
        <h1>Đăng nhập</h1>
        <p class="muted">Dành cho Quản lý sản phẩm và Quản trị viên. Khách hàng mua hàng không cần đăng nhập.</p>
        <div class="field">
          <label for="login-email">Email</label>
          <input id="login-email" type="email" formControlName="email" autocomplete="username" spellcheck="false" placeholder="ten@aims.vn"
                 [attr.aria-invalid]="invalid('email')" aria-describedby="login-email-err">
          @if (invalid('email')) { <p class="field-error" id="login-email-err">Nhập email đúng dạng, ví dụ ten@aims.vn.</p> }
        </div>
        <div class="field">
          <label for="login-password">Mật khẩu</label>
          <input id="login-password" type="password" formControlName="password" autocomplete="current-password"
                 [attr.aria-invalid]="invalid('password')" aria-describedby="login-password-err">
          @if (invalid('password')) { <p class="field-error" id="login-password-err">Nhập mật khẩu.</p> }
        </div>
        @if (error()) { <p class="callout callout--danger" role="alert">{{ error() }}</p> }
        <button type="submit" class="btn btn--primary btn--block btn--lg" [disabled]="busy()">{{ busy() ? 'Đang đăng nhập…' : 'Đăng nhập' }}</button>
        <p class="caption">Quên mật khẩu? Liên hệ Quản trị viên để nhận liên kết đặt lại qua email.</p>
      </form>
    </div>`,
})
export class LoginScreen {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly auth = inject(AuthenticationClient);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly notices = inject(NoticeService);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly form = inject(FormBuilder).nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required],
  });

  constructor() {
    // Đã đăng nhập thì vào thẳng trang làm việc.
    void this.auth.currentUser().then(user => { if (user) void this.router.navigateByUrl(ROLE_HOME[user.roleName]); }).catch(() => undefined);
  }

  protected invalid(name: 'email' | 'password') { return showError(this.form.controls[name]); }

  async submitCredentials() {
    this.form.markAllAsTouched();
    if (this.form.invalid) { focusFirstInvalid(this.host); return; }
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const { email, password } = this.form.getRawValue();
      const user = await this.auth.authenticate(email, password);
      this.notices.success(`Xin chào ${user.email}`);
      const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
      await this.router.navigateByUrl(returnUrl?.startsWith('/staff/') ? returnUrl : ROLE_HOME[user.roleName]);
    } catch (error) {
      this.error.set(errorMessage(error));
      this.form.controls.password.reset();
    } finally {
      this.busy.set(false);
    }
  }
}

/**
 * Màn hình đặt lại mật khẩu từ liên kết một lần trong email (kết quả của UC21 Trigger Password Reset).
 * Lab 11 - Cohesion Functional; Coupling Data (token, newPassword).
 */
@Component({
  selector: 'aims-reset-password',
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <div class="auth-page">
      <form class="card auth-card form" [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <h1>Đặt lại mật khẩu</h1>
        @if (done()) {
          <p class="callout callout--success">Đã đặt mật khẩu mới. Bạn có thể đăng nhập ngay.</p>
          <a routerLink="/staff/login" class="btn btn--primary btn--block">Đến trang đăng nhập</a>
        } @else if (!token) {
          <p class="callout callout--danger">Liên kết không hợp lệ hoặc thiếu mã. Hãy yêu cầu Quản trị viên gửi lại.</p>
        } @else {
          <p class="muted">Liên kết chỉ dùng được một lần.</p>
          <div class="field">
            <label for="rp-new">Mật khẩu mới</label>
            <input id="rp-new" type="password" formControlName="newPassword" autocomplete="new-password" maxlength="128"
                   [attr.aria-invalid]="invalid()" aria-describedby="rp-new-err">
            <p class="caption">Từ 12 đến 128 ký tự.</p>
            @if (invalid()) { <p class="field-error" id="rp-new-err">Mật khẩu cần ít nhất 12 ký tự.</p> }
          </div>
          @if (error()) { <p class="callout callout--danger" role="alert">{{ error() }}</p> }
          <button type="submit" class="btn btn--primary btn--block" [disabled]="busy()">Lưu mật khẩu mới</button>
        }
      </form>
    </div>`,
})
export class ResetPasswordScreen {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly auth = inject(AuthenticationClient);
  protected readonly token = inject(ActivatedRoute).snapshot.queryParamMap.get('token') ?? '';
  protected readonly busy = signal(false);
  protected readonly done = signal(false);
  protected readonly error = signal('');
  protected readonly form = inject(FormBuilder).nonNullable.group({
    newPassword: ['', [Validators.required, Validators.minLength(12), Validators.maxLength(128)]],
  });

  protected invalid() { return showError(this.form.controls.newPassword); }

  async submit() {
    this.form.markAllAsTouched();
    if (this.form.invalid) { focusFirstInvalid(this.host); return; }
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await this.auth.resetPassword(this.token, this.form.getRawValue().newPassword);
      this.done.set(true);
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }
}
