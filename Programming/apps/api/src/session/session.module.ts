import { Module } from '@nestjs/common';
import { CustomerGuard, Sessions } from './customer-session';

/** Lab 11 - Coupling DI, Cohesion Functional: phiên mua hàng của khách, dùng chung cho boundary của customer và payments. */
@Module({ providers: [Sessions, CustomerGuard], exports: [Sessions, CustomerGuard] })
export class SessionModule {}
