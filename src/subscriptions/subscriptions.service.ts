import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { Injectable, OnModuleDestroy } from '@nestjs/common';
import type { PushSubscription } from 'web-push';
import { JsonStore } from '../common/json-store';
import { AppConfig } from '../config/app-config';
import type { ConteoSuscripciones, Plataforma, Segmento, Suscriptor } from './subscriptions.types';

/**
 * Guarda las suscripciones en memoria (Map) y las espeja en un JSON
 * para no perderlas si el servidor se reinicia.
 */
@Injectable()
export class SubscriptionsService implements OnModuleDestroy {
  private readonly suscriptores = new Map<string, Suscriptor>();
  private readonly almacen: JsonStore<Suscriptor[]>;

  constructor(config: AppConfig) {
    this.almacen = new JsonStore<Suscriptor[]>(join(config.dataDir, 'suscripciones.json'), []);
    for (const s of this.almacen.cargar()) this.suscriptores.set(s.id, s);
  }

  /** El id se deriva del endpoint: el mismo dispositivo siempre cae en el mismo registro (upsert). */
  static idDe(endpoint: string): string {
    return createHash('sha256').update(endpoint).digest('hex').slice(0, 16);
  }

  guardar(nombre: string, plataforma: Plataforma, suscripcion: PushSubscription): Suscriptor {
    const id = SubscriptionsService.idDe(suscripcion.endpoint);
    const previo = this.suscriptores.get(id);
    const suscriptor: Suscriptor = { id, nombre, plataforma, suscripcion, creadoEn: previo?.creadoEn ?? Date.now() };
    this.suscriptores.set(id, suscriptor);
    this.persistir();
    return suscriptor;
  }

  existe(id: string): boolean {
    return this.suscriptores.has(id);
  }

  eliminar(id: string): boolean {
    const eliminado = this.suscriptores.delete(id);
    if (eliminado) this.persistir();
    return eliminado;
  }

  /** Segmentación: filtra por plataforma. */
  listar(segmento: Segmento = 'todos'): Suscriptor[] {
    const todos = [...this.suscriptores.values()];
    return segmento === 'todos' ? todos : todos.filter((s) => s.plataforma === segmento);
  }

  conteo(): ConteoSuscripciones {
    const c: ConteoSuscripciones = { total: 0, android: 0, ios: 0, desktop: 0 };
    for (const s of this.suscriptores.values()) {
      c.total++;
      c[s.plataforma]++;
    }
    return c;
  }

  vaciar(): void {
    this.suscriptores.clear();
    this.persistir();
  }

  onModuleDestroy(): void {
    this.almacen.volcar();
  }

  private persistir(): void {
    this.almacen.guardar(() => [...this.suscriptores.values()]);
  }
}
