/* ============================================================================
 * Service Worker de la demo de Web Push
 * ----------------------------------------------------------------------------
 * Un Service Worker es un script que el NAVEGADOR mantiene registrado aunque la
 * página esté cerrada. Por eso puede despertarse cuando llega un push: el servidor
 * le habla al "push service" (FCM / Mozilla / Apple) y este despierta a este archivo.
 *
 * No tiene acceso al DOM (no hay `document`): solo recibe eventos.
 * Eventos que usamos:  install · activate · push · notificationclick
 * ========================================================================== */

// ── Ciclo de vida ───────────────────────────────────────────────────────────
// skipWaiting + clients.claim: una versión nueva de este archivo toma el control
// de inmediato (útil mientras se edita durante la demo).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

// ── EVENTO `push` · llega un mensaje del servidor ───────────────────────────
// `event.waitUntil(promesa)` le dice al navegador: "no me apagues hasta terminar".
// Sin esto el SW podría morir antes de mostrar la notificación o enviar el ack.
self.addEventListener('push', (event) => {
  event.waitUntil(mostrarYConfirmar(event));
});

async function mostrarYConfirmar(event) {
  const datos = leerPayload(event);

  // 1) MOSTRAR la notificación.
  //    Regla de oro (userVisibleOnly): cada push DEBE terminar en una notificación
  //    visible. Si no, el navegador (sobre todo Safari/iOS) revoca la suscripción.
  await self.registration.showNotification(datos.title || 'Notificación', {
    body: datos.body || '',
    icon: datos.icon || '/icons/icon-192.png', // imagen grande de la notificación
    badge: '/icons/badge-96.png', // icono pequeño monocromo de la barra de estado (Android)
    actions: datos.actions || [], // botones [Sí] [No] — solo si el payload los trae
    // `data` viaja con la notificación hasta el evento de clic, aunque el SW se haya apagado.
    data: { url: datos.url || '/', mid: datos.mid, sid: datos.sid },
  });

  // 2) CONFIRMAR la entrega (ack). El servidor mide la latencia con SU reloj.
  await confirmarEntrega(datos);
}

// El payload llega cifrado de punta a punta; el navegador ya lo descifró por nosotros.
// Es un JSON pequeño: el límite de un push es ~4 KB.
function leerPayload(event) {
  if (!event.data) return {};
  try {
    return event.data.json();
  } catch {
    return { body: event.data.text() }; // por si alguien manda texto plano (p. ej. DevTools)
  }
}

// ── ACK · confirmación de entrega ───────────────────────────────────────────
// Un push service solo te dice "lo acepté" (HTTP 201). Que de verdad llegó al
// dispositivo solo lo sabe el dispositivo: por eso el SW avisa con este POST.
async function confirmarEntrega({ mid, sid }) {
  if (!mid || !sid) return;
  try {
    await fetch('/api/ack', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mid, sid }),
      keepalive: true,
    });
  } catch {
    // Sin red: no pasa nada, solo se pierde la medición de esta notificación.
  }
}

// ── EVENTO `notificationclick` · el usuario toca la notificación ────────────
// `event.action` vale '' si tocó el CUERPO, o el id de la acción ('si' | 'no')
// si tocó uno de los botones definidos en el payload.
self.addEventListener('notificationclick', (event) => {
  event.notification.close(); // cierra la notificación (si no, se queda en la bandeja)
  const { url, mid, sid } = event.notification.data || {};

  if (event.action === 'si' || event.action === 'no') {
    // ACCIÓN: responder sin abrir la app.
    event.waitUntil(enviarRespuesta({ mid, sid, respuesta: event.action }));
  } else {
    // CUERPO: deep link → abre (o reutiliza) la pestaña con la URL del payload.
    event.waitUntil(abrirUrl(url || '/'));
  }
});

async function enviarRespuesta({ mid, sid, respuesta }) {
  try {
    await fetch('/api/respuesta', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mid, sid, respuesta }),
      keepalive: true,
    });
  } catch {
    // Sin red: la respuesta se pierde. (En una app real se reintentaría con Background Sync.)
  }
}

// Deep link inteligente: reutiliza una pestaña abierta en vez de crear una nueva cada vez.
async function abrirUrl(ruta) {
  const destino = new URL(ruta, self.location.origin).href;
  const ventanas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });

  // a) ¿Ya hay una pestaña exactamente en esa URL? → solo la traemos al frente.
  for (const ventana of ventanas) {
    if (ventana.url === destino && 'focus' in ventana) return ventana.focus();
  }
  // b) ¿Hay alguna pestaña de esta app abierta? → la llevamos a la URL del deep link.
  for (const ventana of ventanas) {
    if (new URL(ventana.url).origin === self.location.origin && 'navigate' in ventana) {
      try {
        await ventana.focus();
        return await ventana.navigate(destino);
      } catch {
        break; // algunos navegadores no permiten navigate(): abrimos una nueva
      }
    }
  }
  // c) No hay ninguna → abrimos una ventana nueva.
  return self.clients.openWindow(destino);
}
