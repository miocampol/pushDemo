import { join } from 'node:path';
import { Controller, Get, Header, HttpCode, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import * as QRCode from 'qrcode';
import { AdminGuard, COOKIE_ADMIN } from '../common/admin.guard';
import { renderizar } from '../common/plantillas';
import { AppConfig } from '../config/app-config';
import { StatsService } from '../stats/stats.service';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';

/** URL con la que los celulares deben abrir la app: PUBLIC_URL, o la que el propio panel está usando. */
function urlPublica(config: AppConfig, req: Request): string {
  return config.publicUrl || `${req.protocol}://${req.get('host')}`;
}

/** GET /admin — la página del presentador. */
@Controller('admin')
@UseGuards(AdminGuard)
export class AdminPageController {
  constructor(private readonly config: AppConfig) {}

  @Get()
  pagina(@Req() req: Request, @Res() res: Response): void {
    // Entrada con /admin?token=XXX: guardamos el token en una cookie y limpiamos la URL,
    // así el proyector no muestra el token y el público no puede copiarlo.
    if (typeof req.query.token === 'string') {
      res.cookie(COOKIE_ADMIN, req.query.token, {
        httpOnly: true,
        sameSite: 'strict',
        secure: req.secure,
        maxAge: 12 * 60 * 60 * 1000,
      });
      res.redirect('/admin');
      return;
    }
    const html = renderizar(join(this.config.rootDir, 'views', 'admin.html'), {
      APP_NAME: this.config.appName,
      THEME_COLOR: this.config.themeColor,
    });
    res.type('html').send(html);
  }
}

/** API del panel: lo que consulta el polling de 2 s y los botones de reinicio / QR. */
@Controller('api/admin')
@UseGuards(AdminGuard)
export class AdminApiController {
  constructor(
    private readonly config: AppConfig,
    private readonly subs: SubscriptionsService,
    private readonly stats: StatsService,
  ) {}

  /** El panel pregunta cada 2 s ("pull"). Las notificaciones, en cambio, las EMPUJA el servidor ("push"). */
  @Get('estado')
  @Header('Cache-Control', 'no-store')
  estado(@Req() req: Request) {
    return {
      appName: this.config.appName,
      publicUrl: urlPublica(this.config, req),
      suscripciones: this.subs.conteo(),
      envio: this.stats.vistaUltimoEnvio(),
      encuesta: this.stats.vistaEncuesta(),
    };
  }

  /** Botón "Reiniciar demo": borra suscripciones y estadísticas. */
  @Post('reiniciar')
  @HttpCode(200)
  reiniciar() {
    this.subs.vaciar();
    this.stats.reiniciar();
    return { ok: true };
  }

  /** QR como SVG, generado en el servidor (nítido a cualquier tamaño en el proyector). */
  @Get('qr.svg')
  async qr(@Query('url') url: string | undefined, @Req() req: Request, @Res() res: Response): Promise<void> {
    let destino = urlPublica(this.config, req);
    if (typeof url === 'string' && url.length <= 300 && /^https?:\/\//i.test(url)) destino = url;
    const svg = await QRCode.toString(destino, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' });
    res.set('Cache-Control', 'no-store').type('image/svg+xml').send(svg);
  }
}
