import {
  BadRequestException, Body, Controller, Get, HttpCode, Inject, Injectable,
  Module, Patch, Post, Req, Res, UnauthorizedException, UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsEmail, IsIn, IsOptional, IsString, MinLength } from 'class-validator';
import type { Response } from 'express';
import { DatabaseService } from '../common/db';
import { hashPassword, newToken, tokenHash, validateImageDataUrl, verifyPassword } from '../common/crypto';
import {
  AuthGuard, CurrentUser, RateLimitGuard, SESSION_COOKIE, clearSessionCookie, cookieValue,
  setSessionCookie, type AuthedRequest, type SessionUser,
} from '../common/http';
import { MailService } from '../common/mail';

export class RegisterDto {
  @IsString() @MinLength(2) name!: string;
  @IsEmail() email!: string;
  @IsString() @MinLength(8) password!: string;
  @IsIn(['owner', 'player']) role!: 'owner' | 'player';
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() avatar?: string | null;
}

export class ProfileDto {
  @IsOptional() @IsString() @MinLength(2) name?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() avatar?: string | null;
}

export class LoginDto {
  @IsEmail() email!: string;
  @IsString() password!: string;
}

export class RecoverDto {
  @IsEmail() email!: string;
}

export class ResetDto {
  @IsString() token!: string;
  @IsString() @MinLength(8) password!: string;
}

function avatarOrNull(value: string | null | undefined): string | null {
  if (value === undefined || value === null || value === '') return null;
  try {
    return validateImageDataUrl(value);
  } catch (error) {
    throw new BadRequestException(error instanceof Error ? error.message : 'Imagem inválida.');
  }
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(DatabaseService) private readonly store: DatabaseService,
    @Inject(MailService) private readonly mail: MailService,
  ) {}

  private startSession(userId: number): string {
    const token = newToken();
    const expires = new Date(Date.now() + 30 * 86_400_000).toISOString();
    this.store.run(
      'INSERT INTO sessions (user_id,token_hash,expires_at,created_at) VALUES (?,?,?,?)',
      userId, tokenHash(token), expires, new Date().toISOString(),
    );
    return token;
  }

  register(dto: RegisterDto): { user: SessionUser; token: string } {
    const email = dto.email.trim().toLowerCase();
    if (this.store.one('SELECT id FROM users WHERE email = ?', email)) {
      throw new BadRequestException('Já existe uma conta com esse e-mail. Entre com ela.');
    }
    const avatar = avatarOrNull(dto.avatar);
    const id = this.store.run(
      'INSERT INTO users (name,email,password_hash,role,phone,avatar,created_at) VALUES (?,?,?,?,?,?,?)',
      dto.name.trim(), email, hashPassword(dto.password), dto.role, dto.phone ?? '', avatar, new Date().toISOString(),
    );
    return {
      user: { id, name: dto.name.trim(), email, role: dto.role, phone: dto.phone ?? '', avatar },
      token: this.startSession(id),
    };
  }

  login(dto: LoginDto): { user: SessionUser; token: string } {
    const row = this.store.one('SELECT * FROM users WHERE email = ?', dto.email.trim().toLowerCase());
    if (!row || !verifyPassword(dto.password, String(row.password_hash))) {
      throw new UnauthorizedException('E-mail ou senha não conferem.');
    }
    const user: SessionUser = {
      id: Number(row.id), name: String(row.name), email: String(row.email),
      role: row.role as SessionUser['role'],
      phone: String(row.phone ?? ''),
      avatar: row.avatar ? String(row.avatar) : null,
    };
    return { user, token: this.startSession(user.id) };
  }

  updateProfile(user: SessionUser, dto: ProfileDto): SessionUser {
    const name = dto.name ? dto.name.trim() : user.name;
    const phone = dto.phone !== undefined ? dto.phone.trim() : user.phone;
    const avatar = dto.avatar === undefined ? user.avatar : avatarOrNull(dto.avatar);
    this.store.run('UPDATE users SET name=?, phone=?, avatar=? WHERE id=?', name, phone, avatar, user.id);
    return { ...user, name, phone, avatar };
  }

  logout(token: string | null): void {
    if (token) this.store.run('DELETE FROM sessions WHERE token_hash = ?', tokenHash(token));
  }

  async recover(email: string): Promise<void> {
    const row = this.store.one('SELECT * FROM users WHERE email = ?', email.trim().toLowerCase());
    if (!this.mail.configured()) {
      throw new BadRequestException('O envio de e-mail não está configurado neste servidor (SMTP). Fale com o clube.');
    }
    if (!row) return;
    const token = newToken();
    const expires = new Date(Date.now() + 3_600_000).toISOString();
    this.store.run(
      'INSERT INTO password_resets (user_id,token_hash,expires_at) VALUES (?,?,?)',
      Number(row.id), tokenHash(token), expires,
    );
    const base = process.env.APP_URL ?? 'http://localhost:8787';
    await this.mail.send({
      to: String(row.email),
      subject: 'Recuperação de senha — Ralbis',
      body: `Olá, ${String(row.name)}. Para definir uma nova senha, abra este endereço em até 1 hora:\n${base}/#redefinir=${token}\nCaso não tenha solicitado, ignore esta mensagem.`,
    });
  }

  reset(dto: ResetDto): void {
    const row = this.store.one(
      'SELECT * FROM password_resets WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?',
      tokenHash(dto.token), new Date().toISOString(),
    );
    if (!row) throw new BadRequestException('Esse link de recuperação expirou. Solicite um novo.');
    this.store.transaction(() => {
      this.store.run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(dto.password), Number(row.user_id));
      this.store.run('UPDATE password_resets SET used_at = ? WHERE id = ?', new Date().toISOString(), Number(row.id));
      this.store.run('DELETE FROM sessions WHERE user_id = ?', Number(row.user_id));
    });
  }
}

