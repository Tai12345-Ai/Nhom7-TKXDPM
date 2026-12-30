import { Component, inject, signal, viewChild } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { errorMessage } from '../core/http-error';
import { NoticeService } from '../core/notice.service';
import { Modal } from '../ui/modal';
import { showError } from '../ui/form-helpers';
import { AuthenticationClient } from './data/authentication.client';

/**
 * ChangePasswordDialog (UC23 Change Password): submitNewPassword. Mật khẩu mới 12–128 ký tự; sau khi đổi,
 * mọi phiên bị thu hồi nên người dùng đăng nhập lại.
 * Lab 11 - Cohesion Functional; Coupling Data (oldPassword, newPassword).
 */
@Component({
  selector: 'aims-change-password',
  imports: [Modal, ReactiveFormsModule],
  template: `
    <aims-modal heading="Đổi mật khẩu" eyebrow="TÀI KHOẢN" size="sm" [dirty]="form.dirty" (closed)="reset()">
      <form id="change-password-form" class="form" [formGroup]="form" (ngSubmit)="submitNewPassword()" novalidate>
        <div class="field">
          <label for="cp-old">Mật khẩu hiện tại <span class="req">*</span></label>
          <input id="cp-old" type="password" formControlName="oldPassword" autocomplete="current-password">
          @if (invalid('oldPassword')) { <p class="field-error">Nhập mật khẩu hiện tại.</p> }
        </div>
        <div class="field">
          <label for="cp-new">Mật khẩu mới <span class="req">*</span></label>
          <input id="cp-new" type="password" formControlName="newPassword" autocomplete="new-password" maxlength="128">
          <p class="caption">Từ 12 đến 128 ký tự.</p>
          @if (invalid('newPassword')) { <p class="field-error">Mật khẩu mới cần ít nhất 12 ký tự.</p> }
        </div>
        <div class="field">
          <label for="cp-confirm">Nhập lại mật khẩu mới <span class="req">*</span></label>
          <input id="cp-confirm" type="password" formControlName="confirm" autocomplete="new-password">
          @if (mismatch()) { <p class="field-error">Hai mật khẩu mới chưa khớp.</p> }
        </div>
        @if (error()) { <p class="callout callout--danger" role="alert">{{ error() }}</p> }
      </form>
      <div modal-actions>
        <button type="button" class="btn btn--ghost" (click)="modal().requestClose()">Hủy</button>
        <button type="submit" form="change-password-form" class="btn btn--primary" [disabled]="busy()">{{ busy() ? 'Đang lưu…' : 'Đổi mật khẩu' }}</button>
      </div>
    </aims-modal>`,
})
export class ChangePasswordDialog {
  protected readonly modal = viewChild.required(Modal);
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

  open() { this.reset(); this.modal().open(); }
  protected invalid(name: 'oldPassword' | 'newPassword') { return showError(this.form.controls[name]); }
  protected mismatch() { const c = this.form.controls.confirm; return (c.touched || c.dirty) && c.value !== this.form.controls.newPassword.value; }
  protected reset() { this.form.reset(); this.error.set(''); }

  async submitNewPassword() {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.mismatch() || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const { oldPassword, newPassword } = this.form.getRawValue();
      await this.auth.changePassword(oldPassword, newPassword);
      this.modal().close();
      this.notices.success('Đã đổi mật khẩu. Vui lòng đăng nhập lại bằng mật khẩu mới.');
      void this.router.navigate(['/staff/login']);
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }
}
