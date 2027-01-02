// Pasa a nombre propio lo que quedó cargado todo en mayúsculas (ver nombre-propio.ts).
//
//   NOMBRE_PROPIO_DATABASE_URL=<base> \
//   node packages/db/src/import/nombre-propio-cli.ts --usuario=<correo> [--aplicar]
//
// `--usuario` es el integrante del equipo a cuyo nombre quedan los cambios en la auditoría.
// Sin `--aplicar` todo corre en una transacción que se revierte y sólo informa conteos y
// algunos ejemplos.

import postgres from 'postgres'

import { pasarANombrePropio, type ResultadoNombrePropio } from './nombre-propio.ts'
import { marcarImportacion } from './marcar-importacion.ts'

const morir = (mensaje: string): never => {
  process.stderr.write(`✗ ${mensaje}\n`)
  process.exit(1)
}

const aplicar = process.argv.includes('--aplicar')
const correo = process.argv.find((a) => a.startsWith('--usuario='))?.slice('--usuario='.length).trim().toLowerCase() ?? ''
const url = process.env.NOMBRE_PROPIO_DATABASE_URL ?? ''
if (url === '' || correo === '') morir('uso: NOMBRE_PROPIO_DATABASE_URL=... node packages/db/src/import/nombre-propio-cli.ts --usuario=<correo> [--aplicar]')

const sql = postgres(url, { max: 1, prepare: false, onnotice: () => undefined })

class Prueba extends Error {}

try {
  const [usuario] = await sql<{ id: string }[]>`
    select id::text as id from app_user where lower(email) = ${correo} and status = 'ACTIVE'`
  if (usuario === undefined) morir(`no hay un integrante activo con el correo ${correo}`)
  let resultado: ResultadoNombrePropio | null = null
  try {
    await sql.begin(async (tx) => {
      await marcarImportacion(tx, 'nombre_propio')
      resultado = await pasarANombrePropio(tx, usuario?.id ?? '')
      if (!aplicar) throw new Prueba()
    })
  } catch (error) {
    if (!(error instanceof Prueba)) throw error
  }
  const r = resultado as ResultadoNombrePropio | null
  if (r === null) morir('no se pudo calcular el cambio')
  else {
    const salida = [
      `personas: ${String(r.personas)}`,
      `empresas: ${String(r.empresas)}`,
      `vehículos: ${String(r.vehiculos)}`,
      `siniestros: ${String(r.siniestros)}`,
      `interlocutores: ${String(r.interlocutores)}`,
      ...(r.ejemplos.length === 0 ? [] : ['ejemplos:', ...r.ejemplos.map((e) => `  ${e}`)]),
      aplicar ? '✓ aplicado' : 'prueba: se calculó y se revirtió, no quedó nada escrito. Para aplicar, repetir con --aplicar.',
    ]
    process.stdout.write(`${salida.join('\n')}\n`)
  }
} finally {
  await sql.end()
}
