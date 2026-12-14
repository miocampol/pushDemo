import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * Persistencia mínima: guarda un valor serializable en un archivo JSON.
 * - Se escribe con retraso (debounce) para no tocar el disco en cada ack.
 * - Se escribe a un archivo temporal y luego se renombra, así el JSON nunca queda a medias.
 */
export class JsonStore<T> {
  private temporizador: NodeJS.Timeout | null = null;
  private pendiente: (() => T) | null = null;

  constructor(
    private readonly archivo: string,
    private readonly valorInicial: T,
  ) {}

  cargar(): T {
    try {
      if (!existsSync(this.archivo)) return this.valorInicial;
      return JSON.parse(readFileSync(this.archivo, 'utf8')) as T;
    } catch (error) {
      console.warn(`[JsonStore] No pude leer ${this.archivo}, empiezo vacío:`, (error as Error).message);
      return this.valorInicial;
    }
  }

  /** Programa un guardado. `obtener` se evalúa al momento de escribir (siempre el estado más reciente). */
  guardar(obtener: () => T): void {
    this.pendiente = obtener;
    if (this.temporizador) return;
    this.temporizador = setTimeout(() => this.volcar(), 250);
  }

  /** Escribe ya mismo lo que haya pendiente (se usa al apagar el servidor). */
  volcar(): void {
    if (this.temporizador) clearTimeout(this.temporizador);
    this.temporizador = null;
    if (!this.pendiente) return;
    const obtener = this.pendiente;
    this.pendiente = null;
    try {
      mkdirSync(dirname(this.archivo), { recursive: true });
      const temporal = `${this.archivo}.tmp`;
      writeFileSync(temporal, JSON.stringify(obtener(), null, 2));
      renameSync(temporal, this.archivo);
    } catch (error) {
      console.warn(`[JsonStore] No pude escribir ${this.archivo}:`, (error as Error).message);
    }
  }
}
