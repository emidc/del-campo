// Gestión de caución (0075 y 0076). Contra Postgres real, con datos sintéticos y
// cada caso en una transacción revertida.

import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import { getCaseFolder, saveCaseFolder } from './case-folder.ts'
import { createServiceCase, getServiceCase, getWorkload, listServiceCases, requestQuoteOption } from './service-case.ts'
import { SURETY_REQUIREMENTS as R, getSuretyRequest, saveSuretyRequest, sendSuretyPolicyBack, setSuretyRequirement, skipToSuretyRelease } from './surety-case.ts'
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
  it('nace con los requisitos de las cinco etapas, en orden, y admite propuestas de compañías', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const g = await m.leer()
      assert.deepEqual(g.requirements.map((r) => r.name), Object.values(R))
      assert.deepEqual([...new Set(g.requirements.map((r) => r.stage))], ['PEDIDO', 'COTIZACION', 'EMISION', 'ENTREGA', 'BAJA'])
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
      assert.equal((await m.leer()).events.some((e) => e.kind === 'ETAPA' && e.body === 'Entrega → Emisión'), true)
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

  it('entregada queda vigente, fuera de lo que hay que mover, hasta 30 días antes del fin', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const enDias = async (n: number) => {
        const [r] = await tx<{ dia: string }[]>`select to_char(current_date + ${n}::int, 'YYYY-MM-DD') as dia`
        assert.ok(r)
        return r.dia
      }
      const aMover = async () => (await listServiceCases(tx, { excludeInForce: true })).some((g) => g.id === m.caso)
      const fin = await enDias(31)
      for (const nombre of Object.values(R).slice(0, 10)) await m.marcar(nombre)
      assert.equal((await m.leer()).inForce, false)
      await saveSuretyRequest(tx, m.caso, { ...DATOS, policyNumber: 'C-123', obligationEndsOn: fin })
      const g = await m.leer()
      assert.deepEqual([g.inForce, g.dueDate, g.status], [true, fin, 'EN_CURSO'])
      assert.equal(await aMover(), false)
      assert.equal((await getWorkload(tx)).reduce((n, c) => n + c.open, 0), 0)
      // Cerca del fin vuelve sola; si se prorroga, sale de nuevo.
      await saveSuretyRequest(tx, m.caso, { ...DATOS, obligationEndsOn: await enDias(30) })
      assert.equal(await aMover(), true)
      await saveSuretyRequest(tx, m.caso, { ...DATOS, obligationEndsOn: await enDias(300) })
      assert.equal(await aMover(), false)
      // La obra terminó antes: con la nota, hay que pedir la baja.
      await m.marcar(R.nota)
      assert.equal(await aMover(), true)
      await m.marcar(R.baja)
      assert.equal((await m.leer()).status, 'ESPERANDO_COMPANIA')
    })
  })

  it('una póliza ya emitida va directo a la baja', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await skipToSuretyRelease(tx, m.caso)
      assert.deepEqual(await m.pendientes(), [R.nota, R.baja, R.endoso, R.cierre])
      const g = await m.leer()
      assert.deepEqual([g.inForce, g.dueDate, g.status], [false, null, 'EN_CURSO'])
    })
  })

  it('cada gestión guarda el enlace a su carpeta de Drive; las cauciones de un cliente lo comparten', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const carpeta = 'https://drive.google.com/drive/folders/carpetaSintetica'
      assert.equal(await saveCaseFolder(tx, m.caso, 'https://drive.google.com/file/d/archivo/view'), false)
      assert.equal(await getCaseFolder(tx, m.caso), null)
      assert.equal(await saveCaseFolder(tx, m.caso, carpeta), true)
      const { partyId } = await m.leer()
      const nueva = (kind: 'CAUCION' | 'COTIZACION') => createServiceCase(tx, { kind, title: 'Otra', partyId, policyId: null, dueDate: null, note: null })
      assert.equal(await getCaseFolder(tx, await nueva('CAUCION')), carpeta)
      const cotizacion = await nueva('COTIZACION')
      assert.equal(await getCaseFolder(tx, cotizacion), null)
      assert.equal(await saveCaseFolder(tx, cotizacion, carpeta), true)
      assert.equal(await getCaseFolder(tx, cotizacion), carpeta)
      assert.equal(await saveCaseFolder(tx, cotizacion, ''), true)
      assert.equal(await getCaseFolder(tx, cotizacion), null)
    })
  })
})
