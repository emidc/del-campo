// Completa CUIT/CUIL y fecha de nacimiento de las personas ya cargadas con los Contactos de
// Zoho (ver personas-zoho.ts).
//
//   PERSONAS_DATABASE_URL=<base de destino> \
//   [PERSONAS_VINCULOS_URL=<base con party_source_link, si el destino no lo tiene>] \
//   node packages/db/src/import/personas-zoho-cli.ts <carpeta o archivo> [<otro>...] [--aplicar]
//
// Cada argumento es un Contactos_*.csv o *.zip, o una carpeta que los tenga. Si un contacto
// aparece en más de un archivo, queda el de «Hora de modificación» más reciente. Sin
// `--aplicar` todo corre en una transacción que se revierte y sólo informa conteos.

import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'

import postgres from 'postgres'

import { todayInMendoza } from '../policy-edit.ts'
import { vinculosDeClientes } from './completar-desde-zoho.ts'
import { leerCsv } from './csv.ts'
import { completarPersonas } from './personas-zoho.ts'
import { marcarImportacion } from './marcar-importacion.ts'

const morir = (mensaje: string): never => {
  process.stderr.write(`✗ ${mensaje}\n`)
  process.exit(1)
}

const PREFIJO = 'Contactos_'
const esContactos = (n: string): boolean => basename(n).startsWith(PREFIJO) && /\.(csv|zip)$/i.test(n)

const archivosDe = (ruta: string): string[] =>
  statSync(ruta).isDirectory()
    ? readdirSync(ruta).filter(esContactos).sort().map((n) => join(ruta, n))
    : [ruta]

const csvsDe = (archivo: string): string[] => {
  if (!archivo.toLowerCase().endsWith('.zip')) return [archivo]
  const destino = mkdtempSync(join(tmpdir(), 'zoho-personas-'))
  execFileSync('unzip', ['-q', '-o', archivo, '-d', destino])
  const csvs = archivosDe(destino).filter((n) => n.toLowerCase().endsWith('.csv'))
  return csvs.length > 0 ? csvs : morir(`${archivo} no tiene un ${PREFIJO}*.csv`)
}

const rutas = process.argv.slice(2).filter((a) => !a.startsWith('--')).map((r) => resolve(r))
const aplicar = process.argv.includes('--aplicar')
const url = process.env.PERSONAS_DATABASE_URL
if (rutas.length === 0 || url === undefined || url === '') {
  morir('uso: PERSONAS_DATABASE_URL=... node packages/db/src/import/personas-zoho-cli.ts <carpeta o Contactos_*.csv|zip> [...] [--aplicar]')
}

const archivos = rutas.flatMap(archivosDe)
if (archivos.length === 0) morir(`no hay ${PREFIJO}*.csv ni .zip en ${rutas.join(', ')}`)
const porId = new Map<string, Record<string, string>>()
for (const archivo of archivos) {
  for (const csv of csvsDe(archivo)) {
    for await (const fila of leerCsv(csv)) {
      const id = fila['ID de registro']?.trim() ?? ''
      if (id === '') continue
      const previa = porId.get(id)
      if (previa !== undefined && (previa['Hora de modificación'] ?? '') > (fila['Hora de modificación'] ?? '')) continue
      porId.set(id, fila)
    }
  }
}

const sql = postgres(url ?? '', { max: 1, prepare: false, onnotice: () => undefined })
const vinculosUrl = process.env.PERSONAS_VINCULOS_URL
const otra = vinculosUrl === undefined || vinculosUrl === '' ? null : postgres(vinculosUrl, { max: 1, prepare: false })
try {
  const vinculos = await vinculosDeClientes(otra ?? sql)
  const r = await sql.begin(async (tx) => {
    await marcarImportacion(tx, 'personas')
    return completarPersonas(tx, [...porId.values()], vinculos, todayInMendoza(), aplicar)
  })
  const salida = [
    `archivos leídos: ${String(archivos.length)}, contactos: ${String(r.leidas)} (con CUIT/CUIL o nacimiento: ${String(r.conDatos)})`,
    `  personas encontradas por vínculo: ${String(r.porVinculo)}, por DNI: ${String(r.porDni)}, sin persona en la base: ${String(r.sinPersona)}`,
    `CUIT/CUIL: ${String(r.cuil.enZoho)} en Zoho, ${String(r.cuil.aCompletar)} a completar, ${String(r.cuil.distintas)} con otro valor en Broker OS (no se tocan)`,
    `fecha de nacimiento: ${String(r.nacimiento.enZoho)} en Zoho, ${String(r.nacimiento.aCompletar)} a completar, ${String(r.nacimiento.distintas)} con otro valor en Broker OS (no se tocan)`,
    aplicar ? '✓ cambios aplicados' : 'dry run: no se escribió nada. Para cargar, repetir con --aplicar.',
  ]
  process.stdout.write(`${salida.join('\n')}\n`)
} finally {
  await sql.end()
  await otra?.end()
}
