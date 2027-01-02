// Aplica a las pólizas las refacturaciones de Zoho ya importadas (ver refacturaciones-zoho.ts).
//
//   REFACTURACIONES_DATABASE_URL=<base de destino> \
//   node packages/db/src/import/refacturaciones-zoho-cli.ts [<carpeta del export>] [--aplicar]
//
// La carpeta es opcional: de sus Endosos_* (CSV o ZIP, uno o varios) toma la prima y el
// premio de cada refacturación. Sin ella, cada versión nueva conserva los importes de la
// anterior. Sin `--aplicar` corre todo en una transacción que se revierte y sólo informa
// conteos. Con `--aplicar` lo deja escrito, todo junto o nada.

import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import postgres from 'postgres'

import { leerCsv } from './csv.ts'
import { aplicarRefacturaciones, importesDeEndosos } from './refacturaciones-zoho.ts'
import type { ImportesDeEndoso, ResumenRefacturaciones } from './refacturaciones-zoho.ts'
import { marcarImportacion } from './marcar-importacion.ts'

const morir = (mensaje: string): never => {
  process.stderr.write(`✗ ${mensaje}\n`)
  process.exit(1)
}

const [carpetaArg] = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const aplicar = process.argv.includes('--aplicar')
const url = process.env.REFACTURACIONES_DATABASE_URL
if (url === undefined || url === '') {
  morir('uso: REFACTURACIONES_DATABASE_URL=... node packages/db/src/import/refacturaciones-zoho-cli.ts [<carpeta del export>] [--aplicar]')
}

const endososDe = (dir: string): string[] =>
  readdirSync(dir)
    .filter((n) => n.startsWith('Endosos_') && /\.(csv|zip)$/i.test(n))
    .sort()
    .map((n) => join(dir, n))

const leerImportes = async (carpeta: string): Promise<{ importes: ImportesDeEndoso; archivos: number }> => {
  const filas: Record<string, string>[] = []
  const archivos = endososDe(carpeta)
  for (const archivo of archivos) {
    let csvs = [archivo]
    if (archivo.toLowerCase().endsWith('.zip')) {
      const destino = mkdtempSync(join(tmpdir(), 'zoho-endosos-'))
      execFileSync('unzip', ['-q', '-o', archivo, '-d', destino])
      csvs = endososDe(destino).filter((n) => n.toLowerCase().endsWith('.csv'))
    }
    for (const csv of csvs) {
      for await (const fila of leerCsv(csv)) {
        if (!('Prima' in fila) || !('Premio' in fila)) morir(`${archivo} no trae las columnas Prima y Premio`)
        filas.push(fila)
      }
    }
  }
  return { importes: importesDeEndosos(filas), archivos: archivos.length }
}

const { importes, archivos } = carpetaArg === undefined ? { importes: new Map(), archivos: 0 } : await leerImportes(resolve(carpetaArg))

const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url ?? '') || !(url ?? '').includes('@')
const sql = postgres(url ?? '', { max: 1, prepare: false, ssl: local ? false : 'require', onnotice: () => undefined })
const destino = new URL(url ?? '')

class Revertir extends Error {}

try {
  let resumen: ResumenRefacturaciones | undefined
  try {
    await sql.begin(async (tx) => {
      await marcarImportacion(tx, 'refacturaciones')
      resumen = await aplicarRefacturaciones(tx, importes)
      if (!aplicar) throw new Revertir()
    })
  } catch (error) {
    if (!(error instanceof Revertir)) throw error
  }
  if (resumen === undefined) throw new Error('no se obtuvo resumen')
  const n = String
  process.stdout.write(
    [
      `base: ${destino.hostname || 'local'}/${destino.pathname.replace(/^\//, '')}`,
      `archivos de endosos leídos: ${n(archivos)} (importes de ${n(importes.size)} endosos)`,
      `pólizas actualizadas: ${n(resumen.polizas)} (pasan a Vigente: ${n(resumen.pasanAVigente)})`,
      `versiones nuevas por refacturación: ${n(resumen.versiones)} (con prima y premio del endoso: ${n(resumen.conImportes)})`,
      `refacturaciones que no se aplican (anteriores a la versión vigente o sin fechas): ${n(resumen.omitidas)}`,
      '',
      aplicar ? '✓ cambios aplicados.' : 'dry run: no se escribió nada. Para cargar, repetir con --aplicar.',
      '',
    ].join('\n'),
  )
} finally {
  await sql.end()
}
