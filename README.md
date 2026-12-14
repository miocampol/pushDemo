# PushDemo · Demo en vivo de Web Push

NestJS + `web-push` (VAPID) + PWA en JS vanilla. Orden de la demo:
**suscripción → envío → entrega → acción → segmentación**.

## 1. Instalar y generar llaves

```bash
npm install
npm run vapid      # crea .env con llaves VAPID + ADMIN_TOKEN (no pisa llaves existentes; --force para regenerar)
npm run icons      # opcional: regenera los íconos (usa THEME_COLOR)
```

Edita `.env` para cambiar el nombre de la app (`APP_NAME`), el color (`THEME_COLOR`) y poner un correo real en `VAPID_SUBJECT`.

## 2. Correr en local

```bash
npm run start:dev
```
La consola imprime la URL del panel: `http://localhost:3000/admin?token=...`.
Al entrar, el token pasa a una cookie y desaparece de la URL (el proyector no lo muestra).
`localhost` sirve para probar push en tu portátil, pero **los celulares necesitan HTTPS** → sección 3.

Verificación sin celulares (push service simulado): `npm run build && npm run test:humo`.

## 3. HTTPS

### Opción A · Túnel de Cloudflare (local)
```bash
winget install --id Cloudflare.cloudflared      # una vez
cloudflared tunnel --url http://localhost:3000
```
Te da `https://algo.trycloudflare.com` (cambia en cada arranque). **Abre el panel desde esa URL**
(`https://algo.trycloudflare.com/admin?token=...`): el QR se genera solo. O escribe la URL en el campo bajo el QR / pon `PUBLIC_URL` en `.env`.

### Opción B · Render
1. Sube el proyecto a GitHub y crea un *Web Service* (o usa `render.yaml`).
2. Build: `npm install --include=dev && npm run build` · Start: `npm run start:prod`.
3. Variables: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `ADMIN_TOKEN`, `APP_NAME`.
4. Render define `RENDER_EXTERNAL_URL` solo; el QR usa esa URL.

⚠ En el plan gratis el servicio se duerme tras ~15 min y **el disco es efímero**: al reiniciar se pierden las suscripciones y el público debe volver a suscribirse. Despiértalo (`/health`) y suscribe a todos poco antes de empezar.

## 4. Checklist con 5–10 celulares (haz esto 1 día antes)

- [ ] `npm run build && npm run test:humo` pasa completo.
- [ ] La URL pública abre por HTTPS desde datos móviles (no solo wifi).
- [ ] Android/Chrome: escanear QR, nombre, activar, aceptar permiso → "Suscrito ✅".
- [ ] iPhone (iOS 16.4+): Safari → Compartir → *Agregar a pantalla de inicio* → abrir desde el ícono → activar.
- [ ] Panel: contador y desglose por plataforma coinciden con los celulares.
- [ ] "Notificación de prueba" llega a todos; "Entregado a X/Y" = Y.
- [ ] Encuesta: en Android los botones Sí/No cuentan; en iPhone tocar el cuerpo abre `/encuesta` y cuenta.
- [ ] Segmentación: "Solo iOS" no suena en Android y viceversa.
- [ ] Un celular con modo ahorro de batería / sin red recibe (o no) según el TTL de 60 s.
- [ ] Desinstalar/revocar permiso en un celular → enviar → aparece "suscripción expirada eliminada".
- [ ] **Reiniciar demo** y comprobar que los celulares piden suscribirse de nuevo (botón activo, no "Suscrito").
- [ ] Panel en el proyector: letra legible, QR escaneable a 3–4 m.

## Estructura

```
src/  config · common · subscriptions · push · stats · admin
public/  sw.js, app.js, encuesta.js, styles.css, icons/
views/   index.html, encuesta.html, admin.html (plantillas con {{APP_NAME}})
scripts/ generate-vapid.js, make-icons.js, prueba-humo.js
```
