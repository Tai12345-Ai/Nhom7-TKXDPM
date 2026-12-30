import { Injectable, inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { errorMessage, isUnauthorized } from '../core/http-error';
import { RoleName } from '../core/models';
import { NoticeService } from '../core/notice.service';
import { AuthenticationClient } from './data/authentication.client';

/** Trang mặc định theo vai trò – least privilege: mỗi vai trò chỉ thấy chức năng của mình (OTH-01). */
export const ROLE_HOME: Record<RoleName, string> = { PRODUCT_MANAGER: '/staff/orders', ADMIN: '/staff/accounts' };

/**
 * Chặn route theo vai trò. Máy chủ vẫn kiểm tra lại quyền ở mọi API; guard chỉ để giao diện không
 * hiển thị chức năng ngoài quyền.
 * Lab 11 - Coupling Data: nhận tên vai trò (dữ liệu), không rẽ nhánh theo màn hình.
 */
export function requireRole(role: RoleName): CanActivateFn {
  return async (_route, state) => {
    const auth = inject(AuthenticationClient), router = inject(Router);
    const user = await auth.currentUser().catch(() => undefined);
    if (user === undefined) return router.createUrlTree(['/staff/unavailable'], { queryParams: { returnUrl: state.url } });
    if (!user) return router.createUrlTree(['/staff/login'], { queryParams: { returnUrl: state.url } });
    if (user.mustChangePassword) return router.parseUrl('/staff/change-password');
    return user.roleName === role ? true : router.parseUrl(ROLE_HOME[user.roleName]);
  };
}

/** /staff → trang chủ theo vai trò, hoặc trang đăng nhập. */
export const staffHome: CanActivateFn = async () => {
  const auth = inject(AuthenticationClient), router = inject(Router);
  const user = await auth.currentUser().catch(() => undefined);
  if (user === undefined) return router.parseUrl('/staff/unavailable');
  return router.parseUrl(user ? ROLE_HOME[user.roleName] : '/staff/login');
};

/**
 * Xử lý lỗi chung cho màn hình nhân viên: hết phiên → về trang đăng nhập; lỗi khác → thông báo.
 * Lab 11 - Cohesion Functional; tránh lặp cùng một đoạn try/catch ở từng màn hình (DRY).
 */
@Injectable({ providedIn: 'root' })
export class StaffErrors {
  private readonly auth = inject(AuthenticationClient);
  private readonly router = inject(Router);
  private readonly notices = inject(NoticeService);

  handle(error: unknown): string {
    const text = errorMessage(error);
    if (isUnauthorized(error)) {
      this.auth.forget();
      void this.router.navigate(['/staff/login'], { queryParams: { returnUrl: this.router.url } });
    }
    this.notices.error(text);
    return text;
  }
}
