// Refacturaciones de Zoho → versiones de la póliza: la última fija el fin de vigencia y el
// estado, las anteriores a una refacturación de Broker OS no se aplican y una segunda
// corrida no cambia nada. Datos sintéticos, en una transacción revertida.

import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import { aplicarRefacturaciones } from './refacturaciones-zoho.ts'

const databaseUrl = process.env.DATABASE_URL
if (databaseUrl === undefined || databaseUrl === '') throw new Error('DATABASE_URL no está configurada.')
const sql = postgres(databaseUrl, { max: 1, prepare: false, onnotice: () => undefined })
after(async () => {
  await sql.end()
})

class Rollback extends Error {}
const descartable = async (accion: (tx: postgres.TransactionSql) => Promise<void>): Promise<void> => {
  try {
    await sql.begin(async (tx) => {
      await accion(tx)
      throw new Rollback()
    })
  } catch (error) {
    if (!(error instanceof Rollback)) throw error
  }
}

describe('refacturaciones de Zoho', () => {
  it('cada refacturación abre una versión con el fin de vigencia del endoso', async () => {
    await descartable(async (tx) => {
      const [{ id: tomador } = { id: '' }] = await tx<{ id: string }[]>`insert into party (kind) values ('ORGANIZATION') returning id`
      const [{ id: org } = { id: '' }] = await tx<{ id: string }[]>`insert into party (kind) values ('ORGANIZATION') returning id`
      const [{ id: aseg } = { id: '' }] = await tx<{ id: string }[]>`insert into insurer (organization_party_id, canonical_name) values (${org}, 'Sintética') returning id`
      const [{ id: pol } = { id: '' }] = await tx<{ id: string }[]>`insert into policy (insurer_id, policy_number) values (${aseg}, 'R-1') returning id`
      await tx`
        insert into policy_version (policy_id, version_number, effective_from, holder_party_id, term_start_date, term_end_date, renewal_mode, total_premium, status, source_event_type, source_event_id)
        values (${pol}, 1, '2026-07-01', ${tomador}, '2026-07-01', '2026-10-01', 'MANUAL', 100, 'EXPIRED', 'Polizas', 'z-pol')`
      for (const [ref, desde, hasta] of [['z-e2', '2099-02-01', '2099-03-01'], ['z-e1', '2099-01-01', '2099-02-01'], ['z-viejo', '2026-06-01', '2026-07-01']] as const) {
        await tx`
          insert into endorsement (policy_id, number, kind, effective_from, effective_to, source_reference)
          values (${pol}, ${ref}, 'Refacturacion', ${desde}::date, ${hasta}::date, ${ref})`
      }
      await tx`
        insert into endorsement (policy_id, number, kind, effective_from, effective_to, source_reference)
        values (${pol}, 'x', 'Actualizacion SA', '2099-01-15', '2099-02-01', 'z-otro')`

      const importes = new Map([['z-e2', { prima: '150', premio: '200' }]])
      const r = await aplicarRefacturaciones(tx, importes)
      assert.deepEqual(r, { polizas: 1, versiones: 2, conImportes: 1, pasanAVigente: 1, omitidas: 1 })

      const versiones = await tx<{ version_number: number; term_start_date: string; term_end_date: string; status: string; total_premium: string; abierta: boolean }[]>`
        select version_number, term_start_date::text, term_end_date::text, status, total_premium::text, effective_to is null as abierta
        from policy_version where policy_id = ${pol} order by version_number`
      assert.deepEqual([...versiones], [
        { version_number: 1, term_start_date: '2026-07-01', term_end_date: '2026-10-01', status: 'EXPIRED', total_premium: '100', abierta: false },
        { version_number: 2, term_start_date: '2026-07-01', term_end_date: '2099-02-01', status: 'ACTIVE', total_premium: '100', abierta: false },
        { version_number: 3, term_start_date: '2026-07-01', term_end_date: '2099-03-01', status: 'ACTIVE', total_premium: '200', abierta: true },
      ])

      const otra = await aplicarRefacturaciones(tx, importes)
      assert.equal(otra.versiones, 0)
    })
  })
  it('con soloEndosos aplica sólo esas refacturaciones', async () => {
    await descartable(async (tx) => {
      const [{ id: tomador } = { id: '' }] = await tx<{ id: string }[]>`insert into party (kind) values ('ORGANIZATION') returning id`
      const [{ id: org } = { id: '' }] = await tx<{ id: string }[]>`insert into party (kind) values ('ORGANIZATION') returning id`
      const [{ id: aseg } = { id: '' }] = await tx<{ id: string }[]>`insert into insurer (organization_party_id, canonical_name) values (${org}, 'Sintética') returning id`
      const polizas: string[] = []
      for (const numero of ['S-1', 'S-2']) {
        const [{ id: pol } = { id: '' }] = await tx<{ id: string }[]>`insert into policy (insurer_id, policy_number) values (${aseg}, ${numero}) returning id`
        await tx`
          insert into policy_version (policy_id, version_number, effective_from, holder_party_id, term_start_date, term_end_date, renewal_mode, status, source_event_type, source_event_id)
          values (${pol}, 1, '2026-07-01', ${tomador}, '2026-07-01', '2026-10-01', 'MANUAL', 'EXPIRED', 'Polizas', ${`z-${numero}`})`
        await tx`
          insert into endorsement (policy_id, number, kind, effective_from, effective_to, source_reference)
          values (${pol}, '1', 'Refacturacion', '2099-01-01', '2099-02-01', ${`z-e-${numero}`})`
        polizas.push(pol)
      }

      const r = await aplicarRefacturaciones(tx, new Map(), ['z-e-S-1'])
      assert.equal(r.versiones, 1)
      const abiertas = await tx<{ policy_id: string; term_end_date: string }[]>`
        select policy_id::text, term_end_date::text from policy_version
        where policy_id = any(${polizas}::uuid[]) and effective_to is null order by term_end_date`
      assert.deepEqual(abiertas.map((v) => v.term_end_date), ['2026-10-01', '2099-02-01'])
    })
  })
})
