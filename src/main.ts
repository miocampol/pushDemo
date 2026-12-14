import './config/load-env'; // debe ir primero: carga .env antes de leer la configuración
import { join } from 'node:path';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { AppConfig } from './config/app-config';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { abortOnError: false });
  const config = app.get(AppConfig);

  // Detrás de Render o del túnel de Cloudflare el HTTPS lo termina el proxy:
  // "trust proxy" hace que req.protocol sea "https" y las cookies "secure" funcionen.
  app.set('trust proxy', true);

  // La PWA (HTML/CSS/JS vanilla) se sirve como archivos estáticos desde /public.
  // El Service Worker nunca debe quedarse en caché, o los cambios no se verían.
  app.useStaticAssets(join(config.rootDir, 'public'), {
    index: false,
    setHeaders: (res, ruta) => {
      if (ruta.endsWith('sw.js')) res.setHeader('Cache-Control', 'no-cache');
    },
  });

  app.enableShutdownHooks(); // al apagar, se vuelcan suscripciones y estadísticas al JSON
  await app.listen(config.port, '0.0.0.0');

  const base = config.publicUrl || `http://localhost:${config.port}`;
  console.log(`\n  ${config.appName} listo`);
  console.log(`  App pública : ${base}/`);
  console.log(`  Panel       : ${base}/admin?token=${config.adminToken}`);
  if (config.adminTokenEfimero) {
    console.log('  (ADMIN_TOKEN no está definido: este token cambia en cada arranque. Ejecuta `npm run vapid` para fijar uno.)');
  }
  console.log('');
}

bootstrap().catch((error: Error) => {
  console.error(`\n❌ No pude arrancar: ${error.message}\n`);
  process.exit(1);
});
