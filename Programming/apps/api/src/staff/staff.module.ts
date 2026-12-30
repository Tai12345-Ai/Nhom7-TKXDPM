import { Body, Controller, Get, HttpCode, Inject, Module, Post, Req, Res, UseGuards } from '@nestjs/common';
import { IsEmail, IsString, Length } from 'class-validator';
import { Request, Response } from 'express';
import { Passwords } from './passwords';
import { APP_CONFIG, AppConfig } from '../infrastructure/config';
import { AllowTemporaryPassword, AuthenticationController, STAFF_DEVICE_COOKIE, STAFF_SESSION_COOKIE, StaffGuard, StaffRequest } from './authentication.controller';
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. StaffApi dùng cả hai trường khi gọi AuthenticationController.authenticate.
 * - External. class-validator kiểm tra email và độ dài.
 *
 * Cohesion - Functional. Ràng buộc email và chuỗi mật khẩu khi đăng nhập.
 */
class LoginInput { @IsEmail() email!: string; @IsString() @Length(1, 128) password!: string; }
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. StaffApi chuyển oldPassword và newPassword đến AuthenticationController.changePassword.
 * - External. class-validator kiểm tra kiểu và độ dài.
 *
 * Cohesion - Functional. Ràng buộc mật khẩu hiện tại và mật khẩu mới trong yêu cầu đổi.
 */
class ChangePasswordInput { @IsString() @Length(1, 128) oldPassword!: string; @IsString() @Length(12, 128) newPassword!: string; }
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. StaffApi chuyển token và newPassword đến AuthenticationController.resetPassword.
 * - External. class-validator kiểm tra kiểu và độ dài.
 *
 * Cohesion - Functional. Ràng buộc mã đặt lại và mật khẩu mới của yêu cầu reset.
 */
class ResetPasswordInput { @IsString() @Length(64, 64) token!: string; @IsString() @Length(12, 128) newPassword!: string; }
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. Cờ production lấy từ AppConfig (trước đây đọc NODE_ENV - common coupling). logout chỉ
 *   chuyển token aims_staff (trước đây chuyển cả Request - stamp coupling). change chuyển StaffUser
 *   (userId, email đều được dùng).
 * - Data. LoginInput, ChangePasswordInput và ResetPasswordInput cung cấp các trường riêng cho
 *   AuthenticationController. Đọc StaffUser cho /me.
 * - External. NestJS/Express phục vụ route, StaffGuard và thao tác cookie.
 *
 * Cohesion - Communicational. Đăng nhập, đăng xuất và đổi mật khẩu xoay quanh danh tính và phiên
 * nhân viên.
 */
@Controller('staff')
export class StaffApi {
  constructor(private readonly auth: AuthenticationController, @Inject(APP_CONFIG) private readonly config: AppConfig) {}
  @Post('login') @HttpCode(200)
  async login(@Req() request: Request, @Body() input: LoginInput, @Res({ passthrough: true }) response: Response) {
    const result = await this.auth.authenticate(input.email, input.password, { address: request.ip, device: request.cookies?.[STAFF_DEVICE_COOKIE] });
    response.cookie(STAFF_DEVICE_COOKIE, result.device, { httpOnly: true, sameSite: 'strict', secure: this.config.production, maxAge: 90 * 86400000, path: '/api/staff/login' });
    response.cookie(STAFF_SESSION_COOKIE, result.token, { httpOnly: true, sameSite: 'strict', secure: this.config.production, maxAge: 8 * 3600000, path: '/' });
    return result.user;
  }
  @Post('logout') @HttpCode(200)
  async logout(@Req() req: Request, @Res({ passthrough: true }) response: Response) {
    await this.auth.logout(req.cookies?.[STAFF_SESSION_COOKIE]); response.clearCookie(STAFF_SESSION_COOKIE, { path: '/' }); return { loggedOut: true };
  }
  @Get('me') @UseGuards(StaffGuard) @AllowTemporaryPassword() me(@Req() req: StaffRequest) { return req.staff; }
  @Post('change-password') @UseGuards(StaffGuard) @AllowTemporaryPassword()
  change(@Req() req: StaffRequest, @Body() input: ChangePasswordInput) { return this.auth.changePassword(req.staff, input.oldPassword, input.newPassword); }
  @Post('reset-password') reset(@Body() input: ResetPasswordInput) { return this.auth.resetPassword(input.token, input.newPassword); }
}
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - DI / phụ thuộc kiểu. Gắn StaffApi, AuthenticationController, StaffGuard và Passwords.
 *
 * Cohesion - Temporal. Đăng ký và export dependencies xác thực nhân viên trong lần khởi tạo NestJS.
 */
@Module({ controllers: [StaffApi], providers: [Passwords, AuthenticationController, StaffGuard], exports: [Passwords, AuthenticationController, StaffGuard] })
export class StaffModule {}
