/* ============================================================================
 * App del público · flujo de SUSCRIPCIÓN
 *   1) pedir permiso (solo al tocar el botón)
 *   2) registrar el Service Worker
 *   3) crear la suscripción con la llave pública VAPID
 *   4) enviar la suscripción al backend
 * ========================================================================== */
const $ = (id) => document.getElementById(id);
const CLAVE_NOMBRE = 'pushdemo.nombre';
const CLAVE_SID = 'pushdemo.sid';

const campoNombre = $('nombre');
const boton = $('activar');
const estado = $('estado');
const ayudaIos = $('ayuda-ios');

let config = null;

function mostrarEstado(texto, tipo = '') {
  estado.textContent = texto;
  estado.className = `estado ${tipo}`.trim();
}

// localStorage puede fallar (modo privado); la demo debe seguir funcionando sin él.
function leerLocal(clave) {
  try { return localStorage.getItem(clave); } catch { return null; }
}
function guardarLocal(clave, valor) {
  try { localStorage.setItem(clave, valor); } catch { /* no pasa nada */ }
}

// ── Detección del entorno ──────────────────────────────────────────────────
function detectarPlataforma() {
  const ua = navigator.userAgent;
  const esIpadOS = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1; // iPad que se hace pasar por Mac
  if (/iPhone|iPad|iPod/.test(ua) || esIpadOS) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'desktop';
}

// ¿Está abierta desde el ícono de la pantalla de inicio? (en iOS solo así funciona Web Push)
function estaInstalada() {
  return navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
}

// ¿Navegador dentro de otra app (WhatsApp, Instagram, lector de QR...)? Ahí Android bloquea las notificaciones.
function esNavegadorEmbebido() {
  return /; wv\)|FBAN|FBAV|Instagram|Line\/|WhatsApp|GSA\//i.test(navigator.userAgent);
}

const AYUDA_DENEGADO = 'Permiso denegado. Toca el candado 🔒 junto a la dirección → Permisos → Notificaciones → Permitir, y recarga la página.';

function soportaPush() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

// ── Utilidades de la llave VAPID ───────────────────────────────────────────
// La llave pública llega en base64 "url-safe"; pushManager.subscribe la necesita en bytes.
function urlBase64AUint8Array(base64) {
  const relleno = '='.repeat((4 - (base64.length % 4)) % 4);
  const normal = (base64 + relleno).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(normal), (c) => c.charCodeAt(0));
}

// Si regeneraste las llaves VAPID, una suscripción vieja deja de servir: hay que recrearla.
function mismaLlave(suscripcion, clave) {
  const actual = suscripcion.options && suscripcion.options.applicationServerKey;
  if (!actual) return true; // el navegador no lo expone: no podemos comprobar
  const bytes = new Uint8Array(actual);
  return bytes.length === clave.length && bytes.every((b, i) => b === clave[i]);
}

// ── Arranque ───────────────────────────────────────────────────────────────
async function iniciar() {
  campoNombre.value = leerLocal(CLAVE_NOMBRE) || '';

  try {
    const r = await fetch('/api/config', { cache: 'no-store' });
    config = await r.json();
  } catch {
    mostrarEstado('No pude contactar al servidor', 'error');
    boton.disabled = true;
    return;
  }
  document.title = config.appName;
  $('titulo').textContent = config.appName;

  // iPhone/iPad: en Safari normal NO existe PushManager. Solo aparece si la app está instalada.
  if (detectarPlataforma() === 'ios' && !estaInstalada()) {
    ayudaIos.hidden = false;
    mostrarEstado('Instala la app para activar las notificaciones', 'aviso');
    boton.disabled = true;
    return;
  }

  if (!window.isSecureContext) {
    mostrarEstado('Push necesita HTTPS (abre la URL segura)', 'error');
    boton.disabled = true;
    return;
  }
  if (!soportaPush()) {
    mostrarEstado('Tu navegador no soporta push', 'error');
    boton.disabled = true;
    return;
  }

  // Registrar el Service Worker NO pide ningún permiso: es seguro hacerlo al cargar.
  try {
    await navigator.serviceWorker.register('/sw.js');
  } catch (error) {
    mostrarEstado(`No pude registrar el Service Worker: ${error.message}`, 'error');
    boton.disabled = true;
    return;
  }

  if (esNavegadorEmbebido()) {
    mostrarEstado('Abre este enlace en Chrome (ahora estás dentro de otra app, que bloquea las notificaciones)', 'aviso');
  }
  if (Notification.permission === 'denied') {
    mostrarEstado(AYUDA_DENEGADO, 'error');
    boton.disabled = true;
    return;
  }
  await sincronizarEstado();
}

