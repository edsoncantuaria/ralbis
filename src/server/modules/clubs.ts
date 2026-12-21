import {
  BadRequestException, Body, Controller, Delete, Get, HttpCode, Inject, Injectable,
  Module, NotFoundException, Param, Patch, Post, Query, UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  IsBoolean, IsInt, IsOptional, IsString, Max, Min, MinLength,
} from 'class-validator';
import { DatabaseService, type Row } from '../common/db';
import { validateImageDataUrl } from '../common/crypto';
import { AvailabilityHub } from '../common/events';
import { AuthGuard, CurrentUser, Roles, RolesGuard, type SessionUser } from '../common/http';

export class ClubDto {
  @IsString() @MinLength(2) name!: string;
  @IsOptional() @IsString() city?: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsString() photo?: string | null;
  @IsOptional() @IsString() logo?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(168) cancelFullRefundHours?: number;
}

export class CourtDto {
  @IsInt() clubId!: number;
  @IsString() @MinLength(2) name!: string;
  @IsString() @MinLength(2) sport!: string;
  @IsString() @MinLength(2) surface!: string;
  @IsBoolean() covered!: boolean;
  @IsInt() @Min(0) priceHourCents!: number;
  @IsInt() @Min(0) @Max(23) openHour!: number;
  @IsInt() @Min(1) @Max(24) closeHour!: number;
  @IsInt() @Min(15) @Max(240) slotMinutes!: number;
  @IsOptional() @IsString() photo?: string | null;
}

export class BlockDto {
  @IsString() startsAt!: string;
  @IsString() endsAt!: string;
  @IsOptional() @IsString() reason?: string;
}

function imageOrNull(value: string | null | undefined): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (value.startsWith('/photos/')) return value;
  try {
    return validateImageDataUrl(value);
  } catch (error) {
    throw new BadRequestException(error instanceof Error ? error.message : 'Imagem inválida.');
  }
}

export function clubView(row: Row) {
  return {
    id: Number(row.id), ownerId: Number(row.owner_id), name: String(row.name),
    city: String(row.city), address: String(row.address),
    photo: row.photo ? String(row.photo) : null, logo: row.logo ? String(row.logo) : null,
    cancelFullRefundHours: Number(row.cancel_full_refund_hours),
  };
}

export function courtView(row: Row) {
  return {
    id: Number(row.id), clubId: Number(row.club_id), name: String(row.name),
    sport: String(row.sport), surface: String(row.surface), covered: Number(row.covered) === 1,
    priceHourCents: Number(row.price_hour_cents), openHour: Number(row.open_hour),
    closeHour: Number(row.close_hour), slotMinutes: Number(row.slot_minutes),
    photo: row.photo ? String(row.photo) : null, active: Number(row.active) === 1,
  };
}

@Injectable()
export class ClubsService {
  constructor(
    @Inject(DatabaseService) private readonly store: DatabaseService,
    @Inject(AvailabilityHub) private readonly hub: AvailabilityHub,
  ) {}

  listClubs() {
    return this.store.all('SELECT * FROM clubs ORDER BY name').map(clubView);
  }

  myClubs(ownerId: number) {
    return this.store.all('SELECT * FROM clubs WHERE owner_id = ? ORDER BY name', ownerId).map(clubView);
  }

  createClub(owner: SessionUser, dto: ClubDto) {
    const id = this.store.run(
      'INSERT INTO clubs (owner_id,name,city,address,photo,logo,cancel_full_refund_hours,created_at) VALUES (?,?,?,?,?,?,?,?)',
      owner.id, dto.name.trim(), dto.city ?? '', dto.address ?? '',
      imageOrNull(dto.photo), imageOrNull(dto.logo), dto.cancelFullRefundHours ?? 12,
      new Date().toISOString(),
    );
    return clubView(this.store.one('SELECT * FROM clubs WHERE id = ?', id) as Row);
  }

  ownClub(ownerId: number, clubId: number): Row {
    const row = this.store.one('SELECT * FROM clubs WHERE id = ? AND owner_id = ?', clubId, ownerId);
    if (!row) throw new NotFoundException('Clube não encontrado nesta conta.');
    return row;
  }

  updateClub(owner: SessionUser, clubId: number, dto: ClubDto) {
    const current = this.ownClub(owner.id, clubId);
    this.store.run(
      'UPDATE clubs SET name=?, city=?, address=?, photo=?, logo=?, cancel_full_refund_hours=? WHERE id=?',
      dto.name.trim(), dto.city ?? String(current.city), dto.address ?? String(current.address),
      dto.photo === undefined ? (current.photo as string | null) : imageOrNull(dto.photo),
      dto.logo === undefined ? (current.logo as string | null) : imageOrNull(dto.logo),
      dto.cancelFullRefundHours ?? Number(current.cancel_full_refund_hours), clubId,
    );
    return clubView(this.store.one('SELECT * FROM clubs WHERE id = ?', clubId) as Row);
  }

