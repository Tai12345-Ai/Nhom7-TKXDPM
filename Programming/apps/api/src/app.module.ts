import { Module } from '@nestjs/common';
import { InfrastructureModule } from './infrastructure/infrastructure.module';
import { CustomerModule } from './customer/customer.module';
import { PaymentsModule } from './payments/payments.module';
import { NotificationsModule } from './notifications/notifications.module';
import { StaffModule } from './staff/staff.module';
import { ManagerModule } from './manager/manager.module';
import { AdminModule } from './admin/admin.module';
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling - DI. Chỉ ghép các module theo package của GeneralArchitecture (Lab 06): infrastructure,
 * customer, payments (application::payment + subsystems), notifications, staff, manager, admin.
 * Không còn khai báo controller/provider trực tiếp như AppModule cũ.
 *
 * Cohesion - Temporal. Lắp ráp ứng dụng khi khởi động (Lab 11 §2.2.3: chấp nhận được).
 */
@Module({ imports: [InfrastructureModule, CustomerModule, PaymentsModule, NotificationsModule, StaffModule, ManagerModule, AdminModule] })
export class AppModule {}
