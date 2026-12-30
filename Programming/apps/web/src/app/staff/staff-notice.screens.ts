import { Component, ElementRef, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { errorMessage } from '../core/http-error';
import { NoticeService } from '../core/notice.service';
import { focusFirstInvalid, showError } from '../ui/form-helpers';
import { AuthenticationClient } from './data/authentication.client';

/**
 * TemporaryPasswordScreen (UC19/UC23): tài khoản do Quản trị viên tạo phải đổi mật khẩu ban đầu trước khi làm việc,
 * vì Quản trị viên biết mật khẩu đó. Máy chủ từ chối mọi chức năng khác cho tới khi đổi xong.
 * Lab 11 - Cohesion Functional; Coupling Data (oldPassword, newPassword).
 */
@Component({
  selector: 'aims-temporary-password',
  imports: [ReactiveFormsModule],
  template: `
    <div class="auth-page">
      <form class="card auth-card form" [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <h1>Đổi mật khẩu ban đầu</h1>
        <p class="muted">Đây là lần đăng nhập đầu tiên. Hãy đặt mật khẩu của riêng bạn trước khi sử dụng hệ thống.</p>
        <div class="field">
          <label for="tp-old">Mật khẩu ban đầu</label>
          <input id="tp-old" type="password" formControlName="oldPassword" autocomplete="current-password">
          @if (invalid('oldPassword')) { <p class="field-error">Nhập mật khẩu được cấp.</p> }
        </div>
        <div class="field">
          <label for="tp-new">Mật khẩu mới</label>
          <input id="tp-new" type="password" formControlName="newPassword" autocomplete="new-password" maxlength="128">
          <p class="caption">Từ 12 đến 128 ký tự, khác mật khẩu ban đầu.</p>
          @if (invalid('newPassword')) { <p class="field-error">Mật khẩu mới cần ít nhất 12 ký tự.</p> }
        </div>
        <div class="field">
          <label for="tp-confirm">Nhập lại mật khẩu mới</label>
          <input id="tp-confirm" type="password" formControlName="confirm" autocomplete="new-password">
          @if (mismatch()) { <p class="field-error">Hai mật khẩu mới chưa khớp.</p> }
        </div>
        @if (error()) { <p class="callout callout--danger" role="alert">{{ error() }}</p> }
        <button type="submit" class="btn btn--primary btn--block btn--lg" [disabled]="busy()">{{ busy() ? 'Đang lưu…' : 'Đổi mật khẩu' }}</button>
        <button type="button" class="btn btn--ghost btn--block" (click)="logout()">Đăng xuất</button>
      </form>
    </div>`,
})
export class TemporaryPasswordScreen {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly auth = inject(AuthenticationClient);
  private readonly notices = inject(NoticeService);
  private readonly router = inject(Router);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly form = inject(FormBuilder).nonNullable.group({
    oldPassword: ['', Validators.required],
    newPassword: ['', [Validators.required, Validators.minLength(12), Validators.maxLength(128)]],
    confirm: ['', Validators.required],
  });

  protected invalid(name: 'oldPassword' | 'newPassword') { return showError(this.form.controls[name]); }
  protected mismatch() { const c = this.form.controls.confirm; return (c.touched || c.dirty) && c.value !== this.form.controls.newPassword.value; }

  async submit() {
    this.form.markAllAsTouched();
    if (this.form.invalid) { focusFirstInvalid(this.host); return; }
    if (this.mismatch() || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const { oldPassword, newPassword } = this.form.getRawValue();
      await this.auth.changePassword(oldPassword, newPassword);
      this.notices.success('Đã đổi mật khẩu. Vui lòng đăng nhập lại bằng mật khẩu mới.');
      void this.router.navigate(['/staff/login']);
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }

  async logout() { await this.auth.logout().catch(() => undefined); void this.router.navigate(['/staff/login']); }
}

/**
 * StaffUnavailableScreen: máy chủ không trả lời nên chưa biết phiên còn hay hết; không bắt nhân viên đăng nhập lại.
 * Lab 11 - Cohesion Functional; Coupling Data (returnUrl).
 */
@Component({
  selector: 'aims-staff-unavailable',
  imports: [RouterLink],
  template: `
    <div class="auth-page">
      <section class="card auth-card" role="alert">
        <h1>Chưa kết nối được máy chủ</h1>
        <p class="muted">Bạn không bị đăng xuất. Kiểm tra mạng hoặc chờ máy chủ chạy lại rồi bấm thử lại.</p>
        <a class="btn btn--primary btn--block" [routerLink]="path">Thử lại</a>
      </section>
    </div>`,
})
export class StaffUnavailableScreen {
  private readonly returnUrl = inject(ActivatedRoute).snapshot.queryParamMap.get('returnUrl') ?? '';
  protected readonly path = inject(Router).parseUrl(this.returnUrl.startsWith('/staff/') ? this.returnUrl : '/staff');
}
