#!/usr/bin/env node
/**
 * npm run icons
 * Genera los íconos PNG de la PWA (campana blanca sobre el color del tema) SIN dependencias,
 * escribiendo el PNG a mano con zlib. Salida: public/icons/
 */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const raiz = path.join(__dirname, '..');
if (fs.existsSync(path.join(raiz, '.env'))) process.loadEnvFile(path.join(raiz, '.env'));

const tema = /^#[0-9a-f]{6}$/i.test(process.env.THEME_COLOR || '') ? process.env.THEME_COLOR : '#0f766e';
const COLOR_FONDO = [1, 3, 5].map((i) => parseInt(tema.slice(i, i + 2), 16));
const BLANCO = [255, 255, 255];

// ── PNG mínimo ──────────────────────────────────────────────────────────────
const TABLA_CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = TABLA_CRC[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function bloque(tipo, datos) {
  const cabecera = Buffer.alloc(8);
  cabecera.writeUInt32BE(datos.length, 0);
  cabecera.write(tipo, 4, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([cabecera.subarray(4), datos])), 0);
  return Buffer.concat([cabecera, datos, crc]);
}
function codificarPng(ancho, alto, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(ancho, 0);
  ihdr.writeUInt32BE(alto, 4);
  ihdr[8] = 8; // 8 bits por canal
  ihdr[9] = 6; // RGBA
  const filas = Buffer.alloc((ancho * 4 + 1) * alto);
  for (let y = 0; y < alto; y++) {
    filas[y * (ancho * 4 + 1)] = 0; // filtro "ninguno"
    rgba.copy(filas, y * (ancho * 4 + 1) + 1, y * ancho * 4, (y + 1) * ancho * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    bloque('IHDR', ihdr),
    bloque('IDAT', zlib.deflateSync(filas, { level: 9 })),
    bloque('IEND', Buffer.alloc(0)),
  ]);
}

// ── La campana, en coordenadas 0..1 ─────────────────────────────────────────
function enCampana(x, y) {
  const dx = Math.abs(x - 0.5);
  if (Math.hypot(dx, y - 0.255) < 0.035) return true; // perilla
  if (y <= 0.46 && Math.hypot(dx, y - 0.46) < 0.17) return true; // cúpula
  if (y > 0.46 && y <= 0.66) {
    const t = (y - 0.46) / 0.2;
    return dx < 0.17 + 0.075 * t * t; // cuerpo que se ensancha
  }
  if (y > 0.66 && y <= 0.71) return dx < 0.275; // borde inferior
  return Math.hypot(dx, y - 0.775) < 0.052; // badajo
}

/** fondo = [r,g,b] o null (transparente). Supermuestreo 4×4 para bordes suaves. */
function dibujar(tam, fondo) {
  const rgba = Buffer.alloc(tam * tam * 4);
  const SS = 4;
  for (let py = 0; py < tam; py++) {
    for (let px = 0; px < tam; px++) {
      let dentro = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          if (enCampana((px + (sx + 0.5) / SS) / tam, (py + (sy + 0.5) / SS) / tam)) dentro++;
        }
      }
      const c = dentro / (SS * SS);
      const i = (py * tam + px) * 4;
      if (fondo) {
        for (let k = 0; k < 3; k++) rgba[i + k] = Math.round(fondo[k] * (1 - c) + BLANCO[k] * c);
        rgba[i + 3] = 255;
      } else {
        rgba[i] = rgba[i + 1] = rgba[i + 2] = 255;
        rgba[i + 3] = Math.round(c * 255);
      }
    }
  }
  return codificarPng(tam, tam, rgba);
}

const destino = path.join(raiz, 'public', 'icons');
fs.mkdirSync(destino, { recursive: true });
const archivos = [
  ['icon-192.png', 192, COLOR_FONDO],
  ['icon-512.png', 512, COLOR_FONDO],
  ['apple-touch-icon.png', 180, COLOR_FONDO], // iOS exige fondo sin transparencia
  ['badge-96.png', 96, null], // insignia monocroma de la barra de estado de Android
];
for (const [nombre, tam, fondo] of archivos) {
  fs.writeFileSync(path.join(destino, nombre), dibujar(tam, fondo));
  console.log(`  ${nombre}  ${tam}×${tam}`);
}
console.log(`Íconos generados en public/icons (color ${tema})`);
