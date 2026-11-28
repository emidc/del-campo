// Agrega a Broker OS lo nuevo de un export de Zoho (ver nuevos-zoho.ts).
//
//   NUEVOS_DATABASE_URL=<base de destino> \
//   [NUEVOS_VINCULOS_URL=<base con party_source_link, si el destino no lo tiene>] \
//   node packages/db/src/import/nuevos-zoho-cli.ts <carpeta del export> [--aplicar]
//
// La carpeta tiene los ZIP o los CSV que exporta Zoho: Cuentas_*, Contactos_*, Polizas_*,
// Endosos_* y Automotores_*. Los ZIP se descomprimen en la carpeta temporal del sistema.
//
// Sin `--aplicar` hace todo en una transacción que se revierte y sólo informa conteos. Con
// `--aplicar` lo deja escrito, todo junto o nada. La lista para revisar (módulo, ID de
// Zoho y motivo, sin datos del cliente) va a un CSV en la carpeta temporal, nunca al
// repositorio. Correrlo dos veces no carga nada nuevo.

import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import postgres from 'postgres'

import { leerCsv } from './csv.ts'
import { cargarNuevos, columnasFaltantes } from './nuevos-zoho.ts'
import type { Fila, LoteZoho } from './nuevos-zoho.ts'

const morir = (mensaje: string): never => {
  process.stderr.write(`✗ ${mensaje}\n`)
  process.exit(1)
}

const [carpetaArg] = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const aplicar = process.argv.includes('--aplicar')
const url = process.env.NUEVOS_DATABASE_URL
if (carpetaArg === undefined || url === undefined || url === '') {
  morir('uso: NUEVOS_DATABASE_URL=... node packages/db/src/import/nuevos-zoho-cli.ts <carpeta del export> [--aplicar]')
}
const carpeta = resolve(carpetaArg ?? '')

const MODULOS: Readonly<Record<keyof LoteZoho, string>> = {
  cuentas: 'Cuentas_',
  contactos: 'Contactos_',
  polizas: 'Polizas_',
  endosos: 'Endosos_',
  automotores: 'Automotores_',
}

const buscar = (dir: string, prefijo: string, extension: string): string | undefined => {
  const hallados = readdirSync(dir).filter((n) => n.startsWith(prefijo) && n.toLowerCase().endsWith(extension))
  if (hallados.length > 1) morir(`hay más de un ${prefijo}*${extension} en ${dir}`)
  return hallados[0] === undefined ? undefined : join(dir, hallados[0])
}

let descomprimidos: string | undefined
const rutaCsv = (prefijo: string): string | undefined => {
  const csv = buscar(carpeta, prefijo, '.csv')
  if (csv !== undefined) return csv
  const zip = buscar(carpeta, prefijo, '.zip')
  if (zip === undefined) return undefined
  descomprimidos ??= mkdtempSync(join(tmpdir(), 'zoho-nuevos-'))
  const destino = mkdtempSync(join(descomprimidos, prefijo))
  execFileSync('unzip', ['-q', '-o', zip, '-d', destino])
  return buscar(destino, prefijo, '.csv') ?? morir(`${zip} no tiene un ${prefijo}*.csv`)
}

const leer = async (ruta: string | undefined): Promise<Fila[]> => {
  if (ruta === undefined) return []
  const filas: Fila[] = []
  for await (const fila of leerCsv(ruta)) filas.push(fila)
  return filas
}

const rutas = Object.fromEntries(Object.entries(MODULOS).map(([m, p]) => [m, rutaCsv(p)])) as Record<keyof LoteZoho, string | undefined>
const faltan = Object.entries(rutas).filter(([, r]) => r === undefined).map(([m]) => m)
if (faltan.length === Object.keys(MODULOS).length) morir(`${carpeta} no tiene ningún export de Zoho`)

const lote: LoteZoho = {
  cuentas: await leer(rutas.cuentas),
  contactos: await leer(rutas.contactos),
  polizas: await leer(rutas.polizas),
  endosos: await leer(rutas.endosos),
  automotores: await leer(rutas.automotores),
}
const sinColumna = columnasFaltantes(lote)
if (sinColumna.length > 0) morir(`el export no trae estas columnas:\n  ${sinColumna.join('\n  ')}`)

const conectarA = (u: string): postgres.Sql => {
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(u) || !u.includes('@')
  return postgres(u, { max: 1, prepare: false, ssl: local ? false : 'require', onnotice: () => undefined })
}
const destino = new URL(url ?? '')
const sql = conectarA(url ?? '')
const urlVinculos = process.env.NUEVOS_VINCULOS_URL
const sqlVinculos = urlVinculos === undefined || urlVinculos === '' ? null : conectarA(urlVinculos)

