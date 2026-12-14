import { join } from 'node:path';
import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { JsonStore } from '../common/json-store';
import { AppConfig } from '../config/app-config';
import type { Segmento, Suscriptor } from '../subscriptions/subscriptions.types';
import type {
  Encuesta,
  EncuestaVista,
  Envio,
  EnvioVista,
  ErrorEnvio,
  EstadoStats,
  Respuesta,
  ResultadoRespuesta,
  TipoEnvio,
} from './stats.types';

const MAX_ENVIOS = 30; // historial que guardamos
const MAX_RESPUESTAS = 5000; // tope de seguridad para la encuesta

/**
 * Estadísticas de la demo: entrega (acks), latencias y respuestas de la encuesta.
 * TODO se mide con el reloj del servidor: los relojes de los celulares no intervienen.
 */
@Injectable()
export class StatsService implements OnModuleDestroy {
  private estado: EstadoStats = { envios: [], encuesta: null };
  private readonly almacen: JsonStore<EstadoStats>;

  constructor(config: AppConfig) {
    this.almacen = new JsonStore<EstadoStats>(join(config.dataDir, 'estadisticas.json'), { envios: [], encuesta: null });
    const guardado = this.almacen.cargar();
    this.estado = { envios: guardado.envios ?? [], encuesta: guardado.encuesta ?? null };
  }

  // ───────────────────────── Envíos y entrega ─────────────────────────

  /** Registra un envío NUEVO y arranca el cronómetro (t0) justo antes de llamar al push service. */
  iniciarEnvio(datos: {
    mid: string;
    tipo: TipoEnvio;
    segmento: Segmento;
    titulo: string;
    cuerpo: string;
    destinatarios: Suscriptor[];
  }): Envio {
    const envio: Envio = {
      mid: datos.mid,
      tipo: datos.tipo,
      segmento: datos.segmento,
      titulo: datos.titulo,
      cuerpo: datos.cuerpo,
      t0: Date.now(),
      destinatarios: Object.fromEntries(datos.destinatarios.map((s) => [s.id, { nombre: s.nombre, plataforma: s.plataforma }])),
      aceptados: [],
      errores: [],
      acks: {},
    };
    this.estado.envios.push(envio);
    if (this.estado.envios.length > MAX_ENVIOS) this.estado.envios.shift();
    this.persistir();
    return envio;
  }

  registrarAceptado(mid: string, sid: string): void {
    const envio = this.buscar(mid);
    if (envio && !envio.aceptados.includes(sid)) envio.aceptados.push(sid);
    this.persistir();
  }

  registrarError(mid: string, error: ErrorEnvio): void {
    this.buscar(mid)?.errores.push(error);
    this.persistir();
  }

  /**
   * ACK: el Service Worker del celular avisa "me llegó el mensaje `mid`".
   * La latencia = (ahora en el servidor) - (t0 en el servidor).
   * Devuelve false si el mensaje o el dispositivo no se conocen.
   */
  registrarAck(mid: string, sid: string): boolean {
    const envio = this.buscar(mid);
    if (!envio || !envio.destinatarios[sid]) return false;
    if (envio.acks[sid] === undefined) {
      envio.acks[sid] = Date.now() - envio.t0;
      this.persistir();
    }
    return true;
  }

  vistaUltimoEnvio(): EnvioVista | null {
    const ultimo = this.estado.envios[this.estado.envios.length - 1];
    return ultimo ? this.vistaEnvio(ultimo) : null;
  }

  vistaEnvio(envio: Envio): EnvioVista {
    const tiempos = Object.values(envio.acks);
    const latencia = tiempos.length
      ? {
          promedio: Math.round(tiempos.reduce((a, b) => a + b, 0) / tiempos.length),
          minimo: Math.min(...tiempos),
          maximo: Math.max(...tiempos),
        }
      : null;
    return {
      mid: envio.mid,
      tipo: envio.tipo,
      segmento: envio.segmento,
      titulo: envio.titulo,
      cuerpo: envio.cuerpo,
      enviadoEn: envio.t0,
      total: Object.keys(envio.destinatarios).length,
      aceptados: envio.aceptados.length,
      entregados: tiempos.length,
      latencia,
      errores: envio.errores,
      expiradasEliminadas: envio.errores.filter((e) => e.eliminada).length,
    };
  }

  // ───────────────────────────── Encuesta ─────────────────────────────

  /** Cada "Enviar encuesta" abre una encuesta nueva con los contadores en cero. */
  iniciarEncuesta(mid: string, pregunta: string, enviadaA: number): void {
    this.estado.encuesta = { mid, pregunta, enviadaA, respuestas: {} };
    this.persistir();
  }

  /** Respuesta del usuario (desde el botón de la notificación o desde /encuesta). Última respuesta gana. */
  responder(sid: string, respuesta: Respuesta, mid?: string): ResultadoRespuesta {
    const encuesta = this.estado.encuesta;
    if (!encuesta) return 'sin_encuesta';
    if (mid && mid !== encuesta.mid) return 'encuesta_anterior';
    if (!(sid in encuesta.respuestas) && Object.keys(encuesta.respuestas).length >= MAX_RESPUESTAS) return 'sin_encuesta';
    encuesta.respuestas[sid] = respuesta;
    this.persistir();
    return 'ok';
  }

  encuestaActiva(): Pick<Encuesta, 'mid' | 'pregunta'> | null {
    return this.estado.encuesta ? { mid: this.estado.encuesta.mid, pregunta: this.estado.encuesta.pregunta } : null;
  }

  vistaEncuesta(): EncuestaVista | null {
    const e = this.estado.encuesta;
    if (!e) return null;
    const valores = Object.values(e.respuestas);
    const si = valores.filter((v) => v === 'si').length;
    const no = valores.filter((v) => v === 'no').length;
    return { pregunta: e.pregunta, enviadaA: e.enviadaA, si, no, sinResponder: Math.max(0, e.enviadaA - si - no) };
  }

  // ───────────────────────────── Utilidades ─────────────────────────────

  /** "Reiniciar demo": borra toda la estadística. */
  reiniciar(): void {
    this.estado = { envios: [], encuesta: null };
    this.persistir();
  }

  onModuleDestroy(): void {
    this.almacen.volcar();
  }

  private buscar(mid: string): Envio | undefined {
    // Los mensajes recientes son los que reciben acks: buscamos de atrás hacia adelante.
    for (let i = this.estado.envios.length - 1; i >= 0; i--) {
      if (this.estado.envios[i].mid === mid) return this.estado.envios[i];
    }
    return undefined;
  }

  private persistir(): void {
    this.almacen.guardar(() => this.estado);
  }
}
