// Lista las pólizas que un endoso dejó Vencidas aunque su fin de vigencia es futuro, y las
// pasa a Vigente cuando Emiliano aprobó la lista.
//
//   pnpm polizas:reactivar --base <nombre> [--host <host>] --usuario <correo> [--aplicar --cantidad <n>]
//
// `--base` y, contra un host remoto, `--host` repiten los de DATABASE_URL, como en
// cuotas-cli.ts. Sin --aplicar sólo lista. Con --aplicar hay que repetir cuántas pólizas
// tenía la lista aprobada: si la cantidad ya no coincide, no cambia nada. Los cambios quedan a
// nombre de --usuario. Correrlo dos veces no cambia nada nuevo.

import { parseArgs } from 'node:util'

import postgres from 'postgres'

import { findWronglyExpired, reactivateWronglyExpired, todayInMendoza } from './policy-edit.ts'

const morir = (mensaje: string): never => {
  process.stderr.write(`${mensaje}\n`)
  process.exit(2)
}

const { values } = parseArgs({
  options: {
    base: { type: 'string' },
    host: { type: 'string' },
    usuario: { type: 'string' },
    aplicar: { type: 'boolean', default: false },
    cantidad: { type: 'string' },
  },
})

const url = process.env.DATABASE_URL ?? morir('Falta DATABASE_URL.')
const destino = new URL(url)
const nombreBase = destino.pathname.replace(/^\//, '')
if (values.base !== nombreBase) morir(`--base no coincide con la base de DATABASE_URL (${nombreBase}).`)
const HOSTS_LOCALES = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])
if (!HOSTS_LOCALES.has(destino.hostname) && values.host !== destino.hostname)
  morir('DATABASE_URL apunta a un host remoto: repetilo con --host para confirmar (requiere la aprobación de Emiliano).')
const correo = values.usuario ?? morir('Falta --usuario <correo del integrante del equipo>.')
if (values.aplicar && values.cantidad === undefined) morir('Con --aplicar, repetí en --cantidad cuántas pólizas tenía la lista aprobada.')

const sql = postgres(url, { max: 1, prepare: false, onnotice: () => undefined })
try {
  await sql.begin(async (tx) => {
    const [usuario] = await tx<{ id: string }[]>`
      select id from app_user where lower(email) = lower(${correo}) and status = 'ACTIVE' and role is not null`
    if (usuario === undefined) throw new Error('--usuario no es un integrante activo del equipo.')
    await tx`select set_config('authz.usuario_id', ${usuario.id}, true)`
    const polizas = await findWronglyExpired(tx, todayInMendoza())
    for (const p of polizas) console.log(`${p.policyNumber}  ${p.insurer}  vigente hasta ${p.termEndDate}  /poliza/${p.policyId}`)
    console.log(`${String(polizas.length)} pólizas vencidas por error.`)
    if (!values.aplicar) return
    if (String(polizas.length) !== values.cantidad)
      throw new Error(`La lista aprobada tenía ${String(values.cantidad)}: no se cambió nada. Revisala de nuevo.`)
    await reactivateWronglyExpired(tx, polizas)
  })
  console.log(values.aplicar ? 'Listo: pasaron a Vigente.' : 'No se cambió nada. Para corregirlas, agregá --aplicar --cantidad <n>.')
} catch (error) {
  morir(error instanceof Error ? error.message : String(error))
} finally {
  await sql.end()
}
