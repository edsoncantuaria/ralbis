import { Controller, Get, Global, Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { DatabaseService } from './common/db';
import { AvailabilityHub } from './common/events';
import { AuthGuard, RateLimitGuard, RolesGuard } from './common/http';
import { MailService } from './common/mail';
import { AuthModule } from './modules/auth';
import { BookingsModule } from './modules/bookings';
import { ClubsModule } from './modules/clubs';
import { NotificationsModule } from './modules/notifications';
import { PaymentsModule } from './modules/payments';
import { PlansModule } from './modules/plans';
import { ReportsModule } from './modules/reports';

@Global()
@Module({
  providers: [DatabaseService, MailService, AvailabilityHub, AuthGuard, RolesGuard, RateLimitGuard],
  exports: [DatabaseService, MailService, AvailabilityHub, AuthGuard, RolesGuard, RateLimitGuard],
})
export class CommonModule {}

@ApiTags('saúde')
@Controller()
export class HealthController {
  @Get('health')
  @ApiOperation({ summary: 'O serviço está de pé' })
  health() {
    return { ok: true, service: 'ralbis' };
  }
}

@Module({
  imports: [
    CommonModule,
    ScheduleModule.forRoot(),
    NotificationsModule,
    AuthModule,
    ClubsModule,
    BookingsModule,
    PaymentsModule,
    PlansModule,
    ReportsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
