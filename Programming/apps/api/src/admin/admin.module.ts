import { Body, Controller, Get, Module, Param, ParseIntPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { IsEmail, IsIn, IsString, Length } from 'class-validator';
import { StaffModule } from '../staff/staff.module';
import { StaffGuard, StaffRequest } from '../staff/auth';
import { Administrator } from './accounts';
class CreateAccount { @IsEmail() email!: string; @IsString() @Length(12, 128) password!: string; @IsIn(['ADMIN', 'PRODUCT_MANAGER']) roleName!: string; }
@Controller('admin/accounts')
@UseGuards(StaffGuard)
class AdministratorController {
  constructor(private readonly accounts: Administrator) {}
  @Get() list(@Req() req: StaffRequest, @Query('page') page = '1') { return this.accounts.list(req.staff, Number(page)); }
  @Post() create(@Req() req: StaffRequest, @Body() input: CreateAccount) { return this.accounts.create(req.staff, input); }
  @Patch(':id') update(@Req() req: StaffRequest, @Param('id', ParseIntPipe) id: number, @Body() input: { email?: string; roleName?: string; status?: string }) { return this.accounts.update(req.staff, id, input); }
  @Post(':id/reset-password') reset(@Req() req: StaffRequest, @Param('id', ParseIntPipe) id: number) { return this.accounts.triggerReset(req.staff, id); }
}
@Module({ imports: [StaffModule], controllers: [AdministratorController], providers: [Administrator] })
export class AdminModule {}
