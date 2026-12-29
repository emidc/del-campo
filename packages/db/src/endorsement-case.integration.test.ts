// Gestión de endoso en tres pasos (0080). Contra Postgres real, con datos sintéticos y cada
// caso en una transacción revertida.

import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import { getRequestNumber, saveRequestNumber, sendEndorsementBack, setEndorsementRequirement } from './endorsement-case.ts'
import type { ServiceCaseKind } from './service-case.ts'
import { createServiceCase, getServiceCase } from './service-case.ts'

const databaseUrl = process.env.DATABASE_URL
if (databaseUrl === undefined || databaseUrl === '') {
  throw new Error('DATABASE_URL no está configurada: la gestión de endoso requiere PostgreSQL real.')
}

const sql = postgres(databaseUrl, { max: 1, prepare: false, onnotice: () => undefined })

after(async () => {
  await sql.end()
})

class Rollback extends Error {}

const descartable = async (accion: (tx: postgres.TransactionSql) => Promise<void>): Promise<void> => {
  try {
    await sql.begin(async (tx) => {
      await accion(tx)
      throw new Rollback('descartar')
    })
  } catch (error) {
    if (!(error instanceof Rollback)) throw error
  }
}

const id = (filas: readonly { id: string }[]): string => {
  const [fila] = filas
  if (fila === undefined) throw new Error('sin fila')
  return fila.id
}

const sembrar = async (tx: postgres.TransactionSql, kind: ServiceCaseKind = 'ENDOSO') => {
  const cliente = id(await tx<{ id: string }[]>`insert into party (kind) values ('PERSON') returning id`)
  const victoria = id(await tx<{ id: string }[]>`
    insert into app_user (email, status, auth_provider, role) values ('endoso@sintetico.test', 'ACTIVE', 'google', 'OPERADOR') returning id`)
  await tx`select set_config('authz.usuario_id', ${victoria}, true)`
  await tx`set local role broker_app`
  const caso = await createServiceCase(tx, { kind, title: 'Uso del tráiler', partyId: cliente, policyId: null, dueDate: null, note: null })
  const leer = async () => {
    const g = await getServiceCase(tx, caso)
    assert.ok(g)
    return g
  }
  const marcar = async (etapa: string, to: 'CUMPLIDO' | 'PENDIENTE' = 'CUMPLIDO') => {
    const r = (await leer()).requirements.find((q) => q.stage === etapa)
    assert.ok(r, etapa)
    await setEndorsementRequirement(tx, caso, r.id, to)
  }
  return { caso, leer, marcar }
}

describe('Gestión de endoso', () => {
  it('nace con un requisito por paso, avanza sola y espera a la compañía sólo en Emisión', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const estado = async () => (await m.leer()).status
      assert.deepEqual((await m.leer()).requirements.map((r) => r.stage), ['PEDIDO', 'EMISION', 'ENTREGA'])
      await m.marcar('PEDIDO')
      assert.equal(await estado(), 'ESPERANDO_COMPANIA')
      await m.marcar('EMISION')
      assert.equal(await estado(), 'EN_CURSO')
      // Una corrección lo devuelve a Emisión.
      await sendEndorsementBack(tx, m.caso)
      assert.equal(await estado(), 'ESPERANDO_COMPANIA')
      assert.equal((await m.leer()).events.some((e) => e.kind === 'ETAPA' && e.body === 'Control y entrega → Emisión'), true)
      await m.marcar('EMISION')
      await m.marcar('ENTREGA')
      assert.equal((await m.leer()).requirements.every((r) => r.doneAt !== null), true)
      // Marcado por error, vuelve al paso anterior.
      await m.marcar('ENTREGA', 'PENDIENTE')
      assert.equal((await m.leer()).requirements.at(-1)?.doneAt, null)
    })
  })

  it('guarda el número de solicitud; vacío lo quita, y sólo lo tiene un endoso', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await saveRequestNumber(tx, m.caso, ' 554120 ')
      assert.equal(await getRequestNumber(tx, m.caso), '554120')
      await saveRequestNumber(tx, m.caso, '')
      assert.equal(await getRequestNumber(tx, m.caso), null)
    })
    await descartable(async (tx) => {
      const m = await sembrar(tx, 'OTRO')
      assert.deepEqual((await m.leer()).requirements, [])
      await assert.rejects(saveRequestNumber(tx, m.caso, '1'), /inexistente/)
    })
  })
})
