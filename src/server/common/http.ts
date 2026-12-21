import {
  ArgumentsHost, CanActivate, Catch, ExceptionFilter, ExecutionContext,
  HttpException, Injectable, SetMetadata, UnauthorizedException, ForbiddenException,
  createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { Inject } from '@nestjs/common';
import { DatabaseService } from './db';
import { tokenHash } from './crypto';

export interface SessionUser {
  id: number;
  name: string;
  email: string;
  role: 'owner' | 'player';
  phone: string;
  avatar: string | null;
}

export type AuthedRequest = Request & { user?: SessionUser; rawBody?: Buffer };

export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): SessionUser => {
  return ctx.switchToHttp().getRequest<AuthedRequest>().user as SessionUser;
});

export function cookieValue(req: Request, name: string): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return decodeURIComponent(rest.join('='));
  }
  return null;
}

/** Mantido como setvia_session por compatibilidade com sessões já emitidas. */
export const SESSION_COOKIE = 'setvia_session';

export function setSessionCookie(res: Response, token: string): void {
  const secure = process.env.COOKIE_SECURE === '1' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${30 * 86_400}${secure}`);
}

export function clearSessionCookie(res: Response): void {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`);
}

export function resolveSessionUser(store: DatabaseService, req: Request): SessionUser | null {
  const token = cookieValue(req, SESSION_COOKIE);
  if (!token) return null;
  const row = store.one(
    `SELECT u.id, u.name, u.email, u.role, u.phone, u.avatar FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ?`,
    tokenHash(token), new Date().toISOString(),
  );
  if (!row) return null;
  return {
    id: Number(row.id), name: String(row.name), email: String(row.email),
    role: row.role as SessionUser['role'],
    phone: String(row.phone ?? ''),
    avatar: row.avatar ? String(row.avatar) : null,
  };
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(@Inject(DatabaseService) private readonly store: DatabaseService) {}

  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const token = cookieValue(req, SESSION_COOKIE);
    if (!token) throw new UnauthorizedException('É necessário entrar na conta para continuar.');
    const user = resolveSessionUser(this.store, req);
    if (!user) throw new UnauthorizedException('Sessão expirada. Entre novamente.');
    req.user = user;
    return true;
  }
}

export const Roles = (...roles: Array<SessionUser['role']>) => SetMetadata('roles', roles);

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(@Inject(Reflector) private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<Array<SessionUser['role']>>('roles', [ctx.getHandler(), ctx.getClass()]);
    if (!roles || roles.length === 0) return true;
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    if (!req.user || !roles.includes(req.user.role)) {
      throw new ForbiddenException('Esta conta não tem acesso a esta área.');
    }
    return true;
  }
}

/** Rate limit em memória por IP+rota para login, cadastro e recuperação. */
@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly hits = new Map<string, number[]>();

  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<Request>();
    const limit = Number(process.env.RATE_LIMIT_PER_MINUTE ?? 20);
    const key = `${req.ip ?? 'local'}:${req.path}`;
    const now = Date.now();
    const recent = (this.hits.get(key) ?? []).filter((at) => now - at < 60_000);
    if (recent.length >= limit) {
      throw new HttpException('Muitas tentativas seguidas. Aguarde um minuto e tente novamente.', 429);
    }
    recent.push(now);
    this.hits.set(key, recent);
    return true;
  }
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    if (exception instanceof HttpException) {
      const body = exception.getResponse();
      const message = typeof body === 'string' ? body : (body as { message?: string | string[] }).message;
      res.status(exception.getStatus()).json({ error: Array.isArray(message) ? message[0] : message ?? 'Não foi possível concluir.' });
      return;
    }
    res.status(500).json({ error: 'Falha interna temporária. Tente novamente em instantes.' });
  }
}
