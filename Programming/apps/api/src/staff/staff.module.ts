import { Body, Controller, Get, HttpCode, Module, Post, Req, Res, UseGuards } from '@nestjs/common';
import { IsEmail, IsString, Length } from 'class-validator';
import { Request, Response } from 'express';
import { Passwords } from './passwords';
import { StaffAuth, StaffGuard, StaffRequest } from './auth';
class LoginInput { @IsEmail() email!: string; @IsString() @Length(1, 128) password!: string; }
class ChangePasswordInput { @IsString() @Length(1, 128) oldPassword!: string; @IsString() @Length(12, 128) newPassword!: string; }
class ResetPasswordInput { @IsString() @Length(64, 64) token!: string; @IsString() @Length(12, 128) newPassword!: string; }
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
@Module({ controllers: [StaffController], providers: [Passwords, StaffAuth, StaffGuard], exports: [Passwords, StaffAuth, StaffGuard] })
export class StaffModule {}
