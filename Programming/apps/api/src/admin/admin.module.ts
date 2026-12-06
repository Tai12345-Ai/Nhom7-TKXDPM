import { Body, Controller, Get, Module, Param, ParseIntPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { IsEmail, IsIn, IsString, Length } from 'class-validator';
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
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - DI / phụ thuộc kiểu. Import StaffModule và đăng ký UserAccountApi/UserAccountController.
 *
 * Cohesion - Temporal. Đăng ký controller và service quản trị khi NestJS tạo container.
 */
@Module({ imports: [StaffModule], controllers: [UserAccountApi], providers: [UserAccountController] })
export class AdminModule {}
