import { Component, inject, signal, viewChild } from '@angular/core';
import { AccountStatus, UserAccount } from '../../core/models';
import { NoticeService } from '../../core/notice.service';
import { Modal } from '../../ui/modal';
import { Pager } from '../../ui/pager';
import { StatusBadge } from '../../ui/status-badge';
import { AuthenticationClient } from '../data/authentication.client';
import { UserAccountClient } from '../data/user-account.client';
import { StaffErrors } from '../staff-access';
import { RoleAssignmentDialog, UserFormDialog } from './user-dialogs';

interface PendingAction { title: string; message: string; confirm: string; danger: boolean; run: () => Promise<unknown>; done: string }

/**
 * UserListScreen (UC19 Manage User Accounts, UC20 Manage Roles, UC21 Trigger Password Reset): requestBlock, …
 * Mọi hành động nhạy cảm đều có bước xác nhận; máy chủ ghi AuditLog và gửi thông báo (OTH-04/05).
 * Quản trị viên không thể tự khóa/ngừng tài khoản của chính mình trên giao diện.
 *
 * Lab 11 - Cohesion Communicational: các thao tác trên cùng danh sách tài khoản.
 * Lab 11 - Coupling Data: userId → UserAccountClient; UserAccount → UserFormDialog/RoleAssignmentDialog.
 */
@Component({
  selector: 'aims-user-list',
  imports: [Modal, Pager, StatusBadge, UserFormDialog, RoleAssignmentDialog],
  template: `
    <header class="page-head page-head--row">
      <div>
        <h1>Tài khoản &amp; vai trò</h1>
        <p class="muted">Tạo tài khoản, đổi email, phân vai trò, khóa/mở khóa và gửi liên kết đặt lại mật khẩu. Mọi thay đổi đều được ghi nhật ký.</p>
      </div>
      <button type="button" class="btn btn--primary" (click)="userForm().open()">+ Tạo tài khoản</button>
    </header>

    <div class="stats">
      <div class="stat"><span>Tổng</span><strong>{{ total() }}</strong></div>
      <div class="stat"><span>Hoạt động</span><strong>{{ counts().ACTIVE }}</strong></div>
      <div class="stat"><span>Bị khóa</span><strong>{{ counts().BLOCKED }}</strong></div>
      <div class="stat"><span>Ngừng hoạt động</span><strong>{{ counts().DEACTIVATED }}</strong></div>
    </div>

    <div class="card">
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Mã</th><th>Email</th><th>Vai trò</th><th>Trạng thái</th><th class="col-actions">Thao tác</th></tr></thead>
          <tbody>
            @if (loading()) { <tr><td colspan="5" class="table__empty">Đang tải…</td></tr> }
            @for (a of accounts(); track a.userId) {
              <tr>
                <td class="mono">#{{ a.userId }}</td>
                <td>{{ a.email }} @if (isSelf(a)) { <span class="tag">Bạn</span> } @if (a.mustChangePassword) { <span class="tag">Chưa đổi mật khẩu ban đầu</span> }</td>
                <td><aims-status [status]="a.roleName" /></td>
                <td><aims-status [status]="a.status" scope="ACCOUNT" /></td>
                <td class="col-actions">
                  <button type="button" class="btn btn--ghost btn--sm" (click)="userForm().open(a)">Đổi email</button>
                  <button type="button" class="btn btn--ghost btn--sm" (click)="roleDialog().open(a)" [disabled]="isSelf(a)">Vai trò</button>
                  @if (a.status === 'ACTIVE') {
                    <button type="button" class="btn btn--ghost btn--sm" (click)="requestPasswordReset(a)">Đặt lại MK</button>
                    <span class="col-actions__sep" aria-hidden="true"></span>
                    <button type="button" class="btn btn--ghost btn--sm text-danger" (click)="requestBlock(a)" [disabled]="isSelf(a)">Khóa</button>
                    <button type="button" class="btn btn--ghost btn--sm" (click)="requestDeactivate(a)" [disabled]="isSelf(a)">Ngừng</button>
                  } @else {
                    <button type="button" class="btn btn--secondary btn--sm" (click)="requestUnblock(a)">{{ a.status === 'BLOCKED' ? 'Mở khóa' : 'Kích hoạt lại' }}</button>
                  }
                </td>
              </tr>
            } @empty {
              @if (!loading()) { <tr><td colspan="5" class="table__empty">Chưa có tài khoản.</td></tr> }
            }
          </tbody>
        </table>
      </div>
      <aims-pager [page]="page()" [total]="total()" [pageSize]="pageSize" [busy]="loading()" unit="tài khoản" (go)="goTo($event)" />
    </div>

    <aims-user-form (saved)="load()" />
    <aims-role-assignment (saved)="load()" />
    <aims-modal [heading]="pending()?.title ?? ''" eyebrow="XÁC NHẬN" size="sm">
      <p>{{ pending()?.message }}</p>
      <div modal-actions>
        <button type="button" class="btn btn--ghost" (click)="confirmDialog().close()">Hủy</button>
        <button type="button" class="btn" [class.btn--danger]="pending()?.danger" [class.btn--primary]="!pending()?.danger"
                [disabled]="busy()" (click)="runPending()">{{ pending()?.confirm }}</button>
      </div>
    </aims-modal>`,
})
export class UserListScreen {
  private readonly client = inject(UserAccountClient);
  private readonly auth = inject(AuthenticationClient);
  private readonly errors = inject(StaffErrors);
  private readonly notices = inject(NoticeService);
  protected readonly userForm = viewChild.required(UserFormDialog);
  protected readonly roleDialog = viewChild.required(RoleAssignmentDialog);
  protected readonly confirmDialog = viewChild.required(Modal);
  protected readonly accounts = signal<UserAccount[]>([]);
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly pending = signal<PendingAction | null>(null);
  protected readonly pageSize = 50;
  protected readonly page = signal(1);
  protected readonly total = signal(0);
  protected readonly counts = signal<Record<AccountStatus, number>>({ ACTIVE: 0, BLOCKED: 0, DEACTIVATED: 0 });

