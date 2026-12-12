import {
  BadRequestException, Body, Controller, Get, HttpCode, Inject, Injectable,
  Module, Post, Res, UnauthorizedException, UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsEmail, IsIn, IsOptional, IsString, MinLength } from 'class-validator';
import type { Response } from 'express';
import { DatabaseService } from '../common/db';
import { hashPassword, newToken, tokenHash, verifyPassword } from '../common/crypto';
import {
  AuthGuard, CurrentUser, RateLimitGuard, clearSessionCookie, setSessionCookie, type SessionUser,
} from '../common/http';
import { MailService } from '../common/mail';

export class RegisterDto {
  @IsString() @MinLength(2) name!: string;
  @IsEmail() email!: string;
  @IsString() @MinLength(8) password!: string;
  @IsIn(['owner', 'player']) role!: 'owner' | 'player';
  @IsOptional() @IsString() phone?: string;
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
    const id = this.store.run(
      'INSERT INTO users (name,email,password_hash,role,phone,created_at) VALUES (?,?,?,?,?,?)',
      dto.name.trim(), email, hashPassword(dto.password), dto.role, dto.phone ?? '', new Date().toISOString(),
    );
    return { user: { id, name: dto.name.trim(), email, role: dto.role }, token: this.startSession(id) };
  }

  login(dto: LoginDto): { user: SessionUser; token: string } {
    const row = this.store.one('SELECT * FROM users WHERE email = ?', dto.email.trim().toLowerCase());
    if (!row || !verifyPassword(dto.password, String(row.password_hash))) {
      throw new UnauthorizedException('E-mail ou senha não conferem.');
    }
    const user: SessionUser = {
      id: Number(row.id), name: String(row.name), email: String(row.email),
      role: row.role as SessionUser['role'],
    };
    return { user, token: this.startSession(user.id) };
  }

  logout(token: string | null): void {
    if (token) this.store.run('DELETE FROM sessions WHERE token_hash = ?', tokenHash(token));
  }

  async recover(email: string): Promise<void> {
    const row = this.store.one('SELECT * FROM users WHERE email = ?', email.trim().toLowerCase());
    // Sem SMTP a falha é visível para quem pediu; com SMTP, a resposta não revela se a conta existe.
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
      subject: 'Recupere sua senha da Setvia',
      body: `Oi, ${String(row.name)}. Para criar uma senha nova, abra este endereço em até 1 hora:\n${base}/#redefinir=${token}\nSe não foi você, ignore este e-mail.`,
    });
  }

  reset(dto: ResetDto): void {
    const row = this.store.one(
      'SELECT * FROM password_resets WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?',
      tokenHash(dto.token), new Date().toISOString(),
    );
    if (!row) throw new BadRequestException('Esse endereço de recuperação expirou. Peça um novo.');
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
  @ApiOperation({ summary: 'Crio minha conta de dono de clube ou de jogador' })
  register(@Body() dto: RegisterDto, @Res({ passthrough: true }) res: Response) {
    const { user, token } = this.auth.register(dto);
    setSessionCookie(res, token);
    return { user };
  }

  @Post('login')
  @HttpCode(200)
  @UseGuards(RateLimitGuard)
  @ApiOperation({ summary: 'Entro na minha conta' })
  login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response) {
    const { user, token } = this.auth.login(dto);
    setSessionCookie(res, token);
    return { user };
  }

  @Post('logout')
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Saio da minha conta' })
  logout(@Res({ passthrough: true }) res: Response) {
    clearSessionCookie(res);
    return { ok: true };
  }

  @Get('me')
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Quem sou eu nesta sessão' })
  me(@CurrentUser() user: SessionUser) {
    return { user };
  }

  @Post('recover')
  @HttpCode(200)
  @UseGuards(RateLimitGuard)
  @ApiOperation({ summary: 'Peço o e-mail para recuperar minha senha' })
  async recover(@Body() dto: RecoverDto) {
    await this.auth.recover(dto.email);
    return { ok: true, message: 'Se esse e-mail tiver conta, o endereço de recuperação já está a caminho.' };
  }

  @Post('reset')
  @HttpCode(200)
  @UseGuards(RateLimitGuard)
  @ApiOperation({ summary: 'Defino minha senha nova com o endereço do e-mail' })
  reset(@Body() dto: ResetDto) {
    this.auth.reset(dto);
    return { ok: true };
  }
}

@Module({ controllers: [AuthController], providers: [AuthService], exports: [AuthService] })
export class AuthModule {}
