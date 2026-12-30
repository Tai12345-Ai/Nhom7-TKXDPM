import { Request } from 'express';
import { Queryable } from '../infrastructure/database';
import { AuthorizationException } from '../exceptions/aims.exceptions';

export type StaffRole = 'ADMIN' | 'PRODUCT_MANAGER';
export interface StaffUser { userId: number; roleName: string; email: string; mustChangePassword?: boolean }
export type StaffRequest = Request & { staff: StaffUser };

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling - Data. requireRole nhận người dùng đã xác thực và role yêu cầu; requireActiveRole nhận
 * client transaction, userId và role. Trước đây ProductManager, OrderReview và Administrator mỗi
 * lớp tự viết một bản authorize (cùng câu SQL khóa UserAccount) — nay dùng chung.
 *
 * Cohesion - Functional. Phân quyền theo role (Q11: mỗi tài khoản một role).
 */
export function requireRole(user: Pick<StaffUser, 'roleName'> | undefined, role: StaffRole) {
  if (!user || user.roleName !== role) throw new AuthorizationException('Không có quyền thực hiện thao tác.');
}

const ACTIVE_ROLE_SQL = 'SELECT u."userId",u."status",r."roleName" FROM "UserAccount" u JOIN "Role" r USING ("roleId") WHERE u."userId"=$1';
/** Re-checks role and ACTIVE status inside the transaction and locks the actor row (serializes per actor). */
/**
 * Lab 12 - SOLID · LSP-02 · PIC: Vũ Tuấn Minh, Ngô Vũ Minh
 * [LSP-02] Hàm cần client của transaction đang mở (FOR UPDATE để tuần tự hóa thao tác của actor) nhưng
 *   kiểu Queryable cũng nhận Database; khi đó khóa nhả ngay và quota/invariant không còn được bảo vệ.
 *   Các call site hiện tại đều đúng. → Cải tiến: đổi tham số thành TransactionContext.
 */
export async function requireActiveRole(client: Queryable, userId: number, role: StaffRole) {
  checkActive((await client.query(ACTIVE_ROLE_SQL + ' FOR UPDATE OF u', [userId])).rows[0], role);
}
/** Cùng kiểm tra nhưng không khóa dòng tài khoản: màn hình chỉ xem không phải chờ thao tác khác của cùng người. */
export async function requireActiveRoleForRead(client: Queryable, userId: number, role: StaffRole) {
  checkActive((await client.query(ACTIVE_ROLE_SQL, [userId])).rows[0], role);
}
function checkActive(row: any, role: StaffRole) {
  if (!row || row.status !== 'ACTIVE') throw new AuthorizationException('Tài khoản không còn hoạt động.');
  requireRole(row, role);
}
