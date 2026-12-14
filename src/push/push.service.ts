import { randomBytes } from 'node:crypto';
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import * as webpush from 'web-push';
import { AppConfig } from '../config/app-config';
import { StatsService } from '../stats/stats.service';
import type { EnvioVista, TipoEnvio } from '../stats/stats.types';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import type { Segmento, Suscriptor } from '../subscriptions/subscriptions.types';

/**
 * ─── Opciones de entrega (cabeceras que viajan al push service) ───
 *
 * TTL (Time To Live): cuántos SEGUNDOS guarda el push service el mensaje si el
 *   dispositivo está apagado o sin red. Pasado ese tiempo, lo descarta y nunca llega.
 *   60 s es ideal para una demo: un aviso viejo ya no sirve. (TTL 0 = "ahora o nunca").
 *
 * Urgency: pista de prioridad (very-low | low | normal | high). Con "high" el push
 *   service puede despertar el dispositivo aunque esté en ahorro de batería (Doze en
 *   Android). Se usa para mensajes que el usuario espera YA (un chat, una alarma).
 *
 * timeout: no esperamos eternamente a un dispositivo lento; así el panel nunca se cuelga.
 */
const OPCIONES_ENVIO: webpush.RequestOptions = {
  TTL: 60,
  urgency: 'high',
  timeout: 10_000,
};

/**
 * Límite del payload: el estándar permite ~4 KB (4078 bytes ya cifrado).
 * Por eso el payload es un JSON pequeño: identificadores + texto, nunca contenido pesado.
 */
const MAX_PAYLOAD_BYTES = 4000;

/** Lo que viaja DENTRO de cada push (y que lee el Service Worker en `event.data.json()`). */
export interface PushPayload {
  /** id del mensaje: el SW lo devuelve en /api/ack para confirmar la entrega. */
  mid: string;
  /** id del dispositivo en nuestro servidor. */
  sid: string;
  title: string;
  body: string;
  /** deep link: a dónde ir al tocar el cuerpo de la notificación. */
  url: string;
  /** botones de la notificación (Android/desktop; iOS no los muestra). */
  actions?: { action: string; title: string }[];
}

interface DefinicionEnvio {
  tipo: TipoEnvio;
  segmento: Segmento;
  titulo: string;
  cuerpo: string;
  construir: (suscriptor: Suscriptor, mid: string) => PushPayload;
  alIniciar?: (mid: string, destinatarios: Suscriptor[]) => void;
}

/** Variable {nombre}: cada dispositivo recibe SU propio payload personalizado. */
function personalizar(plantilla: string, nombre: string): string {
  return plantilla.replace(/\{nombre\}/gi, () => nombre);
}

@Injectable()
export class PushService {
  private readonly log = new Logger('Push');

  constructor(
    config: AppConfig,
    private readonly subs: SubscriptionsService,
    private readonly stats: StatsService,
  ) {
    // VAPID: firma cada petición con tu llave privada. El push service comprueba la firma
    // contra la llave pública con la que se creó la suscripción: así solo TU servidor puede enviar.
    webpush.setVapidDetails(config.vapidSubject, config.vapidPublicKey, config.vapidPrivateKey);
  }

  /** PASO 2 · Envío (y PASO 5 · Segmentación cuando `segmento` no es "todos"). */
  enviarMensaje(titulo: string, cuerpo: string, segmento: Segmento, tipo: 'mensaje' | 'prueba' = 'mensaje'): Promise<EnvioVista> {
    return this.despachar({
      tipo,
      segmento,
      titulo,
      cuerpo,
      construir: (s, mid) => ({
        mid,
        sid: s.id,
        title: personalizar(titulo, s.nombre),
        body: personalizar(cuerpo, s.nombre),
        url: '/',
      }),
    });
  }

