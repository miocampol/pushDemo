import type { PushSubscription } from 'web-push';

/** Plataforma que el celular/navegador detecta de sí mismo al suscribirse. */
export type Plataforma = 'android' | 'ios' | 'desktop';
export const PLATAFORMAS: readonly Plataforma[] = ['android', 'ios', 'desktop'];

/** A quién se envía: a todos o solo a una plataforma (segmentación). */
export type Segmento = 'todos' | Plataforma;
export const SEGMENTOS: readonly Segmento[] = ['todos', ...PLATAFORMAS];

/**
 * Un suscriptor = la `PushSubscription` que creó el navegador + los datos de la demo.
 * `suscripcion.endpoint` es la URL ÚNICA del push service para ese dispositivo
 * y `keys` sirven para cifrar el mensaje de punta a punta (nadie en el camino lo lee).
 */
export interface Suscriptor {
  id: string;
  nombre: string;
  plataforma: Plataforma;
  suscripcion: PushSubscription;
  creadoEn: number;
}

export interface ConteoSuscripciones {
  total: number;
  android: number;
  ios: number;
  desktop: number;
}
