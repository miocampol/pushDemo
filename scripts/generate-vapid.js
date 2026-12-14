#!/usr/bin/env node
/**
 * npm run vapid
 * Genera un par de llaves VAPID y las guarda en .env (junto con un ADMIN_TOKEN si falta).
 *
 * VAPID (Voluntary Application Server Identification) = un par de llaves que identifica
 * a TU servidor ante el push service. La pública se entrega al navegador al suscribirse;
 * la privada firma cada envío y NUNCA debe compartirse.
 *
 * Si ya hay llaves en .env no las toca (regenerarlas invalida todas las suscripciones).
 * Para forzarlo:  npm run vapid -- --force
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const webpush = require('web-push');

const raiz = path.join(__dirname, '..');
const archivoEnv = path.join(raiz, '.env');
const archivoEjemplo = path.join(raiz, '.env.example');
const forzar = process.argv.includes('--force');

let contenido = '';
if (fs.existsSync(archivoEnv)) contenido = fs.readFileSync(archivoEnv, 'utf8');
else if (fs.existsSync(archivoEjemplo)) contenido = fs.readFileSync(archivoEjemplo, 'utf8');

const valorDe = (clave) => {
  const coincidencia = contenido.match(new RegExp(`^${clave}=(.*)$`, 'm'));
  return coincidencia ? coincidencia[1].trim() : '';
};

function fijar(clave, valor) {
  const linea = `${clave}=${valor}`;
  const patron = new RegExp(`^${clave}=.*$`, 'm');
  contenido = patron.test(contenido) ? contenido.replace(patron, () => linea) : `${contenido.replace(/\s*$/, '\n')}${linea}\n`;
}

if (valorDe('VAPID_PUBLIC_KEY') && valorDe('VAPID_PRIVATE_KEY') && !forzar) {
  console.log('Ya hay llaves VAPID en .env: no las toco.');
  console.log('Si de verdad quieres cambiarlas (invalida todas las suscripciones): npm run vapid -- --force');
  process.exit(0);
}

const llaves = webpush.generateVAPIDKeys();
fijar('VAPID_PUBLIC_KEY', llaves.publicKey);
fijar('VAPID_PRIVATE_KEY', llaves.privateKey);
if (!valorDe('ADMIN_TOKEN')) fijar('ADMIN_TOKEN', crypto.randomBytes(9).toString('base64url'));

fs.writeFileSync(archivoEnv, contenido);

console.log('Llaves VAPID generadas y guardadas en .env\n');
console.log(`  VAPID_PUBLIC_KEY  = ${llaves.publicKey}`);
console.log('  VAPID_PRIVATE_KEY = (guardada en .env, no se muestra)');
console.log(`  ADMIN_TOKEN       = ${valorDe('ADMIN_TOKEN')}\n`);
console.log('Para Render, copia estas variables en Environment del servicio (la privada está en tu .env).');