  listCourts(clubId: number) {
    return this.store.all('SELECT * FROM courts WHERE club_id = ? AND active = 1 ORDER BY name', clubId).map(courtView);
  }

  createCourt(owner: SessionUser, dto: CourtDto) {
    this.ownClub(owner.id, dto.clubId);
    if (dto.closeHour <= dto.openHour) throw new BadRequestException('O fechamento precisa ser depois da abertura.');
    const id = this.store.run(
      `INSERT INTO courts (club_id,name,sport,surface,covered,price_hour_cents,open_hour,close_hour,slot_minutes,photo,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      dto.clubId, dto.name.trim(), dto.sport.trim(), dto.surface.trim(), dto.covered ? 1 : 0,
      dto.priceHourCents, dto.openHour, dto.closeHour, dto.slotMinutes,
      imageOrNull(dto.photo), new Date().toISOString(),
    );
    this.hub.publish({ clubId: dto.clubId, courtId: id, kind: 'court-created' });
    return courtView(this.store.one('SELECT * FROM courts WHERE id = ?', id) as Row);
  }

  ownCourt(ownerId: number, courtId: number): Row {
    const row = this.store.one(
      `SELECT c.* FROM courts c JOIN clubs cl ON cl.id = c.club_id
       WHERE c.id = ? AND cl.owner_id = ?`,
      courtId, ownerId,
    );
    if (!row) throw new NotFoundException('Quadra não encontrada nesta conta.');
    return row;
  }

  updateCourt(owner: SessionUser, courtId: number, dto: CourtDto) {
    const current = this.ownCourt(owner.id, courtId);
    if (dto.closeHour <= dto.openHour) throw new BadRequestException('O fechamento precisa ser depois da abertura.');
    this.store.run(
      `UPDATE courts SET name=?, sport=?, surface=?, covered=?, price_hour_cents=?,
       open_hour=?, close_hour=?, slot_minutes=?, photo=? WHERE id=?`,
      dto.name.trim(), dto.sport.trim(), dto.surface.trim(), dto.covered ? 1 : 0,
      dto.priceHourCents, dto.openHour, dto.closeHour, dto.slotMinutes,
      dto.photo === undefined ? (current.photo as string | null) : imageOrNull(dto.photo), courtId,
    );
    return courtView(this.store.one('SELECT * FROM courts WHERE id = ?', courtId) as Row);
  }

  deactivateCourt(owner: SessionUser, courtId: number) {
    const court = this.ownCourt(owner.id, courtId);
    this.store.run('UPDATE courts SET active = 0 WHERE id = ?', courtId);
    this.hub.publish({ clubId: Number(court.club_id), courtId, kind: 'court-removed' });
    return { ok: true };
  }

  restoreCourt(owner: SessionUser, courtId: number) {
    const court = this.ownCourt(owner.id, courtId);
    this.store.run('UPDATE courts SET active = 1 WHERE id = ?', courtId);
    this.hub.publish({ clubId: Number(court.club_id), courtId, kind: 'court-restored' });
    return { ok: true, court: courtView(this.store.one('SELECT * FROM courts WHERE id = ?', courtId) as Row) };
  }

  createBlock(owner: SessionUser, courtId: number, dto: BlockDto) {
    const court = this.ownCourt(owner.id, courtId);
    const start = new Date(dto.startsAt);
    const end = new Date(dto.endsAt);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
      throw new BadRequestException('Informe um período de bloqueio válido.');
    }
    const conflict = this.store.one(
      `SELECT id FROM bookings WHERE court_id = ? AND status IN ('confirmed','checked_in')
       AND starts_at < ? AND ends_at > ?`,
      courtId, end.toISOString(), start.toISOString(),
    );
    if (conflict) throw new BadRequestException('Já existe reserva confirmada nesse período. Cancele a reserva antes de bloquear.');
    const id = this.store.run(
      'INSERT INTO court_blocks (court_id,starts_at,ends_at,reason,created_at) VALUES (?,?,?,?,?)',
      courtId, start.toISOString(), end.toISOString(), dto.reason ?? '', new Date().toISOString(),
    );
    this.hub.publish({ clubId: Number(court.club_id), courtId, kind: 'blocked' });
    return { id, courtId, startsAt: start.toISOString(), endsAt: end.toISOString(), reason: dto.reason ?? '' };
  }

  listBlocks(owner: SessionUser, courtId: number) {
    this.ownCourt(owner.id, courtId);
    return this.store.all('SELECT * FROM court_blocks WHERE court_id = ? ORDER BY starts_at', courtId)
      .map((row) => ({
        id: Number(row.id), courtId: Number(row.court_id),
        startsAt: String(row.starts_at), endsAt: String(row.ends_at), reason: String(row.reason),
      }));
  }

  deleteBlock(owner: SessionUser, blockId: number) {
    const row = this.store.one(
      `SELECT b.id, b.court_id, c.club_id FROM court_blocks b JOIN courts c ON c.id=b.court_id
       JOIN clubs cl ON cl.id=c.club_id WHERE b.id=? AND cl.owner_id=?`,
      blockId, owner.id,
    );
    if (!row) throw new NotFoundException('Bloqueio não encontrado.');
    this.store.run('DELETE FROM court_blocks WHERE id = ?', blockId);
    this.hub.publish({ clubId: Number(row.club_id), courtId: Number(row.court_id), kind: 'unblocked' });
    return { ok: true };
  }
}

@ApiTags('clubes e quadras')
@Controller('api')
export class ClubsController {
  constructor(@Inject(ClubsService) private readonly clubs: ClubsService) {}

  @Get('clubs')
  @ApiOperation({ summary: 'Clubes disponíveis para reserva' })
  listClubs() {
    return { clubs: this.clubs.listClubs() };
  }

  @Get('clubs/mine')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('owner')
  @ApiOperation({ summary: 'Clubes da conta' })
  myClubs(@CurrentUser() user: SessionUser) {
    return { clubs: this.clubs.myClubs(user.id) };
  }

  @Post('clubs')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('owner')
  @ApiOperation({ summary: 'Cadastrar clube, com foto e logo' })
  createClub(@CurrentUser() user: SessionUser, @Body() dto: ClubDto) {
    return { club: this.clubs.createClub(user, dto) };
  }

  @Patch('clubs/:id')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('owner')
  @ApiOperation({ summary: 'Atualizar clube e regra de cancelamento' })
  updateClub(@CurrentUser() user: SessionUser, @Param('id') id: string, @Body() dto: ClubDto) {
    return { club: this.clubs.updateClub(user, Number(id), dto) };
  }

  @Get('courts')
  @ApiOperation({ summary: 'Quadras de um clube' })
  listCourts(@Query('clubId') clubId: string) {
    return { courts: this.clubs.listCourts(Number(clubId)) };
  }

  @Post('courts')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('owner')
  @ApiOperation({ summary: 'Cadastrar uma quadra com foto, piso, cobertura e preço' })
  createCourt(@CurrentUser() user: SessionUser, @Body() dto: CourtDto) {
    return { court: this.clubs.createCourt(user, dto) };
  }

  @Patch('courts/:id')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('owner')
  @ApiOperation({ summary: 'Atualizar uma quadra' })
  updateCourt(@CurrentUser() user: SessionUser, @Param('id') id: string, @Body() dto: CourtDto) {
    return { court: this.clubs.updateCourt(user, Number(id), dto) };
  }

  @Delete('courts/:id')
  @HttpCode(200)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('owner')
  @ApiOperation({ summary: 'Retirar uma quadra da grade' })
  deactivateCourt(@CurrentUser() user: SessionUser, @Param('id') id: string) {
    return this.clubs.deactivateCourt(user, Number(id));
  }

  @Post('courts/:id/restore')
  @HttpCode(200)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('owner')
  @ApiOperation({ summary: 'Reativar uma quadra retirada da grade' })
  restoreCourt(@CurrentUser() user: SessionUser, @Param('id') id: string) {
    return this.clubs.restoreCourt(user, Number(id));
  }

  @Post('courts/:id/blocks')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('owner')
  @ApiOperation({ summary: 'Bloquear um período para manutenção' })
  createBlock(@CurrentUser() user: SessionUser, @Param('id') id: string, @Body() dto: BlockDto) {
    return { block: this.clubs.createBlock(user, Number(id), dto) };
  }

  @Get('courts/:id/blocks')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('owner')
  @ApiOperation({ summary: 'Bloqueios da quadra' })
  listBlocks(@CurrentUser() user: SessionUser, @Param('id') id: string) {
    return { blocks: this.clubs.listBlocks(user, Number(id)) };
  }

  @Delete('blocks/:id')
  @HttpCode(200)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('owner')
  @ApiOperation({ summary: 'Remover um bloqueio de manutenção' })
  deleteBlock(@CurrentUser() user: SessionUser, @Param('id') id: string) {
    return this.clubs.deleteBlock(user, Number(id));
  }
}

@Module({
  controllers: [ClubsController],
  providers: [ClubsService],
  exports: [ClubsService],
})
export class ClubsModule {}
