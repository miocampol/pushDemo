import { join } from 'node:path';
import { Controller, Get, Header } from '@nestjs/common';
import { renderizar } from './common/plantillas';
import { AppConfig } from './config/app-config';

/** Páginas públicas de la PWA. Son plantillas para que APP_NAME se cambie en un solo lugar (.env). */
@Controller()
export class PagesController {
  constructor(private readonly config: AppConfig) {}

  private pagina(archivo: string): string {
    return renderizar(join(this.config.rootDir, 'views', archivo), {
      APP_NAME: this.config.appName,
      THEME_COLOR: this.config.themeColor,
    });
  }

  @Get()
  @Header('Content-Type', 'text/html; charset=utf-8')
  inicio(): string {
    return this.pagina('index.html');
  }

  /** Respaldo para iOS (donde los botones de la notificación no funcionan). */
  @Get('encuesta')
  @Header('Content-Type', 'text/html; charset=utf-8')
  encuesta(): string {
    return this.pagina('encuesta.html');
  }

  /** Manifest dinámico: nombre y color salen de .env. Es lo que hace la app instalable. */
  @Get('manifest.json')
  @Header('Content-Type', 'application/manifest+json; charset=utf-8')
  manifest() {
    const { appName, themeColor } = this.config;
    return {
      id: '/',
      name: appName,
      short_name: appName.slice(0, 12),
      description: 'Demo de notificaciones push',
      lang: 'es',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      background_color: '#04090b',
      theme_color: themeColor,
      icons: [
        { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
        { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
      ],
    };
  }

  /** El navegador necesita la llave PÚBLICA VAPID para crear la suscripción. */
  @Get('api/config')
  @Header('Cache-Control', 'no-store')
  configuracion() {
    return { appName: this.config.appName, vapidPublicKey: this.config.vapidPublicKey };
  }

  /** Para que Render (o tú) compruebe que el servidor está despierto. */
  @Get('health')
  @Header('Content-Type', 'text/plain; charset=utf-8')
  salud(): string {
    return 'ok';
  }
}
