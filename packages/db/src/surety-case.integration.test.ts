// Gestión de caución y su baja (0075 y 0076). Contra Postgres real, con datos sintéticos y
// cada caso en una transacción revertida.

import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import { createServiceCase, getServiceCase, requestQuoteOption } from './service-case.ts'
import {
  SURETY_RELEASE_REQUIREMENTS as B,
  SURETY_REQUIREMENTS as R,
  getSuretyRequest,
  listEndingSureties,
  postponeSuretyEnd,
  saveSuretyRequest,
  sendSuretyPolicyBack,
  setSuretyRequirement,
  startSuretyRelease,
  suretyReleaseOf,
} from './surety-case.ts'
import type { SuretyRequest } from './surety-case.ts'

const databaseUrl = process.env.DATABASE_URL
if (databaseUrl === undefined || databaseUrl === '') {
  throw new Error('DATABASE_URL no está configurada: la gestión de caución requiere PostgreSQL real.')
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

const como = async (tx: postgres.TransactionSql, usuario: string): Promise<void> => {
  await tx`reset role`
  await tx`select set_config('authz.usuario_id', ${usuario}, true)`
  await tx`set local role broker_app`
}

const DATOS: SuretyRequest = {
  guaranteeType: 'Cumplimiento de contrato',
  amount: '$ 12.500.000',
  beneficiary: 'Ministerio Sintético',
  beneficiaryTaxId: '30-00000000-0',
  beneficiaryAddress: 'Calle Falsa 123',
  subject: 'Licitación 1/2026',
  term: '12 meses',
  policyNumber: null,
  obligationEndsOn: null,
}

const sembrar = async (tx: postgres.TransactionSql, kind: 'CAUCION' | 'ENDOSO' = 'CAUCION') => {
  const cliente = id(await tx<{ id: string }[]>`insert into party (kind) values ('ORGANIZATION') returning id`)
  await tx`insert into organization_profile (party_id, legal_name) values (${cliente}, 'Constructora Sintética')`
  const aseguradora = id(await tx<{ id: string }[]>`insert into party (kind) values ('ORGANIZATION') returning id`)
  const insurer = id(await tx<{ id: string }[]>`
    insert into insurer (organization_party_id, canonical_name) values (${aseguradora}, 'Cauciones Sintéticas') returning id`)
  const lucia = id(await tx<{ id: string }[]>`
    insert into app_user (email, status, auth_provider, role) values ('caucion@sintetico.test', 'ACTIVE', 'google', 'OPERADOR') returning id`)
  await como(tx, lucia)
  const caso = await createServiceCase(tx, { kind, title: 'Garantía de obra', partyId: cliente, policyId: null, dueDate: '2027-01-10', note: null })
  const leer = async () => {
    const g = await getServiceCase(tx, caso)
    assert.ok(g)
    return g
  }
  const marcar = async (nombre: string, to: 'CUMPLIDO' | 'PENDIENTE' = 'CUMPLIDO') => {
    const r = (await leer()).requirements.find((q) => q.name === nombre)
    assert.ok(r, nombre)
    await setSuretyRequirement(tx, caso, r.id, to)
  }
  const pendientes = async () => (await leer()).requirements.filter((r) => r.doneAt === null).map((r) => r.name)
  return { caso, insurer, leer, marcar, pendientes }
}

describe('Gestión de caución', () => {
  it('nace con los requisitos de las cuatro etapas, en orden, y admite propuestas de compañías', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const g = await m.leer()
      assert.deepEqual(g.requirements.map((r) => r.name), Object.values(R))
      assert.deepEqual([...new Set(g.requirements.map((r) => r.stage))], ['PEDIDO', 'COTIZACION', 'EMISION', 'ENTREGA'])
      await requestQuoteOption(tx, m.caso, m.insurer)
      assert.equal((await m.leer()).quote?.requested, 1)
    })
  })

  it('con los datos completos cumple su requisito; incompletos, los guarda sin cumplirlo', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await saveSuretyRequest(tx, m.caso, { ...DATOS, term: null })
      assert.equal((await m.pendientes())[0], R.datos)
      await saveSuretyRequest(tx, m.caso, DATOS)
      assert.equal((await m.pendientes())[0], R.pliego)
      assert.deepEqual(await getSuretyRequest(tx, m.caso), DATOS)
      // Guardar lo mismo no suma nada a la historia.
      const antes = (await m.leer()).events.length
      await saveSuretyRequest(tx, m.caso, DATOS)
      assert.equal((await m.leer()).events.length, antes)
      await saveSuretyRequest(tx, m.caso, { ...DATOS, obligationEndsOn: '2028-01-10' })
      assert.equal((await m.pendientes()).includes(R.fin), false)
    })
  })

  it('pasa a esperar a quien le toca, y una corrección la devuelve a Emisión', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const estado = async () => (await m.leer()).status
      await saveSuretyRequest(tx, m.caso, DATOS)
      await m.marcar(R.pliego)
      assert.equal(await estado(), 'EN_CURSO')
      await m.marcar(R.pedido)
      assert.equal(await estado(), 'ESPERANDO_COMPANIA')
      await m.marcar(R.respuestas)
      assert.equal(await estado(), 'EN_CURSO')
      await m.marcar(R.costo)
      assert.equal(await estado(), 'ESPERANDO_CLIENTE')
      await m.marcar(R.aceptacion)
      await m.marcar(R.orden)
      assert.equal(await estado(), 'ESPERANDO_COMPANIA')
      await m.marcar(R.recibida)
      assert.equal(await estado(), 'EN_CURSO')
      await sendSuretyPolicyBack(tx, m.caso)
      assert.equal(await estado(), 'ESPERANDO_COMPANIA')
      assert.equal((await m.pendientes())[0], R.recibida)
      assert.equal((await m.leer()).events.some((e) => e.kind === 'ETAPA' && e.body === 'Control y entrega → Emisión'), true)
    })
  })

  it('sólo una caución abierta tiene datos de garantía', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx, 'ENDOSO')
      await assert.rejects(saveSuretyRequest(tx, m.caso, DATOS), /inexistente/)
      await assert.rejects(tx.savepoint((s) => s`insert into surety_request (service_case_id) values (${m.caso})`), /row-level security/)
      assert.deepEqual((await m.leer()).requirements, [])
    })
  })

  it('entregada y por terminar, se avisa hasta que se inicia la baja o se prorroga, aunque esté cerrada', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const avisadas = async () => (await listEndingSureties(tx, '2028-01-31')).filter((c) => c.id === m.caso).length
      await saveSuretyRequest(tx, m.caso, { ...DATOS, policyNumber: 'C-123', obligationEndsOn: '2028-01-10' })
      assert.equal(await avisadas(), 0)
      await assert.rejects(startSuretyRelease(tx, m.caso), /todavía no se entregó/)
      await m.marcar(R.entrega)
      await tx`update service_case set status = 'CERRADA', closed_at = now() where id = ${m.caso}`
      assert.equal(await avisadas(), 1)
      await postponeSuretyEnd(tx, m.caso, '2028-06-30')
      assert.equal(await avisadas(), 0)
      await postponeSuretyEnd(tx, m.caso, '2028-01-20')
      const baja = await startSuretyRelease(tx, m.caso)
      assert.equal(await avisadas(), 0)
      assert.equal(await startSuretyRelease(tx, m.caso), baja)
      assert.deepEqual(await suretyReleaseOf(tx, m.caso), { releaseId: baja, originId: null })
      assert.deepEqual(await suretyReleaseOf(tx, baja), { releaseId: null, originId: m.caso })
      assert.deepEqual(await getSuretyRequest(tx, baja), { ...DATOS, policyNumber: 'C-123', obligationEndsOn: '2028-01-20' })
    })
  })

  it('la baja recorre sus cuatro etapas y espera a quien le toca', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await m.marcar(R.entrega)
      const baja = await startSuretyRelease(tx, m.caso)
      const leer = async () => {
        const g = await getServiceCase(tx, baja)
        assert.ok(g)
        return g
      }
      const g = await leer()
      assert.deepEqual(g.requirements.map((r) => r.name), Object.values(B))
      const estados: string[] = []
      for (const r of g.requirements.slice(0, 5)) {
        await setSuretyRequirement(tx, baja, r.id, 'CUMPLIDO')
        estados.push((await leer()).status)
      }
      assert.deepEqual(estados, ['ESPERANDO_CLIENTE', 'EN_CURSO', 'EN_CURSO', 'ESPERANDO_COMPANIA', 'EN_CURSO'])
      assert.equal((await leer()).events.some((e) => e.kind === 'ETAPA' && e.body === 'Trámite → Cierre'), true)
    })
  })
})