@ApiTags('conta')
@Controller('api/auth')
export class AuthController {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}

  @Post('register')
  @UseGuards(RateLimitGuard)
  @ApiOperation({ summary: 'Criar conta de dono de clube ou de jogador' })
  register(@Body() dto: RegisterDto, @Res({ passthrough: true }) res: Response) {
    const { user, token } = this.auth.register(dto);
    setSessionCookie(res, token);
    return { user };
  }

  @Post('login')
  @HttpCode(200)
  @UseGuards(RateLimitGuard)
  @ApiOperation({ summary: 'Entrar na conta' })
  login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response) {
    const { user, token } = this.auth.login(dto);
    setSessionCookie(res, token);
    return { user };
  }

  @Post('logout')
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Sair da conta' })
  logout(@Req() req: AuthedRequest, @Res({ passthrough: true }) res: Response) {
    this.auth.logout(cookieValue(req, SESSION_COOKIE));
    clearSessionCookie(res);
    return { ok: true };
  }

  @Get('me')
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Sessão atual' })
  me(@CurrentUser() user: SessionUser) {
    return { user };
  }

  @Patch('profile')
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Atualizar nome, telefone e foto/avatar da conta' })
  profile(@CurrentUser() user: SessionUser, @Body() dto: ProfileDto) {
    return { user: this.auth.updateProfile(user, dto) };
  }

  @Post('recover')
  @HttpCode(200)
  @UseGuards(RateLimitGuard)
  @ApiOperation({ summary: 'Solicitar e-mail de recuperação de senha' })
  async recover(@Body() dto: RecoverDto) {
    await this.auth.recover(dto.email);
    return { ok: true, message: 'Se o e-mail estiver cadastrado, o link de recuperação já está a caminho.' };
  }

  @Post('reset')
  @HttpCode(200)
  @UseGuards(RateLimitGuard)
  @ApiOperation({ summary: 'Definir nova senha com o token do e-mail' })
  reset(@Body() dto: ResetDto) {
    this.auth.reset(dto);
    return { ok: true };
  }
}

@Module({ controllers: [AuthController], providers: [AuthService], exports: [AuthService] })
export class AuthModule {}
