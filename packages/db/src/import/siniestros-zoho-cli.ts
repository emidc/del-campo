// Importa de Zoho a Broker OS los proveedores, los siniestros y las notas de los siniestros
// (ver proveedores-zoho.ts, siniestros-zoho.ts y notas-siniestros-zoho.ts), en ese orden y en
// una sola transacción.
//
//   SINIESTROS_DATABASE_URL=<base de destino> \
//   [SINIESTROS_VINCULOS_URL=<base con party_source_link, si el destino no lo tiene>] \
//   node packages/db/src/import/siniestros-zoho-cli.ts \
//     [Proveedores_*.csv|zip] <Siniestros_*.csv|zip> [Notas_Siniestros_*.csv|zip] [...] --usuario=<correo> [--aplicar]
//
// `--usuario` es el integrante del equipo a cuyo nombre quedan el alta, los tildes y las notas
// importadas. Si un siniestro aparece en más de un archivo, queda el de «Hora de
// modificación» más reciente. Sin `--aplicar` todo corre en una transacción que se revierte
// y sólo informa conteos.

import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'

import postgres from 'postgres'

import { CLAIM_STAGE_LABELS } from '../service-case.ts'
import { vinculosDeClientes } from './completar-desde-zoho.ts'
import { leerCsv } from './csv.ts'
import { importarNotasDeSiniestros } from './notas-siniestros-zoho.ts'
import { importarProveedores } from './proveedores-zoho.ts'
import { importarSiniestros } from './siniestros-zoho.ts'
import { marcarImportacion } from './marcar-importacion.ts'

const morir = (mensaje: string): never => {
  process.stderr.write(`✗ ${mensaje}\n`)
  process.exit(1)
}

type Modulo = 'Proveedores' | 'Siniestros' | 'Notas_Siniestros'
const MODULOS: readonly Modulo[] = ['Notas_Siniestros', 'Proveedores', 'Siniestros']
const moduloDe = (n: string): Modulo | null =>
  /\.(csv|zip)$/i.test(n) ? (MODULOS.find((m) => basename(n).startsWith(`${m}_`)) ?? null) : null

const archivosDe = (ruta: string): string[] =>
  statSync(ruta).isDirectory()
    ? readdirSync(ruta).filter((n) => moduloDe(n) !== null).sort().map((n) => join(ruta, n))
    : [ruta]

const csvsDe = (archivo: string): string[] => {
  if (!archivo.toLowerCase().endsWith('.zip')) return [archivo]
  const destino = mkdtempSync(join(tmpdir(), 'zoho-siniestros-'))
  execFileSync('unzip', ['-q', '-o', archivo, '-d', destino])
  const csvs = archivosDe(destino).filter((n) => n.toLowerCase().endsWith('.csv') && moduloDe(n) === moduloDe(archivo))
  return csvs.length > 0 ? csvs : morir(`${archivo} no tiene un ${moduloDe(archivo) ?? ''}_*.csv`)
}

const rutas = process.argv.slice(2).filter((a) => !a.startsWith('--')).map((r) => resolve(r))
const aplicar = process.argv.includes('--aplicar')
const correo = process.argv.find((a) => a.startsWith('--usuario='))?.slice('--usuario='.length).trim().toLowerCase() ?? ''
const url = process.env.SINIESTROS_DATABASE_URL
if (rutas.length === 0 || url === undefined || url === '' || correo === '') {
  morir(
    'uso: SINIESTROS_DATABASE_URL=... node packages/db/src/import/siniestros-zoho-cli.ts [Proveedores_*] <Siniestros_*> [Notas_Siniestros_*] --usuario=<correo> [--aplicar]',
  )
}

