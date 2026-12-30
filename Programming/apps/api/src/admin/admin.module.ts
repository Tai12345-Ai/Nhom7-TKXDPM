import { Body, Controller, Get, Inject, Injectable, Module, OnModuleInit, Param, ParseIntPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { IsEmail, IsIn, IsString, Length } from 'class-validator';
import { INotificationService, NOTIFICATION_SERVICE } from '../notifications/notification.service';
import { emailMessageId, NotificationsModule } from '../notifications/notifications.module';
import { OutboxDispatcher } from '../notifications/outbox';
import { StaffModule } from '../staff/staff.module';
import { StaffGuard } from '../staff/authentication.controller';
import { StaffRequest } from '../staff/staff-authorization';
import { AccountPatch, UserAccountController } from './user-account.controller';
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. UserAccountApi chuyển đủ ba trường cho UserAccountController.create.
 * - External. Dùng các decorator của class-validator.
 *
 * Cohesion - Functional. Ràng buộc email, mật khẩu và vai trò của dữ liệu tạo tài khoản.
 */
class CreateAccount { @IsEmail() email!: string; @IsString() @Length(12, 128) password!: string; @IsIn(['ADMIN', 'PRODUCT_MANAGER']) roleName!: string; }
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Stamp. Lấy StaffUser từ StaffRequest đã được StaffGuard gắn. UserAccountController dùng roleName và đôi
 *   khi userId.
 * - Data. CreateAccount chứa email/password/roleName. Truyền ID, page và patch theo từng thao tác
 *   cho UserAccountController.
 * - External. Định tuyến và chuyển body/param dựa vào NestJS.
 *
 * Cohesion - Communicational. Các endpoint đọc, thêm, sửa và yêu cầu reset trên tài khoản nhân
 * viên.
 */
@Controller('admin/accounts')
@UseGuards(StaffGuard)
export class UserAccountApi {
  constructor(private readonly accounts: UserAccountController) {}
  @Get() list(@Req() req: StaffRequest, @Query('page') page = '1') { return this.accounts.listAccounts(req.staff, Number(page)); }
  @Post() create(@Req() req: StaffRequest, @Body() input: CreateAccount) { return this.accounts.createAccount(req.staff, input); }
  @Patch(':id') update(@Req() req: StaffRequest, @Param('id', ParseIntPipe) id: number, @Body() input: AccountPatch) { return this.accounts.updateAccount(req.staff, id, input); }
  @Post(':id/reset-password') reset(@Req() req: StaffRequest, @Param('id', ParseIntPipe) id: number) { return this.accounts.triggerPasswordReset(req.staff, id); }
}
/** Boundary HTTP cho AuditLogScreen. Lab 11 - Coupling Data / Cohesion Functional: chỉ đọc nhật ký thao tác. */
@Controller('admin/audit-log')
@UseGuards(StaffGuard)
export class AuditLogApi {
  constructor(private readonly accounts: UserAccountController) {}
  @Get() list(@Req() req: StaffRequest, @Query('page') page = '1') { return this.accounts.listAuditLog(req.staff, Number(page)); }
}
/** Nối sự kiện PASSWORD_RESET với việc tạo mã và gửi thư; notifications không biết về PasswordReset. */
@Injectable()
class PasswordResetSubscriber implements OnModuleInit {
  constructor(private readonly outbox: OutboxDispatcher, private readonly accounts: UserAccountController, @Inject(NOTIFICATION_SERVICE) private readonly notifications: INotificationService) {}
  onModuleInit() {
    this.outbox.register('PASSWORD_RESET', async event => {
      const reset = await this.accounts.issuePasswordReset(Number(event.aggregateId));
      if (reset) await this.notifications.sendSecurityNotice('PASSWORD_RESET', { recipients: [reset.email], resetUrl: reset.resetUrl }, emailMessageId(event));
    });
  }
}
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - DI / phụ thuộc kiểu. Import StaffModule, NotificationsModule (outbox và gửi thư đặt lại mật khẩu) và đăng
 *   ký các boundary cùng UserAccountController.
 *
 * Cohesion - Temporal. Đăng ký controller và service quản trị khi NestJS tạo container.
 */
@Module({ imports: [StaffModule, NotificationsModule], controllers: [UserAccountApi, AuditLogApi], providers: [UserAccountController, PasswordResetSubscriber] })
export class AdminModule {}
