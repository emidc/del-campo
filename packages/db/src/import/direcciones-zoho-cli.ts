// Completa la dirección de los clientes ya cargados con la de los Contactos y Cuentas de
// Zoho (ver direcciones-zoho.ts).
//
//   DIRECCIONES_DATABASE_URL=<base de destino> \
//   [DIRECCIONES_VINCULOS_URL=<base con party_source_link, si el destino no lo tiene>] \
//   node packages/db/src/import/direcciones-zoho-cli.ts <carpeta o archivo> [<otro>...] [--aplicar]
//
// Cada argumento es un Contactos_*.csv|zip o Cuentas_*.csv|zip, o una carpeta que los
// tenga. Si un registro aparece en más de un archivo, queda el de «Hora de modificación»
// más reciente. Sin `--aplicar` no escribe nada: sólo informa conteos.

import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'

import postgres from 'postgres'

import { vinculosDeClientes } from './completar-desde-zoho.ts'
import { leerCsv } from './csv.ts'
import { completarDirecciones } from './direcciones-zoho.ts'
import { marcarImportacion } from './marcar-importacion.ts'

const morir = (mensaje: string): never => {
  process.stderr.write(`✗ ${mensaje}\n`)
  process.exit(1)
}

const MODULOS = ['Contactos', 'Cuentas'] as const
type Modulo = (typeof MODULOS)[number]
const moduloDe = (n: string): Modulo | null =>
  /\.(csv|zip)$/i.test(n) ? (MODULOS.find((m) => basename(n).startsWith(`${m}_`)) ?? null) : null

const archivosDe = (ruta: string): string[] =>
  statSync(ruta).isDirectory()
    ? readdirSync(ruta).filter((n) => moduloDe(n) !== null).sort().map((n) => join(ruta, n))
    : [ruta]

const csvsDe = (archivo: string): string[] => {
  if (!archivo.toLowerCase().endsWith('.zip')) return [archivo]
  const destino = mkdtempSync(join(tmpdir(), 'zoho-direcciones-'))
  execFileSync('unzip', ['-q', '-o', archivo, '-d', destino])
  const csvs = archivosDe(destino).filter((n) => n.toLowerCase().endsWith('.csv'))
  return csvs.length > 0 ? csvs : morir(`${archivo} no tiene un Contactos_*.csv ni Cuentas_*.csv`)
}

const rutas = process.argv.slice(2).filter((a) => !a.startsWith('--')).map((r) => resolve(r))
const aplicar = process.argv.includes('--aplicar')
const url = process.env.DIRECCIONES_DATABASE_URL
if (rutas.length === 0 || url === undefined || url === '') {
  morir('uso: DIRECCIONES_DATABASE_URL=... node packages/db/src/import/direcciones-zoho-cli.ts <carpeta o Contactos_*|Cuentas_*.csv|zip> [...] [--aplicar]')
}

const archivos = rutas.flatMap(archivosDe)
if (archivos.length === 0) morir(`no hay Contactos_* ni Cuentas_* en ${rutas.join(', ')}`)
const porModulo: Record<Modulo, Map<string, Record<string, string>>> = { Contactos: new Map(), Cuentas: new Map() }
for (const archivo of archivos) {
  for (const csv of csvsDe(archivo)) {
    const modulo = moduloDe(csv)
    if (modulo === null) continue
    const porId = porModulo[modulo]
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
const vinculosUrl = process.env.DIRECCIONES_VINCULOS_URL
const otra = vinculosUrl === undefined || vinculosUrl === '' ? null : postgres(vinculosUrl, { max: 1, prepare: false })
try {
  const vinculos = await vinculosDeClientes(otra ?? sql)
  const r = await sql.begin(async (tx) => {
    await marcarImportacion(tx, 'direcciones')
    return completarDirecciones(tx, [...porModulo.Contactos.values()], [...porModulo.Cuentas.values()], vinculos, aplicar)
  })
  const salida = [
    `archivos leídos: ${String(archivos.length)}, registros: ${String(r.leidas)} (contactos ${String(porModulo.Contactos.size)}, cuentas ${String(porModulo.Cuentas.size)})`,
    `con dirección en Zoho: ${String(r.conDireccion)}, sin cliente en la base: ${String(r.sinCliente)}`,
    `clientes que ya tenían dirección (no se tocan): ${String(r.yaTenian)}, a completar: ${String(r.aCompletar)}`,
    aplicar ? '✓ cambios aplicados' : 'dry run: no se escribió nada. Para cargar, repetir con --aplicar.',
  ]
  process.stdout.write(`${salida.join('\n')}\n`)
} finally {
  await sql.end()
  await otra?.end()
}
