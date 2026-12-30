import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { AccountStatus, AuditEntry, Page, RoleName, UserAccount } from '../../core/models';

export interface AccountPage extends Page<UserAccount> { total: number; counts: Record<AccountStatus, number> }

/**
 * Proxy phía client của UserAccountController (UC19 Manage Accounts, UC20 Manage Roles, UC21 Trigger Password Reset).
 * Các thao tác thiết kế block/unblock/deactivate/assignRole/updateUserEmail được biểu diễn bằng các hàm
 * riêng ở đây (tên rõ nghĩa cho màn hình) và cùng gửi một bản vá PATCH tới máy chủ (ghi chú D6, PHASE2).
 */
@Injectable({ providedIn: 'root' })
export class UserAccountClient {
  private readonly http = inject(HttpClient);
  listAccounts(page = 1) { return firstValueFrom(this.http.get<AccountPage>('/api/admin/accounts', { params: { page } })); }
  /** Nhật ký thao tác nhạy cảm, mới nhất trước (OTH-05). */
  listAuditLog(page = 1) { return firstValueFrom(this.http.get<Page<AuditEntry>>('/api/admin/audit-log', { params: { page } })); }
  createAccount(email: string, password: string, roleName: RoleName) {
    return firstValueFrom(this.http.post<UserAccount>('/api/admin/accounts', { email, password, roleName }));
  }
  updateUserEmail(userId: number, email: string) { return this.patch(userId, { email }); }
  assignRole(userId: number, roleName: RoleName) { return this.patch(userId, { roleName }); }
  blockAccount(userId: number) { return this.setStatus(userId, 'BLOCKED'); }
  unblockAccount(userId: number) { return this.setStatus(userId, 'ACTIVE'); }
  deactivateAccount(userId: number) { return this.setStatus(userId, 'DEACTIVATED'); }
  triggerPasswordReset(userId: number) { return firstValueFrom(this.http.post<{ queued: boolean }>(`/api/admin/accounts/${userId}/reset-password`, {})); }

  private setStatus(userId: number, status: AccountStatus) { return this.patch(userId, { status }); }
  private patch(userId: number, body: Partial<Pick<UserAccount, 'email' | 'roleName' | 'status'>>) {
    return firstValueFrom(this.http.patch<UserAccount>(`/api/admin/accounts/${userId}`, body));
  }
}
