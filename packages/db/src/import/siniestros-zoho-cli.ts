// Importa el módulo Siniestros de Zoho a Broker OS (ver siniestros-zoho.ts).
//
//   SINIESTROS_DATABASE_URL=<base de destino> \
//   [SINIESTROS_VINCULOS_URL=<base con party_source_link, si el destino no lo tiene>] \
//   node packages/db/src/import/siniestros-zoho-cli.ts <Siniestros_*.csv|zip> [...] --usuario=<correo> [--aplicar]
//
// `--usuario` es el integrante del equipo a cuyo nombre quedan el alta y los tildes
// importados. Si un siniestro aparece en más de un archivo, queda el de «Hora de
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
import { importarSiniestros } from './siniestros-zoho.ts'

const morir = (mensaje: string): never => {
  process.stderr.write(`✗ ${mensaje}\n`)
  process.exit(1)
}

const PREFIJO = 'Siniestros_'
const esSiniestros = (n: string): boolean => basename(n).startsWith(PREFIJO) && /\.(csv|zip)$/i.test(n)

const archivosDe = (ruta: string): string[] =>
  statSync(ruta).isDirectory()
    ? readdirSync(ruta).filter(esSiniestros).sort().map((n) => join(ruta, n))
    : [ruta]

const csvsDe = (archivo: string): string[] => {
  if (!archivo.toLowerCase().endsWith('.zip')) return [archivo]
  const destino = mkdtempSync(join(tmpdir(), 'zoho-siniestros-'))
  execFileSync('unzip', ['-q', '-o', archivo, '-d', destino])
  const csvs = archivosDe(destino).filter((n) => n.toLowerCase().endsWith('.csv'))
  return csvs.length > 0 ? csvs : morir(`${archivo} no tiene un ${PREFIJO}*.csv`)
}

const rutas = process.argv.slice(2).filter((a) => !a.startsWith('--')).map((r) => resolve(r))
const aplicar = process.argv.includes('--aplicar')
const correo = process.argv.find((a) => a.startsWith('--usuario='))?.slice('--usuario='.length).trim().toLowerCase() ?? ''
const url = process.env.SINIESTROS_DATABASE_URL
if (rutas.length === 0 || url === undefined || url === '' || correo === '') {
  morir(
    'uso: SINIESTROS_DATABASE_URL=... node packages/db/src/import/siniestros-zoho-cli.ts <Siniestros_*.csv|zip> --usuario=<correo> [--aplicar]',
  )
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
  try {
    await sql.begin(async (tx) => {
      // La prueba carga igual, para pasar por los controles de la base, y después revierte.
      resumen = await importarSiniestros(tx, [...porId.values()], vinculos, usuario?.id ?? '')
      if (!aplicar) throw new Prueba()
    })
  } catch (error) {
    if (!(error instanceof Prueba)) throw error
  }
  const r = resumen as Awaited<ReturnType<typeof importarSiniestros>> | null
  if (r === null) morir('no se pudo planificar la importación')
  else {
    const etapas = Object.entries(r.abiertosPorEtapa)
      .map(([etapa, n]) => `${CLAIM_STAGE_LABELS[etapa as keyof typeof CLAIM_STAGE_LABELS]} ${String(n)}`)
      .join(', ')
    const salida = [
      `archivos leídos: ${String(archivos.length)}, siniestros: ${String(r.leidos)} (ya importados antes: ${String(r.yaImportados)})`,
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
      r.sinClienteIds.length === 0 ? null : `  ID de registro de Zoho sin cliente: ${r.sinClienteIds.join(', ')}`,
      aplicar ? '✓ siniestros cargados' : 'prueba: se cargó y se revirtió, no quedó nada escrito. Para cargar, repetir con --aplicar.',
    ].filter((l) => l !== null)
    process.stdout.write(`${salida.join('\n')}\n`)
  }
} finally {
  await sql.end()
  await otra?.end()
}
