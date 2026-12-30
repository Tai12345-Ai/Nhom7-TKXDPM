import { Component, inject, output, signal, viewChild } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RoleName, UserAccount } from '../../core/models';
import { NoticeService } from '../../core/notice.service';
import { Modal } from '../../ui/modal';
import { showError } from '../../ui/form-helpers';
import { UserAccountClient } from '../data/user-account.client';
import { StaffErrors } from '../staff-access';

export const ROLE_OPTIONS: { value: RoleName; label: string; hint: string }[] = [
  { value: 'PRODUCT_MANAGER', label: 'Quản lý sản phẩm', hint: 'Quản lý sản phẩm, tồn kho, duyệt/từ chối đơn hàng.' },
  { value: 'ADMIN', label: 'Quản trị viên', hint: 'Quản lý tài khoản nhân viên, vai trò và đặt lại mật khẩu.' },
];

/**
 * UserFormDialog (UC19 Manage User Accounts): submitUser – tạo tài khoản mới hoặc đổi email.
 * Đổi email là hành động nhạy cảm: được ghi nhật ký và gửi thông báo tới cả email cũ và mới (OTH-04).
 * Quản trị viên không bao giờ xem được mật khẩu của người khác.
 *
 * Lab 11 - Cohesion Functional; Coupling Data (email, password, roleName → UserAccountClient).
 */
@Component({
  selector: 'aims-user-form',
  imports: [Modal, ReactiveFormsModule],
  template: `
    <aims-modal [heading]="account() ? 'Đổi email tài khoản #' + account()!.userId : 'Tạo tài khoản nhân viên'" eyebrow="TÀI KHOẢN" size="sm" [dirty]="form.dirty">
      <form id="user-form" class="form" [formGroup]="form" (ngSubmit)="submitUser()" novalidate>
        <div class="field">
          <label for="uf-email">Email <span class="req">*</span></label>
          <input id="uf-email" type="email" formControlName="email" autocomplete="off">
          @if (invalid('email')) { <p class="field-error">Nhập email hợp lệ.</p> }
          @if (account()) { <p class="caption">Phiên đăng nhập hiện tại của người này sẽ bị thu hồi; email cũ và mới đều nhận thông báo.</p> }
        </div>
        @if (!account()) {
          <div class="field">
            <label for="uf-password">Mật khẩu ban đầu <span class="req">*</span></label>
            <input id="uf-password" type="password" formControlName="password" autocomplete="new-password" maxlength="128">
            <p class="caption">12–128 ký tự. Hãy giao riêng cho nhân viên; hệ thống bắt đổi mật khẩu ở lần đăng nhập đầu.</p>
            @if (invalid('password')) { <p class="field-error">Mật khẩu cần ít nhất 12 ký tự.</p> }
          </div>
          <fieldset class="field">
            <legend>Vai trò <span class="req">*</span></legend>
            @for (r of roles; track r.value) {
              <label class="radio-card"><input type="radio" formControlName="roleName" [value]="r.value">
                <span><strong>{{ r.label }}</strong><br><span class="caption">{{ r.hint }}</span></span></label>
            }
          </fieldset>
        }
      </form>
      <div modal-actions>
        <button type="button" class="btn btn--ghost" (click)="modal().requestClose()">Hủy</button>
        <button type="submit" form="user-form" class="btn btn--primary" [disabled]="busy()">{{ account() ? 'Lưu email' : 'Tạo tài khoản' }}</button>
      </div>
    </aims-modal>`,
})
export class UserFormDialog {
  readonly saved = output<void>();
  protected readonly modal = viewChild.required(Modal);
  private readonly accounts = inject(UserAccountClient);
  private readonly errors = inject(StaffErrors);
  private readonly notices = inject(NoticeService);
  protected readonly roles = ROLE_OPTIONS;
  protected readonly account = signal<UserAccount | null>(null);
  protected readonly busy = signal(false);
  protected readonly form = inject(FormBuilder).nonNullable.group({
    email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
    password: ['', [Validators.required, Validators.minLength(12), Validators.maxLength(128)]],
    roleName: ['PRODUCT_MANAGER' as RoleName, Validators.required],
  });

  open(account?: UserAccount) {
    this.account.set(account ?? null);
    this.form.reset({ email: account?.email ?? '', password: '', roleName: account?.roleName ?? 'PRODUCT_MANAGER' });
    if (account) this.form.controls.password.disable(); else this.form.controls.password.enable();
    this.modal().open();
  }

  protected invalid(name: 'email' | 'password') { return showError(this.form.controls[name]); }

  async submitUser() {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy()) return;
    this.busy.set(true);
    try {
      const { email, password, roleName } = this.form.getRawValue();
      const account = this.account();
      if (account) await this.accounts.updateUserEmail(account.userId, email.trim());
      else await this.accounts.createAccount(email.trim(), password, roleName);
      this.notices.success(account ? 'Đã cập nhật email.' : `Đã tạo tài khoản ${email}.`);
      this.modal().close();
      this.saved.emit();
    } catch (error) {
      this.errors.handle(error);
    } finally {
      this.busy.set(false);
    }
  }
}

/**
 * RoleAssignmentDialog (UC20 Manage User Roles): submitRole. Hệ thống luôn giữ ít nhất một Quản trị viên hoạt động.
 * Lab 11 - Cohesion Functional; Coupling Data (userId, roleName).
 */
@Component({
  selector: 'aims-role-assignment',
  imports: [Modal, ReactiveFormsModule],
  template: `
    <aims-modal heading="Phân vai trò" [eyebrow]="account()?.email ?? ''" size="sm" [dirty]="form.dirty">
      <form id="role-form" class="form" [formGroup]="form" (ngSubmit)="submitRole()">
        @for (r of roles; track r.value) {
          <label class="radio-card"><input type="radio" formControlName="roleName" [value]="r.value">
            <span><strong>{{ r.label }}</strong><br><span class="caption">{{ r.hint }}</span></span></label>
        }
        <p class="caption">Người dùng sẽ bị đăng xuất để áp dụng quyền mới.</p>
      </form>
      <div modal-actions>
        <button type="button" class="btn btn--ghost" (click)="modal().requestClose()">Hủy</button>
        <button type="submit" form="role-form" class="btn btn--primary" [disabled]="busy()">Lưu vai trò</button>
      </div>
    </aims-modal>`,
})
export class RoleAssignmentDialog {
  readonly saved = output<void>();
  protected readonly modal = viewChild.required(Modal);
  private readonly accounts = inject(UserAccountClient);
  private readonly errors = inject(StaffErrors);
  private readonly notices = inject(NoticeService);
  protected readonly roles = ROLE_OPTIONS;
  protected readonly account = signal<UserAccount | null>(null);
  protected readonly busy = signal(false);
  protected readonly form = inject(FormBuilder).nonNullable.group({ roleName: ['PRODUCT_MANAGER' as RoleName] });

  open(account: UserAccount) {
    this.account.set(account);
    this.form.reset({ roleName: account.roleName });
    this.modal().open();
  }

  async submitRole() {
    const account = this.account();
    if (!account || this.busy()) return;
    const roleName = this.form.getRawValue().roleName;
    if (roleName === account.roleName) { this.modal().close(); return; }
    this.busy.set(true);
    try {
      await this.accounts.assignRole(account.userId, roleName);
      this.notices.success(`Đã đổi vai trò của ${account.email}.`);
      this.modal().close();
      this.saved.emit();
    } catch (error) {
      this.errors.handle(error);
    } finally {
      this.busy.set(false);
    }
  }
}
