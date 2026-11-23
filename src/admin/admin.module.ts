import { Body, Controller, Get, Module, Param, ParseIntPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { IsEmail, IsIn, IsString, Length } from 'class-validator';
import { StaffModule } from '../staff/staff.module';
import { StaffGuard, StaffRequest } from '../staff/auth';
import { Administrator } from './accounts';
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. AdministratorController chuyển đủ ba trường cho Administrator.create.
 * - External. Dùng các decorator của class-validator.
 *
 * Cohesion - Functional. Ràng buộc email, mật khẩu và vai trò của dữ liệu tạo tài khoản.
 */
class CreateAccount { @IsEmail() email!: string; @IsString() @Length(12, 128) password!: string; @IsIn(['ADMIN', 'PRODUCT_MANAGER']) roleName!: string; }
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Stamp. Lấy StaffUser từ StaffRequest đã được StaffGuard gắn. Administrator dùng roleName và đôi
 *   khi userId.
 * - Data. CreateAccount chứa email/password/roleName. Truyền ID, page và patch theo từng thao tác
 *   cho Administrator.
 * - External. Định tuyến và chuyển body/param dựa vào NestJS.
 *
 * Cohesion - Communicational. Các endpoint đọc, thêm, sửa và yêu cầu reset trên tài khoản nhân
 * viên.
 */
@Controller('admin/accounts')
@UseGuards(StaffGuard)
class AdministratorController {
  constructor(private readonly accounts: Administrator) {}
  @Get() list(@Req() req: StaffRequest, @Query('page') page = '1') { return this.accounts.list(req.staff, Number(page)); }
  @Post() create(@Req() req: StaffRequest, @Body() input: CreateAccount) { return this.accounts.create(req.staff, input); }
  @Patch(':id') update(@Req() req: StaffRequest, @Param('id', ParseIntPipe) id: number, @Body() input: { email?: string; roleName?: string; status?: string }) { return this.accounts.update(req.staff, id, input); }
  @Post(':id/reset-password') reset(@Req() req: StaffRequest, @Param('id', ParseIntPipe) id: number) { return this.accounts.triggerReset(req.staff, id); }
}
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - DI / phụ thuộc kiểu. Import StaffModule và đăng ký AdministratorController/Administrator.
 *
 * Cohesion - Temporal. Đăng ký controller và service quản trị khi NestJS tạo container.
 */
@Module({ imports: [StaffModule], controllers: [AdministratorController], providers: [Administrator] })
export class AdminModule {}
