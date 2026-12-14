import type { Plataforma, Segmento } from '../subscriptions/subscriptions.types';

export type TipoEnvio = 'mensaje' | 'encuesta' | 'prueba';
export type Respuesta = 'si' | 'no';

/** Error devuelto por el push service para un dispositivo concreto. */
export interface ErrorEnvio {
  sid: string;
  nombre: string;
  plataforma: Plataforma;
  /** Código HTTP del push service (404/410 = suscripción muerta). null = error de red/timeout. */
  status: number | null;
  mensaje: string;
  /** true si por este error se borró la suscripción. */
  eliminada: boolean;
}

/** Registro interno de un envío (es lo que se guarda en disco). */
export interface Envio {
  mid: string;
  tipo: TipoEnvio;
  segmento: Segmento;
  titulo: string;
  cuerpo: string;
  /** Momento (reloj del SERVIDOR) en que empezó el envío. De aquí se mide la latencia. */
  t0: number;
  destinatarios: Record<string, { nombre: string; plataforma: Plataforma }>;
  /** Dispositivos cuyo push service respondió 201 ("lo recibí, lo entregaré"). */
  aceptados: string[];
  errores: ErrorEnvio[];
  /** sid -> milisegundos entre t0 y la llegada del ack, ambos medidos en el servidor. */
  acks: Record<string, number>;
}

export interface Encuesta {
  mid: string;
  pregunta: string;
  enviadaA: number;
  respuestas: Record<string, Respuesta>;
}

export interface EstadoStats {
  envios: Envio[];
  encuesta: Encuesta | null;
}

/** Lo que ve el panel (sin datos internos). */
export interface EnvioVista {
  mid: string;
  tipo: TipoEnvio;
  segmento: Segmento;
  titulo: string;
  cuerpo: string;
  enviadoEn: number;
  total: number;
  aceptados: number;
  entregados: number;
  latencia: { promedio: number; minimo: number; maximo: number } | null;
  errores: ErrorEnvio[];
  expiradasEliminadas: number;
}

export interface EncuestaVista {
  pregunta: string;
  enviadaA: number;
  si: number;
  no: number;
  sinResponder: number;
}

export type ResultadoRespuesta = 'ok' | 'sin_encuesta' | 'encuesta_anterior';
