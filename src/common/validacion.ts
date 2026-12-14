import { BadRequestException } from '@nestjs/common';

/** Convierte el body (que Express puede dejar en undefined) en un objeto seguro de leer. */
export function comoObjeto(body: unknown): Record<string, unknown> {
  return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
}

/** Texto limpio: sin caracteres de control, recortado y con largo máximo. */
export function texto(valor: unknown, maximo: number): string {
  if (typeof valor !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return valor.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, maximo);
}

export function textoObligatorio(valor: unknown, maximo: number, campo: string): string {
  const limpio = texto(valor, maximo);
  if (!limpio) throw new BadRequestException(`Falta el campo "${campo}"`);
  return limpio;
}