  /** PASO 4 · Acción: notificación con botones [Sí] [No] y deep link a /encuesta. */
  enviarEncuesta(pregunta: string): Promise<EnvioVista> {
    return this.despachar({
      tipo: 'encuesta',
      segmento: 'todos',
      titulo: pregunta,
      cuerpo: 'Responde con los botones Sí / No',
      // La encuesta nueva debe existir ANTES de enviar: las respuestas pueden llegar en milisegundos.
      alIniciar: (mid, destinatarios) => this.stats.iniciarEncuesta(mid, pregunta, destinatarios.length),
      construir: (s, mid) => {
        const esIos = s.plataforma === 'ios';
        const base: PushPayload = {
          mid,
          sid: s.id,
          title: personalizar(pregunta, s.nombre),
          // iOS no muestra botones en la notificación: lo mandamos a la pantalla /encuesta.
          body: esIos ? 'Toca para responder la encuesta' : 'Responde con los botones Sí / No',
          url: `/encuesta?mid=${mid}&sid=${s.id}`,
        };
        if (!esIos) {
          base.actions = [
            { action: 'si', title: 'Sí' },
            { action: 'no', title: 'No' },
          ];
        }
        return base;
      },
    });
  }

  private async despachar(def: DefinicionEnvio): Promise<EnvioVista> {
    const destinatarios = this.subs.listar(def.segmento);
    if (destinatarios.length === 0) {
      const donde = def.segmento === 'todos' ? 'ningún dispositivo' : `ningún dispositivo ${def.segmento}`;
      throw new BadRequestException(`No hay a quién enviar: hay ${donde} suscrito.`);
    }

    const mid = randomBytes(6).toString('hex');

    // 1) Un payload por dispositivo (porque {nombre} y el deep link cambian) y validación de tamaño.
    const trabajos = destinatarios.map((s) => {
      const payload = JSON.stringify(def.construir(s, mid));
      const bytes = Buffer.byteLength(payload);
      if (bytes > MAX_PAYLOAD_BYTES) {
        throw new BadRequestException(`El mensaje pesa ${bytes} bytes y el límite de un push es ~4 KB. Acórtalo.`);
      }
      return { suscriptor: s, payload };
    });

    // 2) Arranca el cronómetro en el servidor: de aquí al ack se mide la latencia.
    def.alIniciar?.(mid, destinatarios);
    this.stats.iniciarEnvio({ mid, tipo: def.tipo, segmento: def.segmento, titulo: def.titulo, cuerpo: def.cuerpo, destinatarios });

    // 3) Envío EN PARALELO. allSettled espera a todos y NUNCA lanza: si un dispositivo
    //    falla (o tarda), los demás no se enteran.
    const resultados = await Promise.allSettled(
      trabajos.map(async ({ suscriptor, payload }) => webpush.sendNotification(suscriptor.suscripcion, payload, OPCIONES_ENVIO)),
    );

    // 4) Revisamos qué respondió cada push service.
    resultados.forEach((resultado, i) => {
      const s = trabajos[i].suscriptor;
      if (resultado.status === 'fulfilled') {
        // 201 Created: el push service ACEPTÓ el mensaje. Aún no significa que llegó al celular.
        this.stats.registrarAceptado(mid, s.id);
        return;
      }
      const motivo = resultado.reason as Partial<webpush.WebPushError> & Error;
      const status = typeof motivo.statusCode === 'number' ? motivo.statusCode : null;
      // 404 / 410: la suscripción ya no existe (el usuario desinstaló o revocó el permiso).
      // Hay que borrarla, o seguiríamos enviando a un dispositivo muerto para siempre.
      const expirada = status === 404 || status === 410;
      if (expirada) this.subs.eliminar(s.id);
      const mensaje = expirada ? 'suscripción expirada eliminada' : String(motivo.body || motivo.message || 'error desconocido').slice(0, 200);
      this.log.warn(`${s.nombre} (${s.plataforma}) → ${status ?? 'sin respuesta'}: ${mensaje}`);
      this.stats.registrarError(mid, { sid: s.id, nombre: s.nombre, plataforma: s.plataforma, status, mensaje, eliminada: expirada });
    });

    const vista = this.stats.vistaUltimoEnvio() as EnvioVista;
    this.log.log(`Envío ${mid} (${def.tipo}, ${def.segmento}): ${vista.aceptados}/${vista.total} aceptados por el push service`);
    return vista;
  }
}
