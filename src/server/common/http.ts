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

export const SESSION_COOKIE = 'setvia_session';

export function setSessionCookie(res: Response, token: string): void {
  const secure = process.env.COOKIE_SECURE === '1' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${30 * 86_400}${secure}`);
}

export function clearSessionCookie(res: Response): void {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`);
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(@Inject(DatabaseService) private readonly store: DatabaseService) {}

  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const token = cookieValue(req, SESSION_COOKIE);
    if (!token) throw new UnauthorizedException('Entre na sua conta para continuar.');
    const row = this.store.one(
      `SELECT u.id, u.name, u.email, u.role FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`,
      tokenHash(token), new Date().toISOString(),
    );
    if (!row) throw new UnauthorizedException('Sua sessão expirou. Entre de novo.');
    req.user = { id: Number(row.id), name: String(row.name), email: String(row.email), role: row.role as SessionUser['role'] };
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
      throw new ForbiddenException('Sua conta não tem acesso a esta parte.');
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
      throw new HttpException('Muitas tentativas seguidas. Espere um minuto e tente de novo.', 429);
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
    res.status(500).json({ error: 'Algo falhou aqui dentro. Tente de novo em instantes.' });
  }
}
