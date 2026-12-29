// Gestión comercial (0073_gestion_comercial.sql). Contra Postgres real, con datos sintéticos y
// cada caso en una transacción revertida.

import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import {
  COMMERCIAL_REQUIREMENTS as R,
  answerProposal,
  commercialStage,
  createOpportunity,
  getCommercialReview,
  getOpportunity,
  listOpportunities,
  loseOpportunity,
  pauseOpportunity,
  recordCommercialContact,
  recordCommercialMessage,
  reopenOpportunity,
  saveCommercialReview,
  setCommercialRequirement,
} from './commercial.ts'
import type { OpportunityDetail } from './commercial.ts'
import { getWorkload, listServiceCases } from './service-case.ts'

const databaseUrl = process.env.DATABASE_URL
if (databaseUrl === undefined || databaseUrl === '') {
  throw new Error('DATABASE_URL no está configurada: la gestión comercial requiere PostgreSQL real.')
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

const HOY = '2026-12-28'

/** Una bodega inventada, dos integrantes y una oportunidad de comercio abierta por la primera. */
const sembrar = async (tx: postgres.TransactionSql, coverage = 'Integral de comercio') => {
  const cliente = id(await tx<{ id: string }[]>`insert into party (kind) values ('ORGANIZATION') returning id`)
  await tx`insert into organization_profile (party_id, legal_name) values (${cliente}, 'Bodega Sintética')`
  const usuario = async (email: string): Promise<string> =>
    id(await tx<{ id: string }[]>`insert into app_user (email, status, auth_provider, role) values (${email}, 'ACTIVE', 'google', 'OPERADOR') returning id`)
  const pilar = await usuario('pilar@sintetico.test')
  const otro = await usuario('otro@sintetico.test')
  await como(tx, pilar)
  const oportunidad = await createOpportunity(tx, { partyId: cliente, coverage, origin: 'REFERIDO', nextContactOn: HOY })
  return { cliente, pilar, otro, oportunidad }
}

const leer = async (tx: postgres.TransactionSql, oportunidad: string): Promise<OpportunityDetail> => {
  const o = await getOpportunity(tx, oportunidad)
  assert.ok(o)
  return o
}

/** Cumple los requisitos en orden hasta el que se nombra, sin incluirlo. */
const cumplirHasta = async (tx: postgres.TransactionSql, oportunidad: string, hasta: string | null): Promise<void> => {
  for (const r of (await leer(tx, oportunidad)).requirements) {
    if (r.name === hasta) return
    if (r.name === R.primerContacto) await recordCommercialContact(tx, oportunidad, contacto)
    else if (r.name === R.respuesta) await answerProposal(tx, oportunidad, 'ACEPTO', HOY)
    else await setCommercialRequirement(tx, oportunidad, r.id, { kind: 'CUMPLIDO', answer: 'Dato inventado' }, HOY)
  }
}

const contacto = { channel: 'LLAMADA', answered: true, what: 'Le interesa', goal: 'Una visita', nextStep: 'Coordinar', nextContactOn: '2027-01-04' } as const

describe('gestión comercial', () => {
  it('se crea a nombre de quien la abre, con los requisitos de su cobertura, y no aparece en Gestiones', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx, 'ART')
      const o = await leer(tx, m.oportunidad)
      assert.equal(o.partyName, 'Bodega Sintética')
      assert.equal(o.assignedUserId, m.pilar)
      assert.equal(commercialStage(o), 'CONTACTO')
      assert.deepEqual(o.requirements.filter((r) => r.stage === 'DATOS').map((r) => r.name), ['Formulario F.931 actualizado', 'Siniestros de los últimos años'])
      assert.ok(!(await listServiceCases(tx, { excludeCommercial: true })).some((c) => c.id === m.oportunidad))
      assert.ok((await listServiceCases(tx, { partyId: m.cliente })).some((c) => c.id === m.oportunidad), 'sigue en la ficha del cliente')
      assert.ok(!(await getWorkload(tx)).some((w) => w.userId === m.pilar))
    })
  })

  it('un contacto cumple el primero y fija el próximo; sin respuesta fuera de Propuesta no suma intentos', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await recordCommercialContact(tx, m.oportunidad, contacto)
      await recordCommercialContact(tx, m.oportunidad, { ...contacto, answered: false, what: '', goal: '', nextStep: 'Volver a llamar' })
      const o = await leer(tx, m.oportunidad)
      assert.equal(o.requirements.find((r) => r.name === R.primerContacto)?.done, true)
      assert.deepEqual([o.nextContactOn, o.nextStep, o.goal, o.unanswered], ['2027-01-04', 'Volver a llamar', 'Una visita', 0])
      assert.equal(o.events.filter((e) => e.kind === 'CONTACTO').length, 2)
    })
  })

  it('pide el dato en los requisitos que lo llevan y lo borra al volver a pendiente', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const r = (await leer(tx, m.oportunidad)).requirements.find((x) => x.name === R.actual)
      assert.ok(r)
      await assert.rejects(setCommercialRequirement(tx, m.oportunidad, r.id, { kind: 'CUMPLIDO' }, HOY), /falta el dato/)
      await setCommercialRequirement(tx, m.oportunidad, r.id, { kind: 'CUMPLIDO', answer: ' Compañía Ejemplo ', currentPolicyEndsOn: '2027-06-30' }, HOY)
      const con = await leer(tx, m.oportunidad)
      assert.equal(con.requirements.find((x) => x.id === r.id)?.answer, 'Compañía Ejemplo')
      assert.equal(con.currentPolicyEndsOn, '2027-06-30')
      await setCommercialRequirement(tx, m.oportunidad, r.id, { kind: 'PENDIENTE' }, HOY)
      const sin = await leer(tx, m.oportunidad)
      assert.equal(sin.requirements.find((x) => x.id === r.id)?.answer, null)
      assert.equal(sin.currentPolicyEndsOn, null)
    })
  })

  it('al avanzar de etapa olvida lo acordado antes', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await cumplirHasta(tx, m.oportunidad, R.visita)
      const o = await leer(tx, m.oportunidad)
      assert.equal(commercialStage(o), 'DATOS')
      assert.equal(o.nextStep, null)
      assert.notEqual(o.stageAdvancedAt, null)
      assert.ok(o.events.some((e) => e.kind === 'ETAPA' && e.body === 'Contacto → Datos'))
    })
  })

  it('la propuesta guarda su vigencia, cuenta los intentos y un ajuste vuelve a Cotización', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await cumplirHasta(tx, m.oportunidad, R.presentada)
      const presentada = (await leer(tx, m.oportunidad)).requirements.find((r) => r.name === R.presentada)
      const mensaje = { channel: 'MAIL', body: 'Envió «Propuesta»', nextContactOn: '2026-12-31', today: HOY } as const
      await recordCommercialMessage(tx, m.oportunidad, { ...mensaje, about: 'PROPUESTA', proposalValidUntil: '2027-01-15', requirement: presentada?.id ?? null })
      await recordCommercialMessage(tx, m.oportunidad, { ...mensaje, about: 'SEGUIMIENTO' })
      const enviada = await leer(tx, m.oportunidad)
      assert.equal(commercialStage(enviada), 'PROPUESTA')
      assert.deepEqual([enviada.proposalSentOn, enviada.proposalValidUntil, enviada.unanswered], [HOY, '2027-01-15', 1])

      await answerProposal(tx, m.oportunidad, 'AJUSTE', HOY)
      const ajuste = await leer(tx, m.oportunidad)
      assert.equal(commercialStage(ajuste), 'COTIZACION')
      assert.equal(ajuste.requirements.find((r) => r.name === R.pedida)?.done, true)
      assert.deepEqual([ajuste.proposalSentOn, ajuste.proposalValidUntil, ajuste.unanswered, ajuste.nextContactOn], [null, null, 0, HOY])
    })
  })

  it('con todo cumplido queda ganada, y se puede reabrir', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await cumplirHasta(tx, m.oportunidad, null)
      const ganada = await leer(tx, m.oportunidad)
      assert.equal(ganada.result, 'GANADA')
      assert.notEqual(ganada.closedOn, null)
      await assert.rejects(pauseOpportunity(tx, m.oportunidad, 'Temporada', '2027-02-01'), /está cerrada/)
      await reopenOpportunity(tx, m.oportunidad, HOY)
      const abierta = await leer(tx, m.oportunidad)
      assert.deepEqual([abierta.result, abierta.closedOn, commercialStage(abierta)], [null, null, 'CIERRE'])
    })
  })

  it('perdida con fecha para volver deja otra en pausa, del mismo responsable', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await loseOpportunity(tx, m.oportunidad, 'Precio', '2027-05-01')
      const todas = (await listOpportunities(tx)).filter((o) => o.partyId === m.cliente)
      assert.equal(todas.length, 2)
      assert.deepEqual(todas.map((o) => [o.result, o.outcome, o.pauseReason, o.assignedUserId]), [
        [null, null, 'Volver a ofrecerle', m.pilar],
        ['PERDIDA', 'Precio', null, m.pilar],
      ])
      assert.equal(todas[0]?.nextContactOn, '2027-05-01')
    })
  })

  it('la revisión de la semana guarda por separado lo elegido y la mejora, para todo el equipo', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await saveCommercialReview(tx, HOY, { improvement: ' Retomar antes ' })
      assert.deepEqual(await getCommercialReview(tx, HOY), { ids: null, improvement: 'Retomar antes' })
      await como(tx, m.otro)
      await saveCommercialReview(tx, HOY, { ids: [m.oportunidad] })
      assert.deepEqual(await getCommercialReview(tx, HOY), { ids: [m.oportunidad], improvement: 'Retomar antes' })
    })
  })
})
