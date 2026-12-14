import { createHash, timingSafeEqual } from 'node:crypto';
import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { AppConfig } from '../config/app-config';

export const COOKIE_ADMIN = 'admin_token';

/** Lee una cookie sin depender de cookie-parser. */
function leerCookie(cabecera: string | undefined, nombre: string): string | undefined {
  if (!cabecera) return undefined;
  for (const par of cabecera.split(';')) {
    const [k, ...resto] = par.trim().split('=');
    if (k === nombre) {
      try {
        return decodeURIComponent(resto.join('='));
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

/** El token puede venir en la URL (?token=), en una cabecera (x-admin-token) o en la cookie que dejamos al entrar. */
export function tokenDe(req: Request): string | undefined {
  const cabecera = req.header('x-admin-token');
  const consulta = typeof req.query.token === 'string' ? req.query.token : undefined;
  return cabecera ?? consulta ?? leerCookie(req.headers.cookie, COOKIE_ADMIN);
}

/** Compara en tiempo constante (evita ataques por tiempo de respuesta). */
function iguales(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
}

/** Protege el panel y todas las rutas /api/admin/*. */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly config: AppConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const token = tokenDe(req);
    if (!token || !iguales(token, this.config.adminToken)) {
      throw new UnauthorizedException('Token de administrador inválido o ausente');
    }
    return true;
  }
}
