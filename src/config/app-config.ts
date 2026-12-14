import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { Global, Injectable, Module } from '@nestjs/common';

/** Toda la configuración sale de variables de entorno (.env en local, panel de Render en la nube). */
@Injectable()
export class AppConfig {
  readonly port = Number(process.env.PORT) || 3000;

  /** Nombre de la PWA. Se cambia con APP_NAME en .env. */
  readonly appName = process.env.APP_NAME?.trim() || 'PushDemo';
  readonly themeColor = process.env.THEME_COLOR?.trim() || '#0f766e';

  /** Llaves VAPID: identifican a TU servidor ante el push service (FCM, Mozilla, Apple...). */
  readonly vapidPublicKey = process.env.VAPID_PUBLIC_KEY?.trim() ?? '';
  readonly vapidPrivateKey = process.env.VAPID_PRIVATE_KEY?.trim() ?? '';
  readonly vapidSubject = process.env.VAPID_SUBJECT?.trim() || 'mailto:demo@example.com';

  /** Token del panel /admin. Si no hay uno en .env se genera uno aleatorio por arranque. */
  readonly adminToken = process.env.ADMIN_TOKEN?.trim() || randomBytes(9).toString('base64url');
  readonly adminTokenEfimero = !process.env.ADMIN_TOKEN?.trim();

  /** URL pública con la que los celulares abren la app (la del QR). Puede quedar vacía. */
  readonly publicUrl = (process.env.PUBLIC_URL?.trim() || process.env.RENDER_EXTERNAL_URL?.trim() || '').replace(/\/+$/, '');

  /** Solo para pruebas locales: acepta endpoints de push que no sean los de los navegadores reales. */
  readonly permitirCualquierEndpoint = process.env.PUSH_PERMITIR_CUALQUIER_ENDPOINT === 'true';

  readonly dataDir = process.env.DATA_DIR?.trim() || join(process.cwd(), 'data');

  /** Raíz del proyecto (dist/config -> dist -> raíz). De aquí cuelgan /public y /views. */
  readonly rootDir = join(__dirname, '..', '..');

  constructor() {
    if (!this.vapidPublicKey || !this.vapidPrivateKey) {
      throw new Error(
        'Faltan las llaves VAPID. Ejecuta `npm run vapid` (las guarda en .env) o define VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY.',
      );
    }
  }
}

@Global()
@Module({ providers: [AppConfig], exports: [AppConfig] })
export class ConfigModule {}
