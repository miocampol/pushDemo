// Carga el archivo .env SIN dependencias extra: Node 20.12+ trae process.loadEnvFile.
// Debe importarse ANTES que cualquier otra cosa en main.ts.
// Las variables que ya existan en el entorno (p. ej. las de Render) NO se sobrescriben.
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const archivo = join(process.cwd(), '.env');
if (existsSync(archivo)) {
  process.loadEnvFile(archivo);
}
