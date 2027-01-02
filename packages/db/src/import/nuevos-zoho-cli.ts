// Agrega a Broker OS lo nuevo de un export de Zoho (ver nuevos-zoho.ts).
//
//   NUEVOS_DATABASE_URL=<base de destino> \
//   [NUEVOS_VINCULOS_URL=<base con party_source_link, si el destino no lo tiene>] \
//   node packages/db/src/import/nuevos-zoho-cli.ts <carpeta del export> [<otra carpeta>...] \
//   [--vigentes-por-refacturacion] [--aplicar]
//
// Con `--vigentes-por-refacturacion` sólo carga las pólizas no anuladas que siguen
// vigentes gracias a sus refacturaciones (ver vigentes-por-refacturacion.ts), y después
// les aplica esas refacturaciones como en refacturaciones-zoho.ts. Para eso conviene
// pasar el export completo y los parciales posteriores: Pólizas y Endosos de todos.
//
// La carpeta tiene los ZIP o los CSV que exporta Zoho: Cuentas_*, Contactos_*, Polizas_*,
// Endosos_* y Automotores_*, uno o varios por módulo (por ejemplo, dos rangos de fechas).
// Los ZIP se descomprimen en la carpeta temporal del sistema.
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
import { COLUMNAS_REQUERIDAS, cargarNuevos } from './nuevos-zoho.ts'
import type { Fila, LoteZoho } from './nuevos-zoho.ts'
import { todayInMendoza } from '../policy-edit.ts'
import { aplicarRefacturaciones, importesDeEndosos } from './refacturaciones-zoho.ts'
import type { ResumenRefacturaciones } from './refacturaciones-zoho.ts'
import { vigentesPorRefacturacion } from './vigentes-por-refacturacion.ts'
import { marcarImportacion } from './marcar-importacion.ts'

const morir = (mensaje: string): never => {
  process.stderr.write(`✗ ${mensaje}\n`)
  process.exit(1)
}

const carpetas = process.argv.slice(2).filter((a) => !a.startsWith('--')).map((c) => resolve(c))
const aplicar = process.argv.includes('--aplicar')
const soloRefacturadas = process.argv.includes('--vigentes-por-refacturacion')
const url = process.env.NUEVOS_DATABASE_URL
if (carpetas.length === 0 || url === undefined || url === '') {
  morir('uso: NUEVOS_DATABASE_URL=... node packages/db/src/import/nuevos-zoho-cli.ts <carpeta del export> [<otra carpeta>...] [--vigentes-por-refacturacion] [--aplicar]')
}

const MODULOS: Readonly<Record<keyof LoteZoho, string>> = {
  cuentas: 'Cuentas_',
  contactos: 'Contactos_',
  polizas: 'Polizas_',
  endosos: 'Endosos_',
  automotores: 'Automotores_',
}

/** Los archivos de un módulo: CSV o ZIP, uno o varios (Zoho agrega « (1)» al repetir el nombre). */
const archivos = (dir: string, prefijo: string): string[] =>
  readdirSync(dir)
    .filter((n) => n.startsWith(prefijo) && /\.(csv|zip)$/i.test(n))
    .sort()
    .map((n) => join(dir, n))

let descomprimidos: string | undefined
const csvsDe = (archivo: string, prefijo: string): string[] => {
  if (archivo.toLowerCase().endsWith('.csv')) return [archivo]
  descomprimidos ??= mkdtempSync(join(tmpdir(), 'zoho-nuevos-'))
  const destino = mkdtempSync(join(descomprimidos, prefijo))
  execFileSync('unzip', ['-q', '-o', archivo, '-d', destino])
  const csvs = archivos(destino, prefijo).filter((n) => n.toLowerCase().endsWith('.csv'))
  return csvs.length > 0 ? csvs : morir(`${archivo} no tiene un ${prefijo}*.csv`)
}

/**
 * Junta las filas de todos los archivos del módulo. Si un registro aparece en más de uno,
 * queda la versión con la «Hora de modificación» más reciente.
 */
const leerModulo = async (modulo: keyof LoteZoho, prefijo: string): Promise<{ filas: Fila[]; archivos: number; repetidas: number }> => {
  const porId = new Map<string, Fila>()
  const sinId: Fila[] = []
  let repetidas = 0
  const encontrados = carpetas.flatMap((carpeta) => archivos(carpeta, prefijo))
  for (const archivo of encontrados) {
    for (const csv of csvsDe(archivo, prefijo)) {
      let primera = true
      for await (const fila of leerCsv(csv)) {
        if (primera) {
          const faltan = COLUMNAS_REQUERIDAS[modulo].filter((c) => !(c in fila))
          if (faltan.length > 0) morir(`${archivo} no trae estas columnas: ${faltan.join(', ')}`)
          primera = false
        }
        const id = fila['ID de registro']?.trim() ?? ''
        if (id === '') {
          sinId.push(fila)
          continue
        }
        const previa = porId.get(id)
        if (previa !== undefined) {
          repetidas += 1
          if ((previa['Hora de modificación'] ?? '') > (fila['Hora de modificación'] ?? '')) continue
        }
        porId.set(id, fila)
      }
    }
  }
  return { filas: [...porId.values(), ...sinId], archivos: encontrados.length, repetidas }
}

const leidos = Object.fromEntries(
  await Promise.all(Object.entries(MODULOS).map(async ([m, p]) => [m, await leerModulo(m as keyof LoteZoho, p)] as const)),
) as Record<keyof LoteZoho, Awaited<ReturnType<typeof leerModulo>>>
const faltan = Object.entries(leidos).filter(([, r]) => r.archivos === 0).map(([m]) => m)
if (faltan.length === Object.keys(MODULOS).length) morir(`${carpetas.join(', ')} no tiene ningún export de Zoho`)

const completo: LoteZoho = {
  cuentas: leidos.cuentas.filas,
  contactos: leidos.contactos.filas,
  polizas: leidos.polizas.filas,
  endosos: leidos.endosos.filas,
  automotores: leidos.automotores.filas,
}
const lote = soloRefacturadas ? vigentesPorRefacturacion(completo, todayInMendoza()) : completo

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
  let refacturaciones: ResumenRefacturaciones | undefined
  try {
    await sql.begin(async (tx) => {
      await marcarImportacion(tx, 'nuevos')
      resumen = await cargarNuevos(tx, lote, vinculosExternos)
      if (soloRefacturadas) {
        const ids = lote.endosos.map((f) => f['ID de registro']?.trim() ?? '').filter((id) => id !== '')
        refacturaciones = await aplicarRefacturaciones(tx, importesDeEndosos(lote.endosos), ids)
      }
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
      `archivos leídos: ${Object.entries(leidos).map(([m, x]) => `${m} ${n(x.archivos)}`).join(', ')}`,
      `registros repetidos entre archivos (queda el más reciente): ${n(Object.values(leidos).reduce((t, x) => t + x.repetidas, 0))}`,
      `vínculos con Zoho leídos de otra base: ${n(vinculosExternos.size)}`,
      ...(soloRefacturadas ? [`sólo vigentes por refacturación: ${n(lote.polizas.length)} de ${n(completo.polizas.length)} pólizas`] : []),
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
      ...(refacturaciones === undefined
        ? []
        : [
            `refacturaciones aplicadas: ${n(refacturaciones.versiones)} en ${n(refacturaciones.polizas)} pólizas (pasan a Vigente: ${n(refacturaciones.pasanAVigente)}, no se aplican: ${n(refacturaciones.omitidas)})`,
          ]),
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
