import { BadRequestException, Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import type { PushSubscription } from 'web-push';
import { comoObjeto, texto } from '../common/validacion';
import { AppConfig } from '../config/app-config';
import { SubscriptionsService } from './subscriptions.service';
import { PLATAFORMAS, Plataforma } from './subscriptions.types';

/**
 * Esta ruta es pública y el servidor luego hará POST al endpoint que reciba.
 * Para que nadie use la demo como "trampolín" hacia cualquier URL, solo aceptamos
 * los dominios de los push services reales (FCM, Mozilla, Apple, Windows).
 */
const HOSTS_PUSH_PERMITIDOS = ['googleapis.com', 'push.services.mozilla.com', 'push.apple.com', 'notify.windows.com'];

@Controller('api')
export class SubscriptionsController {
  constructor(
    private readonly subs: SubscriptionsService,
    private readonly config: AppConfig,
  ) {}

  /** PASO 1 · Suscripción: el navegador nos entrega su PushSubscription y la guardamos. */
  @Post('suscribir')
  @HttpCode(200)
  suscribir(@Body() body: unknown) {
    const datos = comoObjeto(body);
    const nombre = texto(datos.nombre, 40) || 'invitado';
    const plataforma = datos.plataforma as Plataforma;
    if (!PLATAFORMAS.includes(plataforma)) throw new BadRequestException('Plataforma no válida');

    const suscripcion = this.validarSuscripcion(datos.suscripcion);
    const guardado = this.subs.guardar(nombre, plataforma, suscripcion);
    return { ok: true, id: guardado.id };
  }

  /** La app del público pregunta si el servidor todavía la conoce (por ejemplo, tras "Reiniciar demo"). */
  @Get('suscripcion/estado')
  estado(@Query('sid') sid?: string) {
    return { suscrito: typeof sid === 'string' && this.subs.existe(sid) };
  }

  private validarSuscripcion(valor: unknown): PushSubscription {
    const s = comoObjeto(valor);
    const claves = comoObjeto(s.keys);
    const endpoint = typeof s.endpoint === 'string' ? s.endpoint : '';
    const p256dh = typeof claves.p256dh === 'string' ? claves.p256dh : '';
    const auth = typeof claves.auth === 'string' ? claves.auth : '';

    if (!endpoint || endpoint.length > 2048 || !p256dh || !auth || p256dh.length > 256 || auth.length > 256) {
      throw new BadRequestException('Suscripción incompleta');
    }
    let url: URL;
    try {
      url = new URL(endpoint);
    } catch {
      throw new BadRequestException('Endpoint no válido');
    }
    const hostPermitido = HOSTS_PUSH_PERMITIDOS.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`));
    if (url.protocol !== 'https:' || (!hostPermitido && !this.config.permitirCualquierEndpoint)) {
      throw new BadRequestException('El endpoint no pertenece a un push service conocido');
    }
    return { endpoint, keys: { p256dh, auth } };
  }
}
