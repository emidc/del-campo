// Productores, riesgos y compañías unificados (0039). La parte contra Postgres corre la
// migración otra vez sobre datos sintéticos, en una transacción revertida.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import { companiaCanonica, productorCanonico, riesgoCanonico } from './valores-canonicos.ts'

const MIGRACION = readFileSync(
  join(import.meta.dirname, '..', 'migrations', '0039_unificar_productores_riesgos_companias.sql'),
  'utf8',
)

describe('valores canónicos del importador', () => {
  it('unifica los productores sin importar mayúsculas ni espacios', () => {
    assert.equal(productorCanonico('Jimena'), 'Jimena Gonzalez')
    assert.equal(productorCanonico('Jimena Gonzalez'), 'Jimena Gonzalez')
    assert.equal(productorCanonico('Jose'), 'Josefina del Campo')
    assert.equal(productorCanonico('Josefina'), 'Josefina del Campo')
    assert.equal(productorCanonico('Josefina Del Campo'), 'Josefina del Campo')
    assert.equal(productorCanonico('Manu'), 'Manuel del Campo')
    assert.equal(productorCanonico('Manuel'), 'Manuel del Campo')
    assert.equal(productorCanonico(' Manuel  Del Campo '), 'Manuel del Campo')
    assert.equal(productorCanonico('Victoria'), 'Victoria Gonzalez')
    assert.equal(productorCanonico('Cristina'), 'Cristina Dilello')
    assert.equal(productorCanonico('Cristina DiLello'), 'Cristina Dilello')
    assert.equal(productorCanonico('NORDEN BROKERS S.A.'), 'Norden Brokers')
  })

  it('unifica riesgos y compañías y deja igual lo que no está en la lista', () => {
    assert.equal(riesgoCanonico('TRAILER'), 'Trailer')
    assert.equal(riesgoCanonico('RESP. CIVIL PATRONAL'), 'Responsabilidad civil patronal')
    assert.equal(riesgoCanonico('Automotor'), 'Automotor')
    assert.equal(companiaCanonica('GALICIA'), 'Galicia')
    assert.equal(companiaCanonica('La Segunda'), 'La Segunda')
    assert.equal(companiaCanonica('LA MERCANTIL'), 'La Mercantil Andina')
    assert.equal(productorCanonico('Otra Persona'), 'Otra Persona')
    assert.equal(productorCanonico(null), null)
  })

  it('la migración usa la misma lista que el importador', () => {
    const filas = [...MIGRACION.matchAll(/\('(producer|riesgo|compania)', '([^']+)', '([^']+)'\)/g)]
    assert.ok(filas.length > 0)
    const funcion = { producer: productorCanonico, riesgo: riesgoCanonico, compania: companiaCanonica }
    for (const [, campo, variante, valor] of filas) {
      assert.equal(funcion[campo as keyof typeof funcion](variante ?? ''), valor, `${campo ?? ''}: ${variante ?? ''}`)
    }
  })
})

const databaseUrl = process.env.DATABASE_URL
if (databaseUrl === undefined || databaseUrl === '') {
  throw new Error('DATABASE_URL no está configurada: la migración 0039 requiere PostgreSQL real.')
}

const sql = postgres(databaseUrl, { max: 1, prepare: false, onnotice: () => undefined })

after(async () => {
  await sql.end()
})

class Rollback extends Error {}

const uno = <T>(filas: readonly T[]): T => {
  const [fila] = filas
  if (fila === undefined) throw new Error('sin fila')
  return fila
}

describe('migración 0039', () => {
  it('unifica versiones abiertas y la compañía, y deja intactas las cerradas', async () => {
    try {
      await sql.begin(async (tx) => {
        const cliente = uno(await tx<{ id: string }[]>`insert into party (kind) values ('PERSON') returning id`).id
        const org = uno(await tx<{ id: string }[]>`insert into party (kind, display_name_cache) values ('ORGANIZATION', 'GALICIA') returning id`).id
        const insurer = uno(
          await tx<{ id: string }[]>`insert into insurer (organization_party_id, canonical_name) values (${org}, 'GALICIA') returning id`,
        ).id
        const version = async (numero: string, producer: string, riesgo: string, cerrada: boolean): Promise<void> => {
          const poliza = uno(await tx<{ id: string }[]>`insert into policy (insurer_id, policy_number) values (${insurer}, ${numero}) returning id`).id
          await tx`
            insert into policy_version (
              policy_id, version_number, effective_from, effective_to, holder_party_id, term_start_date, term_end_date,
              renewal_mode, source_event_type, producer, product_reference
            )
            values (${poliza}, 1, '2026-01-01', ${cerrada ? '2026-02-01' : null}, ${cliente}, '2026-01-01', '2027-01-01',
              'MANUAL', 'ISSUANCE', ${producer}, ${riesgo})`
        }
        await version('SINT-U1', 'Jimena', 'TRAILER', false)
        await version('SINT-U2', 'Manuel Del Campo', 'RESP. CIVIL PATRONAL', false)
        await version('SINT-U3', 'NORDEN BROKERS S.A.', 'Automotor', false)
        await version('SINT-U4', 'Jose', 'TRAILER', true)

        await tx.unsafe(MIGRACION)

        const filas = await tx<{ policy_number: string; producer: string; product_reference: string }[]>`
          select p.policy_number, pv.producer, pv.product_reference
          from policy p join policy_version pv on pv.policy_id = p.id
          where p.insurer_id = ${insurer} order by p.policy_number`
        assert.deepEqual(
          filas.map((f) => [f.policy_number, f.producer, f.product_reference]),
          [
            ['SINT-U1', 'Jimena Gonzalez', 'Trailer'],
            ['SINT-U2', 'Manuel del Campo', 'Responsabilidad civil patronal'],
            ['SINT-U3', 'Norden Brokers', 'Automotor'],
            ['SINT-U4', 'Jose', 'TRAILER'],
          ],
        )
        const compania = uno(
          await tx<{ canonical_name: string; display_name_cache: string }[]>`
            select i.canonical_name, pa.display_name_cache from insurer i join party pa on pa.id = i.organization_party_id
            where i.id = ${insurer}`,
        )
        assert.deepEqual([compania.canonical_name, compania.display_name_cache], ['Galicia', 'Galicia'])
        throw new Rollback()
      })
    } catch (error) {
      if (!(error instanceof Rollback)) throw error
    }
  })
})
