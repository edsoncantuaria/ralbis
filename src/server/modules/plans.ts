import {
  BadRequestException, Body, Controller, Get, HttpCode, Inject, Injectable,
  Module, NotFoundException, Param, Post, Query, UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsInt, IsString, Max, Min, MinLength } from 'class-validator';
import { DatabaseService, type Row } from '../common/db';
import { AuthGuard, CurrentUser, Roles, RolesGuard, type SessionUser } from '../common/http';
import { ClubsModule, ClubsService } from './clubs';

export class PlanDto {
  @IsInt() clubId!: number;
  @IsString() @MinLength(2) name!: string;
  @IsInt() @Min(0) priceMonthCents!: number;
  @IsInt() @Min(0) @Max(90) discountPercent!: number;
  @IsInt() @Min(0) @Max(200) includedHours!: number;
}

export function planView(row: Row) {
  return {
    id: Number(row.id), clubId: Number(row.club_id), name: String(row.name),
    priceMonthCents: Number(row.price_month_cents),
    discountPercent: Number(row.discount_percent),
    includedHours: Number(row.included_hours), active: Number(row.active) === 1,
  };
}

@Injectable()
export class PlansService {
  constructor(
    @Inject(DatabaseService) private readonly store: DatabaseService,
    @Inject(ClubsService) private readonly clubs: ClubsService,
  ) {}

  list(clubId: number) {
    return this.store.all('SELECT * FROM plans WHERE club_id=? AND active=1 ORDER BY price_month_cents', clubId).map(planView);
  }

  create(owner: SessionUser, dto: PlanDto) {
    this.clubs.ownClub(owner.id, dto.clubId);
    const id = this.store.run(
      'INSERT INTO plans (club_id,name,price_month_cents,discount_percent,included_hours,created_at) VALUES (?,?,?,?,?,?)',
      dto.clubId, dto.name.trim(), dto.priceMonthCents, dto.discountPercent, dto.includedHours,
      new Date().toISOString(),
    );
    return planView(this.store.one('SELECT * FROM plans WHERE id=?', id) as Row);
  }

  subscribe(user: SessionUser, planId: number) {
    const plan = this.store.one('SELECT * FROM plans WHERE id=? AND active=1', planId);
    if (!plan) throw new NotFoundException('Plano não encontrado.');
    const existing = this.store.one(
      "SELECT id FROM subscriptions WHERE plan_id=? AND user_id=? AND status='active'", planId, user.id,
    );
    if (existing) throw new BadRequestException('Assinatura já está ativa para este plano.');
    const now = new Date();
    const renews = new Date(now.getTime() + 30 * 86_400_000);
    const id = this.store.run(
      'INSERT INTO subscriptions (plan_id,user_id,status,started_at,renews_at,created_at) VALUES (?,?,?,?,?,?)',
      planId, user.id, 'active', now.toISOString(), renews.toISOString(), now.toISOString(),
    );
    return { id, plan: planView(plan), renewsAt: renews.toISOString(), status: 'active' };
  }

  cancel(user: SessionUser, subscriptionId: number) {
    const row = this.store.one('SELECT id FROM subscriptions WHERE id=? AND user_id=?', subscriptionId, user.id);
    if (!row) throw new NotFoundException('Assinatura não encontrada.');
    this.store.run("UPDATE subscriptions SET status='cancelled' WHERE id=?", subscriptionId);
    return { ok: true };
  }

  mine(user: SessionUser) {
    return this.store.all(
      `SELECT s.*, p.name AS plan_name, p.price_month_cents, p.discount_percent, p.included_hours, cl.name AS club_name
       FROM subscriptions s JOIN plans p ON p.id=s.plan_id JOIN clubs cl ON cl.id=p.club_id
       WHERE s.user_id=? ORDER BY s.id DESC`,
      user.id,
    ).map((row) => ({
      id: Number(row.id), planId: Number(row.plan_id), planName: String(row.plan_name),
      clubName: String(row.club_name), priceMonthCents: Number(row.price_month_cents),
      discountPercent: Number(row.discount_percent), includedHours: Number(row.included_hours),
      status: String(row.status), renewsAt: String(row.renews_at),
    }));
  }

  members(owner: SessionUser, clubId: number) {
    this.clubs.ownClub(owner.id, clubId);
    return this.store.all(
      `SELECT s.id, s.status, s.renews_at, u.name, u.email, u.avatar, p.name AS plan_name
       FROM subscriptions s JOIN plans p ON p.id=s.plan_id JOIN users u ON u.id=s.user_id
       WHERE p.club_id=? ORDER BY u.name`,
      clubId,
    ).map((row) => ({
      id: Number(row.id), status: String(row.status), renewsAt: String(row.renews_at),
      name: String(row.name), email: String(row.email),
      avatar: row.avatar ? String(row.avatar) : null,
      planName: String(row.plan_name),
    }));
  }
}

@ApiTags('mensalistas')
@Controller('api')
export class PlansController {
  constructor(@Inject(PlansService) private readonly plans: PlansService) {}

  @Get('plans')
  @ApiOperation({ summary: 'Planos de mensalista de um clube' })
  list(@Query('clubId') clubId: string) {
    return { plans: this.plans.list(Number(clubId)) };
  }

  @Post('plans')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('owner')
  @ApiOperation({ summary: 'Criar plano de mensalista no clube' })
  create(@CurrentUser() user: SessionUser, @Body() dto: PlanDto) {
    return { plan: this.plans.create(user, dto) };
  }

  @Post('plans/:id/subscribe')
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Assinar este plano' })
  subscribe(@CurrentUser() user: SessionUser, @Param('id') id: string) {
    return { subscription: this.plans.subscribe(user, Number(id)) };
  }

  @Get('subscriptions/mine')
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Mensalidades da conta' })
  mine(@CurrentUser() user: SessionUser) {
    return { subscriptions: this.plans.mine(user) };
  }

  @Post('subscriptions/:id/cancel')
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Cancelar mensalidade' })
  cancel(@CurrentUser() user: SessionUser, @Param('id') id: string) {
    return this.plans.cancel(user, Number(id));
  }

  @Get('plans/members')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('owner')
  @ApiOperation({ summary: 'Mensalistas do clube' })
  members(@CurrentUser() user: SessionUser, @Query('clubId') clubId: string) {
    return { members: this.plans.members(user, Number(clubId)) };
  }
}

@Module({
  imports: [ClubsModule],
  controllers: [PlansController],
  providers: [PlansService],
  exports: [PlansService],
})
export class PlansModule {}