// Muestra "Suscrito ✅" solo si el navegador Y el servidor reconocen esta suscripción.
async function sincronizarEstado() {
  if (Notification.permission !== 'granted') return;
  const registro = await navigator.serviceWorker.ready;
  const suscripcion = await registro.pushManager.getSubscription();
  const sid = leerLocal(CLAVE_SID);
  if (suscripcion && sid) {
    const r = await fetch(`/api/suscripcion/estado?sid=${encodeURIComponent(sid)}`)
      .then((resp) => resp.json())
      .catch(() => null);
    if (r && r.suscrito) {
      mostrarEstado('Suscrito ✅', 'ok');
      boton.textContent = 'Actualizar mi nombre';
      return;
    }
  }
  mostrarEstado('Toca el botón para suscribirte', 'aviso'); // p. ej. tras "Reiniciar demo"
}

// ── Al tocar el botón ──────────────────────────────────────────────────────
boton.addEventListener('click', async () => {
  boton.disabled = true;
  try {
    // 1) PERMISO. Se pide AQUÍ, dentro del gesto del usuario (buena práctica: permiso "en contexto").
    //    iOS lo exige: fuera de un toque, requestPermission() falla.
    const permiso = await Notification.requestPermission();
    if (permiso === 'denied') {
      mostrarEstado(esNavegadorEmbebido()
        ? 'Este navegador bloquea las notificaciones. Abre el enlace en Chrome.'
        : AYUDA_DENEGADO, 'error');
      return;
    }
    if (permiso !== 'granted') { // 'default': cerró el cuadro sin responder
      mostrarEstado('No elegiste ninguna opción. Toca de nuevo y pulsa Permitir.', 'aviso');
      return;
    }

    // 2) El Service Worker ya registrado y activo.
    const registro = await navigator.serviceWorker.ready;

    // 3) SUSCRIPCIÓN: el navegador habla con su push service y devuelve el "endpoint" único + llaves.
    //    userVisibleOnly:true = prometemos mostrar una notificación por cada push (obligatorio).
    const clave = urlBase64AUint8Array(config.vapidPublicKey);
    let suscripcion = await registro.pushManager.getSubscription();
    if (suscripcion && !mismaLlave(suscripcion, clave)) {
      await suscripcion.unsubscribe();
      suscripcion = null;
    }
    if (!suscripcion) {
      suscripcion = await registro.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: clave });
    }

    // 4) Enviamos la suscripción al backend junto con el nombre y la plataforma.
    const nombre = campoNombre.value.trim();
    const respuesta = await fetch('/api/suscribir', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nombre, plataforma: detectarPlataforma(), suscripcion: suscripcion.toJSON() }),
    });
    const datos = await respuesta.json().catch(() => ({}));
    if (!respuesta.ok) throw new Error(datos.message || `El servidor respondió ${respuesta.status}`);

    guardarLocal(CLAVE_NOMBRE, nombre);
    guardarLocal(CLAVE_SID, datos.id); // /encuesta usa este id para identificar el dispositivo
    mostrarEstado('Suscrito ✅', 'ok');
    boton.textContent = 'Actualizar mi nombre';
  } catch (error) {
    mostrarEstado(`No se pudo suscribir: ${error.message}`, 'error');
  } finally {
    boton.disabled = false;
  }
});

iniciar();