  constructor() { void this.load(); }

  protected isSelf(account: UserAccount) { return account.userId === this.auth.user()?.userId; }

  async load() {
    this.loading.set(true);
    try {
      const result = await this.client.listAccounts(this.page());
      this.accounts.set(result.items);
      this.total.set(result.total);
      this.counts.set(result.counts);
    }
    catch (error) { this.errors.handle(error); }
    finally { this.loading.set(false); }
  }

  goTo(page: number) { this.page.set(page); void this.load(); }

  requestBlock(a: UserAccount) {
    this.ask({ title: 'Khóa tài khoản?', message: `${a.email} sẽ bị đăng xuất và không thể đăng nhập cho tới khi được mở khóa.`, confirm: 'Khóa tài khoản', danger: true,
      run: () => this.client.blockAccount(a.userId), done: `Đã khóa ${a.email}.` });
  }
  requestUnblock(a: UserAccount) {
    this.ask({ title: a.status === 'BLOCKED' ? 'Mở khóa tài khoản?' : 'Kích hoạt lại tài khoản?', message: `${a.email} sẽ đăng nhập lại được.`, confirm: 'Xác nhận', danger: false,
      run: () => this.client.unblockAccount(a.userId), done: `Đã kích hoạt ${a.email}.` });
  }
  requestDeactivate(a: UserAccount) {
    this.ask({ title: 'Ngừng hoạt động tài khoản?', message: `Dùng khi nhân viên nghỉ việc. ${a.email} sẽ bị đăng xuất và không thể đăng nhập.`, confirm: 'Ngừng hoạt động', danger: true,
      run: () => this.client.deactivateAccount(a.userId), done: `Đã ngừng hoạt động ${a.email}.` });
  }
  requestPasswordReset(a: UserAccount) {
    this.ask({ title: 'Gửi liên kết đặt lại mật khẩu?', message: `Một liên kết dùng một lần sẽ được gửi tới ${a.email}. Liên kết cũ (nếu có) bị vô hiệu. Bạn không xem được mật khẩu.`,
      confirm: 'Gửi liên kết', danger: false, run: () => this.client.triggerPasswordReset(a.userId), done: `Đã xếp lịch gửi email đặt lại mật khẩu tới ${a.email}.` });
  }

  async runPending() {
    const action = this.pending();
    if (!action || this.busy()) return;
    this.busy.set(true);
    try {
      await action.run();
      this.notices.success(action.done);
      this.confirmDialog().close();
      await this.load();
    } catch (error) {
      this.errors.handle(error);
    } finally {
      this.busy.set(false);
    }
  }

  private ask(action: PendingAction) { this.pending.set(action); this.confirmDialog().open(); }
}
