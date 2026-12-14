#!/usr/bin/env node
/**
 * npm run test:humo   (antes: npm run build)
 *
 * Prueba de extremo a extremo SIN celulares: levanta el servidor real en un puerto libre y un
 * "push service" falso (HTTPS) que se comporta como FCM/Apple: recibe el mensaje cifrado, lo descifra
 * con la llave del dispositivo simulado y responde 201 / 410 / 500. Los dispositivos simulados hacen
 * lo mismo que el Service Worker: POST /api/ack y POST /api/respuesta.
 *
 * Sirve para comprobar que TODO el backend funciona antes de probar con celulares reales.
 * No toca tus datos: usa una carpeta temporal y un token propio.
 */
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const https = require('node:https');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const ece = require('http_ece');

const raiz = path.join(__dirname, '..');
const TOKEN = 'token-de-prueba';
const resultados = [];

// ── Mini framework de comprobaciones ───────────────────────────────────────
function comprobar(descripcion, condicion, detalle = '') {
  resultados.push({ descripcion, ok: !!condicion });
  console.log(`  ${condicion ? '✔' : '✘'} ${descripcion}${!condicion && detalle ? `  → ${detalle}` : ''}`);
}
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const b64url = (buf) => buf.toString('base64url');

function puertoLibre() {
  return new Promise((resolve) => {
    const s = net.createServer().listen(0, () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

// ── Push service falso + dispositivos simulados ────────────────────────────
const dispositivos = new Map(); // nombre -> estado del dispositivo
let puertoPush;
let base; // URL del servidor de la demo

function crearDispositivo(nombre, plataforma, comportamiento = 'ok') {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  const d = {
    nombre, plataforma, comportamiento, ecdh, auth,
    endpoint: `https://localhost:${puertoPush}/push/${nombre}`,
    recibidos: [], cabeceras: null, sid: null,
    claves: { p256dh: b64url(ecdh.getPublicKey()), auth: b64url(auth) },
  };
  dispositivos.set(nombre, d);
  return d;
}

function iniciarPushServiceFalso() {
  const opciones = {
    key: fs.readFileSync(path.join(__dirname, 'fixtures', 'push-simulado-key.pem')),
    cert: fs.readFileSync(path.join(__dirname, 'fixtures', 'push-simulado-cert.pem')),
  };
  const servidor = https.createServer(opciones, (req, res) => {
    const nombre = req.url.split('/').pop();
    const d = dispositivos.get(nombre);
    const trozos = [];
    req.on('data', (t) => trozos.push(t));
    req.on('end', () => {
      if (!d) { res.writeHead(404).end(); return; }
      d.cabeceras = req.headers;
      if (d.comportamiento === 'gone') { res.writeHead(410).end('gone'); return; }
      if (d.comportamiento === 'error') { res.writeHead(500).end('boom'); return; }
      // Descifrado real (RFC 8291 / aes128gcm) con la llave privada del "celular".
      const claro = ece.decrypt(Buffer.concat(trozos), { version: 'aes128gcm', privateKey: d.ecdh, authSecret: d.auth });
      const payload = JSON.parse(claro.toString('utf8'));
      d.recibidos.push(payload);
      res.writeHead(201).end();
      // Lo que haría el Service Worker al recibir el push: confirmar la entrega.
      setTimeout(() => api('/api/ack', 'POST', { mid: payload.mid, sid: payload.sid }), 40 + Math.random() * 60);
    });
  });
  return new Promise((resolve) => servidor.listen(0, () => resolve(servidor)));
}

// ── Cliente HTTP de la demo ────────────────────────────────────────────────
async function api(ruta, metodo = 'GET', cuerpo, admin = false) {
  const r = await fetch(base + ruta, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', ...(admin ? { 'x-admin-token': TOKEN } : {}) },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  const texto = await r.text();
  let datos; try { datos = JSON.parse(texto); } catch { datos = texto; }
  return { status: r.status, datos, cabeceras: r.headers };
}
const admin = (ruta, metodo = 'GET', cuerpo) => api(ruta, metodo, cuerpo, true);

async function suscribir(d, nombre = d.nombre) {
  const r = await api('/api/suscribir', 'POST', {
    nombre, plataforma: d.plataforma, suscripcion: { endpoint: d.endpoint, keys: d.claves },
  });
  d.sid = r.datos.id;
  return r;
}

// ── Servidor de la demo (proceso hijo) ─────────────────────────────────────
function arrancarServidor(puerto, dataDir, { permitirCualquierEndpoint = true } = {}) {
  const hijo = spawn(process.execPath, [path.join(raiz, 'dist', 'main.js')], {
    cwd: raiz,
    env: {
      ...process.env,
      PORT: String(puerto), DATA_DIR: dataDir, ADMIN_TOKEN: TOKEN,
      // acepta el push service falso (en modo normal solo se aceptan FCM, Mozilla, Apple y Windows)
      PUSH_PERMITIR_CUALQUIER_ENDPOINT: String(permitirCualquierEndpoint),
      NODE_TLS_REJECT_UNAUTHORIZED: '0', // el certificado del push service falso es autofirmado
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let salida = '';
  hijo.stdout.on('data', (t) => (salida += t));
  hijo.stderr.on('data', (t) => (salida += t));
  hijo.log = () => salida;
  return hijo;
}
async function esperarServidor() {
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(`${base}/health`)).ok) return true; } catch { /* aún no */ }
    await dormir(250);
  }
  return false;
}
function detener(hijo) {
  return new Promise((resolve) => { hijo.once('exit', resolve); hijo.kill(); setTimeout(resolve, 2000); });
}

// ── Escenario ──────────────────────────────────────────────────────────────
async function main() {
  if (!fs.existsSync(path.join(raiz, 'dist', 'main.js'))) {
    console.error('Falta compilar: ejecuta `npm run build` y vuelve a intentar.');
    process.exit(2);
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pushdemo-humo-'));
  const pushServer = await iniciarPushServiceFalso();
  puertoPush = pushServer.address().port;
  const puerto = await puertoLibre();
  base = `http://127.0.0.1:${puerto}`;

  let servidor = arrancarServidor(puerto, dataDir);
  try {
    console.log('\nServidor');
    const arriba = await esperarServidor();
    comprobar('el servidor arranca', arriba, servidor.log());
    if (!arriba) throw new Error('El servidor no arrancó');

    console.log('\nPáginas y PWA');
    const inicio = await api('/');
    comprobar('GET / devuelve la página con el nombre de la app', inicio.status === 200 && /<title>[^<]+<\/title>/.test(inicio.datos) && !inicio.datos.includes('{{'));
    comprobar('GET /encuesta responde', (await api('/encuesta')).status === 200);
    const manifest = await api('/manifest.json');
    comprobar('manifest.json con nombre, theme_color e íconos', manifest.datos.name && manifest.datos.theme_color && manifest.datos.icons?.length === 2);
    const config = await api('/api/config');
    comprobar('/api/config entrega la llave pública VAPID', typeof config.datos.vapidPublicKey === 'string' && config.datos.vapidPublicKey.length > 60);
    comprobar('sw.js se sirve y no se cachea', (await fetch(`${base}/sw.js`)).headers.get('cache-control') === 'no-cache');
    comprobar('íconos disponibles', (await fetch(`${base}/icons/icon-192.png`)).status === 200);

    console.log('\nPanel protegido');
    comprobar('/admin sin token → 401', (await api('/admin')).status === 401);
    comprobar('/api/admin/estado sin token → 401', (await api('/api/admin/estado')).status === 401);
    comprobar('token incorrecto → 401', (await fetch(`${base}/api/admin/estado`, { headers: { 'x-admin-token': 'otro' } })).status === 401);
    const entrada = await fetch(`${base}/admin?token=${TOKEN}`, { redirect: 'manual' });
    const cookie = (entrada.headers.get('set-cookie') || '').split(';')[0];
    comprobar('/admin?token=… guarda cookie y redirige a /admin limpio', entrada.status === 302 && entrada.headers.get('location') === '/admin' && cookie.startsWith('admin_token='));
    const panel = await fetch(`${base}/admin`, { headers: { cookie } });
    const htmlPanel = await panel.text();
    comprobar('/admin con la cookie sirve el panel (5 secciones)', panel.status === 200 && ['s1', 's2', 's3', 's4', 's5'].every((s) => htmlPanel.includes(`id="${s}"`)));
    const qr = await admin('/api/admin/qr.svg?url=https%3A%2F%2Fejemplo.trycloudflare.com');
    comprobar('el QR se genera como SVG', qr.status === 200 && String(qr.datos).includes('<svg'));

    console.log('\n1 · Suscripción');
    const ana = crearDispositivo('Ana', 'android');
    const beto = crearDispositivo('Beto', 'ios');
    const carla = crearDispositivo('Carla', 'desktop');
    const dani = crearDispositivo('Dani', 'android', 'gone');
    const eva = crearDispositivo('Eva', 'desktop', 'error');
    for (const d of [ana, beto, carla, dani, eva]) await suscribir(d);
    let est = (await admin('/api/admin/estado')).datos;
    comprobar('5 suscritos: 2 android, 1 ios, 2 desktop', est.suscripciones.total === 5 && est.suscripciones.android === 2 && est.suscripciones.ios === 1 && est.suscripciones.desktop === 2, JSON.stringify(est.suscripciones));
    await suscribir(ana, 'Ana María'); // mismo endpoint, otro nombre
    comprobar('suscribir dos veces el mismo dispositivo no lo duplica', (await admin('/api/admin/estado')).datos.suscripciones.total === 5);
    await suscribir(ana, 'Ana');
    comprobar('rechaza plataforma inválida', (await api('/api/suscribir', 'POST', { nombre: 'x', plataforma: 'tostadora', suscripcion: { endpoint: ana.endpoint, keys: ana.claves } })).status === 400);
    comprobar('/api/suscripcion/estado reconoce a Ana', (await api(`/api/suscripcion/estado?sid=${ana.sid}`)).datos.suscrito === true);

    console.log('\n2 y 3 · Envío y entrega');
    const envio = await admin('/api/admin/enviar', 'POST', { titulo: 'Hola {nombre} 👋', cuerpo: 'Mensaje de {nombre}', segmento: 'todos' });
    comprobar('envío a todos: 5 destinatarios, 3 aceptados', envio.status === 200 && envio.datos.total === 5 && envio.datos.aceptados === 3, JSON.stringify(envio.datos));
    const pAna = ana.recibidos[0];
    comprobar('el payload llega cifrado y se descifra; {nombre} personalizado', pAna && pAna.title === 'Hola Ana 👋' && pAna.body === 'Mensaje de Ana', JSON.stringify(pAna));
    comprobar('cada celular recibe SU propio texto', carla.recibidos[0]?.title === 'Hola Carla 👋' && beto.recibidos[0]?.title === 'Hola Beto 👋');
    comprobar('payload pequeño (≪ 4 KB)', Buffer.byteLength(JSON.stringify(pAna)) < 400);
    comprobar('cabecera TTL = 60', ana.cabeceras?.ttl === '60', String(ana.cabeceras?.ttl));
    comprobar('cabecera Urgency = high', ana.cabeceras?.urgency === 'high', String(ana.cabeceras?.urgency));
    comprobar('firma VAPID presente', /^vapid /i.test(ana.cabeceras?.authorization || ''));
    await dormir(400);
    est = (await admin('/api/admin/estado')).datos;
    comprobar('"Entregado a 3/5" (3 acks de 5 destinatarios)', est.envio.entregados === 3 && est.envio.total === 5, JSON.stringify(est.envio));
    comprobar('latencia promedio/mín/máx medida en el servidor', est.envio.latencia && est.envio.latencia.minimo <= est.envio.latencia.promedio && est.envio.latencia.promedio <= est.envio.latencia.maximo && est.envio.latencia.maximo < 2000, JSON.stringify(est.envio.latencia));
    const e410 = est.envio.errores.find((e) => e.nombre === 'Dani');
    const e500 = est.envio.errores.find((e) => e.nombre === 'Eva');
    comprobar('410 → "suscripción expirada eliminada"', e410 && e410.status === 410 && e410.eliminada && e410.mensaje === 'suscripción expirada eliminada', JSON.stringify(e410));
    comprobar('500 se informa pero la suscripción NO se borra', e500 && e500.status === 500 && !e500.eliminada);
    comprobar('un dispositivo roto no frena a los demás (allSettled)', est.envio.aceptados === 3);
    comprobar('la suscripción 410 desapareció (quedan 4)', est.suscripciones.total === 4 && est.suscripciones.android === 1, JSON.stringify(est.suscripciones));

    console.log('\n5 · Segmentación');
    const antesBeto = beto.recibidos.length;
    const soloAndroid = await admin('/api/admin/enviar', 'POST', { titulo: 'Solo android', cuerpo: '', segmento: 'android' });
    comprobar('solo Android → 1 destinatario (Ana)', soloAndroid.datos.total === 1 && soloAndroid.datos.segmento === 'android');
    const soloIos = await admin('/api/admin/enviar', 'POST', { titulo: 'Solo ios', cuerpo: '', segmento: 'ios' });
    comprobar('solo iOS → Beto, y Ana no recibe', soloIos.datos.total === 1 && beto.recibidos.length === antesBeto + 1 && !ana.recibidos.some((p) => p.title === 'Solo ios'));
    const soloDesktop = await admin('/api/admin/enviar', 'POST', { titulo: 'x', segmento: 'desktop' });
    comprobar('solo Desktop → Carla y Eva', soloDesktop.status === 200 && soloDesktop.datos.total === 2);
    comprobar('segmento inexistente → 400', (await admin('/api/admin/enviar', 'POST', { titulo: 'x', segmento: 'linux' })).status === 400);
    comprobar('título vacío → 400', (await admin('/api/admin/enviar', 'POST', { titulo: '  ' })).status === 400);
    const largo = await suscribir(crearDispositivo('Largo', 'ios'), 'Ñ'.repeat(40));
    const grande = await admin('/api/admin/enviar', 'POST', { titulo: 'x', cuerpo: '{nombre}'.repeat(75), segmento: 'ios' });
    comprobar('payload > 4 KB tras personalizar → 400 (no se envía)', grande.status === 400 && /4 KB/.test(grande.datos.message || ''), JSON.stringify(grande.datos));
    await admin('/api/admin/reiniciar', 'POST'); // limpiamos para el siguiente bloque
    for (const d of [ana, beto, carla]) { d.recibidos.length = 0; await suscribir(d); }

    console.log('\n4 · Acción (encuesta)');
    const enc = await admin('/api/admin/encuesta', 'POST', {});
    comprobar('encuesta enviada a 3 dispositivos', enc.datos.total === 3 && enc.datos.tipo === 'encuesta' && enc.datos.aceptados === 3, JSON.stringify(enc.datos));
    const pEncAna = ana.recibidos[0];
    comprobar('Android recibe actions [Sí][No] y deep link a /encuesta', pEncAna?.actions?.length === 2 && pEncAna.actions[0].action === 'si' && pEncAna.url.startsWith('/encuesta?mid='), JSON.stringify(pEncAna));
    comprobar('iOS recibe el payload SIN actions (usa /encuesta)', beto.recibidos[0] && !beto.recibidos[0].actions && /encuesta/.test(beto.recibidos[0].url));
    const { mid } = pEncAna;
    comprobar('responde "Sí" desde el botón de la notificación', (await api('/api/respuesta', 'POST', { mid, sid: ana.sid, respuesta: 'si' })).status === 200);
    comprobar('responde "No" desde otro dispositivo', (await api('/api/respuesta', 'POST', { mid, sid: carla.sid, respuesta: 'no' })).status === 200);
    comprobar('Beto responde desde la pantalla /encuesta (sin botones)', (await api('/api/respuesta', 'POST', { mid: beto.recibidos[0].mid, sid: beto.sid, respuesta: 'si' })).status === 200);
    est = (await admin('/api/admin/estado')).datos;
    comprobar('conteo: Sí 2 · No 1 · Sin responder 0', est.encuesta.si === 2 && est.encuesta.no === 1 && est.encuesta.sinResponder === 0, JSON.stringify(est.encuesta));
    await api('/api/respuesta', 'POST', { mid, sid: carla.sid, respuesta: 'si' });
    est = (await admin('/api/admin/estado')).datos;
    comprobar('cambiar de respuesta no duplica el voto (última gana)', est.encuesta.si === 3 && est.encuesta.no === 0);
    comprobar('respuesta con valor inválido → 400', (await api('/api/respuesta', 'POST', { mid, sid: ana.sid, respuesta: 'quizas' })).status === 400);
    await admin('/api/admin/encuesta', 'POST', { pregunta: 'Otra' });
    comprobar('una encuesta nueva pone los contadores en cero', (await admin('/api/admin/estado')).datos.encuesta.si === 0);
    comprobar('responder a una encuesta anterior → 409', (await api('/api/respuesta', 'POST', { mid, sid: ana.sid, respuesta: 'si' })).status === 409);
    comprobar('ack de un mensaje desconocido es inofensivo', (await api('/api/ack', 'POST', { mid: 'nope', sid: ana.sid })).datos.ok === false);

    console.log('\nPrueba, persistencia y reinicio');
    const prueba = await admin('/api/admin/prueba', 'POST');
    comprobar('notificación de prueba llega a los suscritos', prueba.datos.tipo === 'prueba' && prueba.datos.aceptados === 3);
    await dormir(500); // el almacén JSON se escribe con 250 ms de retraso
    await detener(servidor);
    servidor = arrancarServidor(puerto, dataDir);
    await esperarServidor();
    est = (await admin('/api/admin/estado')).datos;
    comprobar('tras reiniciar el servidor las suscripciones siguen ahí (JSON)', est.suscripciones.total === 3, JSON.stringify(est.suscripciones));
    comprobar('y las estadísticas también', est.envio && est.envio.tipo === 'prueba');
    await admin('/api/admin/reiniciar', 'POST');
    est = (await admin('/api/admin/estado')).datos;
    comprobar('"Reiniciar demo" deja todo en cero', est.suscripciones.total === 0 && est.envio === null && est.encuesta === null);
    comprobar('enviar sin suscriptores → 400 con mensaje claro', (await admin('/api/admin/enviar', 'POST', { titulo: 'x' })).status === 400);

    console.log('\nSeguridad del endpoint público (servidor en modo normal)');
    await detener(servidor);
    const puertoEstricto = await puertoLibre();
    const dataEstricto = fs.mkdtempSync(path.join(os.tmpdir(), 'pushdemo-humo-estricto-'));
    servidor = arrancarServidor(puertoEstricto, dataEstricto, { permitirCualquierEndpoint: false });
    base = `http://127.0.0.1:${puertoEstricto}`;
    await esperarServidor();
    const intento = (endpoint) => api('/api/suscribir', 'POST', { nombre: 'x', plataforma: 'android', suscripcion: { endpoint, keys: ana.claves } });
    comprobar('rechaza endpoints que no son de un push service real', (await intento('https://evil.example.com/x')).status === 400);
    comprobar('rechaza http:// aunque el dominio sea válido', (await intento('http://fcm.googleapis.com/fcm/send/abc')).status === 400);
    comprobar('rechaza dominios que solo "terminan parecido" (evilgoogleapis.com)', (await intento('https://evilgoogleapis.com/x')).status === 400);
    comprobar('acepta FCM (Chrome/Android)', (await intento('https://fcm.googleapis.com/fcm/send/abc')).status === 200);
    comprobar('acepta Mozilla (Firefox)', (await intento('https://updates.push.services.mozilla.com/wpush/v2/abc')).status === 200);
    comprobar('acepta Apple (Safari/iOS)', (await intento('https://web.push.apple.com/abc')).status === 200);
    comprobar('acepta Windows (Edge)', (await intento('https://wns2-par02p.notify.windows.com/w/?token=abc')).status === 200);
    fs.rmSync(dataEstricto, { recursive: true, force: true });
  } finally {
    await detener(servidor);
    pushServer.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }

  const fallos = resultados.filter((r) => !r.ok);
  console.log(`\n${resultados.length - fallos.length}/${resultados.length} comprobaciones correctas`);
  process.exit(fallos.length ? 1 : 0);
}

main().catch((error) => {
  console.error('\nLa prueba se interrumpió:', error);
  process.exit(1);
});
