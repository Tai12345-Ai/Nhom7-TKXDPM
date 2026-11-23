import { Body, Controller, Get, HttpCode, Module, Post, Req, Res, UseGuards } from '@nestjs/common';
import { IsEmail, IsString, Length } from 'class-validator';
import { Request, Response } from 'express';
import { Passwords } from './passwords';
import { StaffAuth, StaffGuard, StaffRequest } from './auth';
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. StaffController dùng cả hai trường khi gọi StaffAuth.login.
 * - External. class-validator kiểm tra email và độ dài.
 *
 * Cohesion - Functional. Ràng buộc email và chuỗi mật khẩu khi đăng nhập.
 */
class LoginInput { @IsEmail() email!: string; @IsString() @Length(1, 128) password!: string; }
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. StaffController chuyển oldPassword và newPassword đến StaffAuth.changePassword.
 * - External. class-validator kiểm tra kiểu và độ dài.
 *
 * Cohesion - Functional. Ràng buộc mật khẩu hiện tại và mật khẩu mới trong yêu cầu đổi.
 */
class ChangePasswordInput { @IsString() @Length(1, 128) oldPassword!: string; @IsString() @Length(12, 128) newPassword!: string; }
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. StaffController chuyển token và newPassword đến StaffAuth.resetPassword.
 * - External. class-validator kiểm tra kiểu và độ dài.
 *
 * Cohesion - Functional. Ràng buộc mã đặt lại và mật khẩu mới của yêu cầu reset.
 */
class ResetPasswordInput { @IsString() @Length(64, 64) token!: string; @IsString() @Length(12, 128) newPassword!: string; }
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Common. NODE_ENV quy định thuộc tính secure của cookie.
 * - Stamp. logout chuyển Request cho StaffAuth nhưng hàm chỉ cần aims_staff. change chuyển
 *   StaffUser trong StaffRequest dù StaffAuth chỉ dùng userId.
 * - Data. LoginInput, ChangePasswordInput và ResetPasswordInput cung cấp các trường riêng cho
 *   StaffAuth. Đọc StaffUser cho /me.
 * - External. NestJS/Express phục vụ route, StaffGuard và thao tác cookie.
 *
 * Cohesion - Communicational. Đăng nhập, đăng xuất và đổi mật khẩu xoay quanh danh tính và phiên
 * nhân viên.
 */
@Controller('staff')
class StaffController {
  constructor(private readonly auth: StaffAuth) {}
  @Post('login') @HttpCode(200)
  async login(@Body() input: LoginInput, @Res({ passthrough: true }) response: Response) {
    const result = await this.auth.login(input.email, input.password);
    response.cookie('aims_staff', result.token, { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', maxAge: 8 * 3600000, path: '/' });
    return result.user;
  }
  @Post('logout') @HttpCode(200)
  async logout(@Req() req: Request, @Res({ passthrough: true }) response: Response) {
    await this.auth.logout(req); response.clearCookie('aims_staff', { path: '/' }); return { loggedOut: true };
  }
  @Get('me') @UseGuards(StaffGuard) me(@Req() req: StaffRequest) { return req.staff; }
  @Post('change-password') @UseGuards(StaffGuard)
  change(@Req() req: StaffRequest, @Body() input: ChangePasswordInput) { return this.auth.changePassword(req.staff, input.oldPassword, input.newPassword); }
  @Post('reset-password') reset(@Body() input: ResetPasswordInput) { return this.auth.resetPassword(input.token, input.newPassword); }
}
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - DI / phụ thuộc kiểu. Gắn StaffController, StaffAuth, StaffGuard và Passwords.
 *
 * Cohesion - Temporal. Đăng ký và export dependencies xác thực nhân viên trong lần khởi tạo NestJS.
 */
@Module({ controllers: [StaffController], providers: [Passwords, StaffAuth, StaffGuard], exports: [Passwords, StaffAuth, StaffGuard] })
export class StaffModule {}