const archivos = rutas.flatMap(archivosDe)
for (const a of archivos) if (moduloDe(a) === null) morir(`${a}: se esperan Proveedores_, Siniestros_ o Notas_Siniestros_ (.csv o .zip)`)
if (!archivos.some((a) => moduloDe(a) === 'Siniestros')) morir(`no hay Siniestros_*.csv ni .zip en ${rutas.join(', ')}`)
/** Las filas de un módulo, una por «ID de registro»: la de «Hora de modificación» más reciente. */
const leer = async (modulo: Modulo): Promise<Record<string, string>[]> => {
  const porId = new Map<string, Record<string, string>>()
  for (const archivo of archivos.filter((a) => moduloDe(a) === modulo)) {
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
  return [...porId.values()]
}
const [filasDeProveedores, filasDeSiniestros, filasDeNotas] = [await leer('Proveedores'), await leer('Siniestros'), await leer('Notas_Siniestros')]

const sql = postgres(url ?? '', { max: 1, prepare: false, onnotice: () => undefined })
const vinculosUrl = process.env.SINIESTROS_VINCULOS_URL
const otra = vinculosUrl === undefined || vinculosUrl === '' ? null : postgres(vinculosUrl, { max: 1, prepare: false })

class Prueba extends Error {}

try {
  const [usuario] = await sql<{ id: string }[]>`
    select id::text as id from app_user where lower(email) = ${correo} and status = 'ACTIVE'
  `
  if (usuario === undefined) morir(`no hay un integrante activo con el correo ${correo}`)
  const vinculos = await vinculosDeClientes(otra ?? sql)
  let resumen: Awaited<ReturnType<typeof importarSiniestros>> | null = null
  let deProveedores: Awaited<ReturnType<typeof importarProveedores>> | null = null
  let deNotas: Awaited<ReturnType<typeof importarNotasDeSiniestros>> | null = null
  try {
    await sql.begin(async (tx) => {
      await marcarImportacion(tx, 'siniestros')
      // La prueba carga igual, para pasar por los controles de la base, y después revierte.
      if (filasDeProveedores.length > 0) deProveedores = await importarProveedores(tx, filasDeProveedores)
      resumen = await importarSiniestros(tx, filasDeSiniestros, vinculos, usuario?.id ?? '')
      if (filasDeNotas.length > 0) deNotas = await importarNotasDeSiniestros(tx, filasDeNotas, usuario?.id ?? '')
      if (!aplicar) throw new Prueba()
    })
  } catch (error) {
    if (!(error instanceof Prueba)) throw error
  }
  const r = resumen as Awaited<ReturnType<typeof importarSiniestros>> | null
  const p = deProveedores as Awaited<ReturnType<typeof importarProveedores>> | null
  const n = deNotas as Awaited<ReturnType<typeof importarNotasDeSiniestros>> | null
  if (r === null) morir('no se pudo planificar la importación')
  else {
    const etapas = Object.entries(r.abiertosPorEtapa)
      .map(([etapa, n]) => `${CLAIM_STAGE_LABELS[etapa as keyof typeof CLAIM_STAGE_LABELS]} ${String(n)}`)
      .join(', ')
    const salida = [
      `archivos leídos: ${String(archivos.length)}`,
      p === null
        ? null
        : `proveedores: ${String(p.leidos)} (ya vinculados antes: ${String(p.yaVinculados)}): aseguradoras del catálogo ${String(p.companias)}, ya estaban por nombre ${String(p.existentes)}, no se crean ${String(p.sinCrear.length)}${p.sinCrear.length === 0 ? '' : ` (${p.sinCrear.join(', ')})`}; teléfonos y correos sumados: ${String(p.telefonosYCorreos)}`,
      `siniestros: ${String(r.leidos)} (ya importados antes: ${String(r.yaImportados)})`,
      `a importar: ${String(r.aImportar)}: ${String(r.cerrados)} cerrados y ${String(r.aImportar - r.cerrados)} abiertos${etapas === '' ? '' : ` (${etapas})`}`,
      `  cliente por vínculo con Zoho: ${String(r.clientePorVinculo)}, por tomador de la póliza: ${String(r.clientePorPoliza)}, sin cliente en la base (no se importan): ${String(r.sinCliente)}`,
      `  con póliza de Broker OS: ${String(r.conPoliza)}, con número de póliza que no está en Broker OS (queda el número): ${String(r.polizaSinEncontrar)}`,
      r.polizaDeOtroCliente === 0
        ? null
        : `  con número de una póliza de otro cliente (no se enlaza, queda el número): ${String(r.polizaDeOtroCliente)}`,
      r.companiasSinEncontrar.length === 0 ? null : `  compañías de Zoho que no están en Broker OS (quedan sin compañía): ${r.companiasSinEncontrar.join(', ')}`,
      r.estadosDesconocidos.length === 0 ? null : `  estados de Zoho desconocidos (entran abiertos, en Denuncia): ${r.estadosDesconocidos.join(', ')}`,
      r.monedasDesconocidas.length === 0 ? null : `  monedas desconocidas (entran en pesos): ${r.monedasDesconocidas.join(', ')}`,
      r.ilegibles.length === 0 ? null : `  datos ilegibles que entran vacíos (${String(r.ilegibles.length)}): ${r.ilegibles.join('; ')}`,
      r.liquidadoresNuevos.length === 0
        ? null
        : `  estudios liquidadores nuevos, se crean como proveedores (${String(r.liquidadoresNuevos.length)}): ${r.liquidadoresNuevos.join(', ')}`,
      r.sinClienteIds.length === 0 ? null : `  ID de registro de Zoho sin cliente: ${r.sinClienteIds.join(', ')}`,
      n === null
        ? null
        : `notas de siniestros: ${String(n.leidas)} (ya importadas antes: ${String(n.yaImportadas)}), a importar: ${String(n.aImportar)}, de siniestros que no están en Broker OS: ${String(n.sinSiniestro)}, vacías: ${String(n.vacias)}`,
      aplicar ? '✓ cargado' : 'prueba: se cargó y se revirtió, no quedó nada escrito. Para cargar, repetir con --aplicar.',
    ].filter((l) => l !== null)
    process.stdout.write(`${salida.join('\n')}\n`)
  }
} finally {
  await sql.end()
  await otra?.end()
}
