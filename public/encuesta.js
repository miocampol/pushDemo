/* Pantalla /encuesta: respaldo para dispositivos donde los botones de la notificación no funcionan (iOS). */
const $ = (id) => document.getElementById(id);

const params = new URLSearchParams(location.search);
const mid = params.get('mid') || undefined; // encuesta concreta (viene en el deep link de la notificación)

function leerLocal(clave) {
  try { return localStorage.getItem(clave); } catch { return null; }
}
const sid = params.get('sid') || leerLocal('pushdemo.sid');
const nombre = leerLocal('pushdemo.nombre') || 'tú';

const estado = $('estado');
function mostrarEstado(texto, tipo = '') {
  estado.textContent = texto;
  estado.className = `estado ${tipo}`.trim();
}

async function cargarPregunta() {
  try {
    const r = await fetch('/api/encuesta', { cache: 'no-store' });
    const datos = await r.json();
    $('pregunta').textContent = datos.activa
      ? datos.pregunta.replace(/\{nombre\}/gi, () => nombre)
      : 'Todavía no hay una encuesta activa.';
  } catch {
    $('pregunta').textContent = 'No pude cargar la encuesta.';
  }
}

async function responder(respuesta) {
  if (!sid) {
    mostrarEstado('Primero activa las notificaciones en la pantalla principal', 'aviso');
    return;
  }
  try {
    const r = await fetch('/api/respuesta', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mid, sid, respuesta }),
    });
    const datos = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(datos.message || `Error ${r.status}`);
    mostrarEstado(`¡Gracias! Respondiste: ${respuesta === 'si' ? 'Sí' : 'No'}`, 'ok');
  } catch (error) {
    mostrarEstado(error.message, 'error');
  }
}

$('btn-si').addEventListener('click', () => responder('si'));
$('btn-no').addEventListener('click', () => responder('no'));
cargarPregunta();