class Revertir extends Error {}

try {
  const vinculosExternos =
    sqlVinculos === null
      ? new Map<string, string>()
      : new Map(
          (
            await sqlVinculos<{ k: string; party_id: string }[]>`
              select source_entity_type || ':' || source_record_id as k, party_id::text as party_id
              from party_source_link where source_system = 'Zoho' and source_entity_type in ('Contactos', 'Cuentas')`
          ).map((r) => [r.k, r.party_id]),
        )

  let resumen: Awaited<ReturnType<typeof cargarNuevos>> | undefined
  try {
    await sql.begin(async (tx) => {
      resumen = await cargarNuevos(tx, lote, vinculosExternos)
      if (!aplicar) throw new Revertir()
    })
  } catch (error) {
    if (!(error instanceof Revertir)) throw error
  }
  if (resumen === undefined) throw new Error('la carga no devolvió resumen')
  const r = resumen

  const salida = join(tmpdir(), `zoho-nuevos-revisar-${String(Date.now())}.csv`)
  writeFileSync(salida, ['modulo,zoho_id,motivo', ...r.revisar.map((x) => [x.modulo, x.zohoId, x.motivo].join(','))].join('\n') + '\n')
  const porMotivo = new Map<string, number>()
  for (const x of r.revisar) porMotivo.set(`${x.modulo} ${x.motivo}`, (porMotivo.get(`${x.modulo} ${x.motivo}`) ?? 0) + 1)

  const n = String
  process.stdout.write(
    [
      `base: ${destino.hostname || 'local'}/${destino.pathname.replace(/^\//, '')}`,
      `módulos sin archivo: ${faltan.length === 0 ? 'ninguno' : faltan.join(', ')}`,
      `vínculos con Zoho leídos de otra base: ${n(vinculosExternos.size)}`,
      '',
      `clientes ya cargados: ${n(r.clientes.yaEstaban)}`,
      `clientes reconocidos por CUIT o DNI: ${n(r.clientes.reconocidosPorIdentificador)} (prospectos que pasan a cliente: ${n(r.clientes.prospectosConvertidos)})`,
      `clientes nuevos: ${n(r.clientes.nuevos.empresas)} empresas, ${n(r.clientes.nuevos.personas)} personas`,
      `personas vinculadas a su empresa: ${n(r.clientes.membresias)}`,
      '',
      `pólizas leídas: ${n(r.polizas.leidas)}`,
      `  ya importadas: ${n(r.polizas.yaEstaban)}`,
      `  ya cargadas en Broker OS (misma compañía y número): ${n(r.polizas.yaCargadasEnBrokerOs)}`,
      `  nuevas: ${n(r.polizas.nuevas)} (con documento de Drive: ${n(r.polizas.conDocumento)})`,
      `  renovaciones vinculadas a la anterior: ${n(r.polizas.renovacionesVinculadas)} (anteriores que pasan a Renovada: ${n(r.polizas.anterioresMarcadasRenovadas)})`,
      `endosos leídos: ${n(r.endosos.leidos)}, nuevos: ${n(r.endosos.nuevos)}, ya estaban: ${n(r.endosos.yaEstaban)}, de pólizas que no están en Broker OS: ${n(r.endosos.sinPoliza)}`,
      `teléfonos y mails: ${n(r.contactos.altas)} altas, ${n(r.contactos.aFormato)} a formato +54, ${n(r.contactos.bajasPorRepetidos)} bajas por repetidos, ${n(r.contactos.aRevisar)} a revisar`,
      `carpetas de Drive: ${n(r.carpetas.nuevas)} nuevas, ${n(r.carpetas.yaTenian)} ya tenían`,
      `automotores: ${n(r.automotores.nuevos)} nuevos, ${n(r.automotores.vinculos)} vínculos con póliza, ${n(r.automotores.yaCargados)} ya cargados, ${n(r.automotores.aRevisar)} a revisar`,
      '',
      `a revisar: ${n(r.revisar.length)}`,
      ...[...porMotivo].sort().map(([m, c]) => `  ${m}: ${n(c)}`),
      `lista para revisar: ${salida}`,
      '',
      aplicar ? '✓ cambios aplicados.' : 'dry run: no se escribió nada. Para cargar, repetir con --aplicar.',
      '',
    ].join('\n'),
  )
} finally {
  await sql.end()
  if (sqlVinculos !== null) await sqlVinculos.end()
}
