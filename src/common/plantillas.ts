import { readFileSync } from 'node:fs';

function escapar(valor: string): string {
  return valor.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/**
 * Plantillas mínimas: reemplaza {{VARIABLE}} dentro de un HTML de /views.
 * Se lee el archivo en cada petición (son páginas pequeñas) para poder editarlas sin reiniciar.
 */
export function renderizar(archivo: string, variables: Record<string, string>): string {
  let html = readFileSync(archivo, 'utf8');
  for (const [clave, valor] of Object.entries(variables)) {
    html = html.replaceAll(`{{${clave}}}`, escapar(valor));
  }
  return html;
}
