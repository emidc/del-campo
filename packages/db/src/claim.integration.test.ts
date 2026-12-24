// Siniestros como sección propia (0053_siniestros.sql). Contra Postgres real, con datos
// sintéticos y cada caso en una transacción revertida.

import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import {
  DOCUMENTATION_DELIVERED_REQUIREMENT,
  INSURER_RESPONSE_REQUIREMENT,
  closeClaim,
  createClaim,
  getClaim,
  getClaimRecord,
  listClaims,
  setClaimLitigation,
  setClaimRequirementNotApplicable,
  updateClaim,
} from './claim.ts'
import type { ClaimDetail } from './claim.ts'
import {
  changeServiceCaseStatus,
  createServiceCase,
  getWorkload,
  listServiceCases,
  moveClaimStage,
  setClaimRequirementDone,
} from './service-case.ts'

const RAIZ = resolve(import.meta.dirname, '..', '..', '..')

const leerEnv = (): Record<string, string> => {
  const archivo = join(RAIZ, '.env')
  if (!existsSync(archivo)) return {}
  const pares: Record<string, string> = {}
  for (const linea of readFileSync(archivo, 'utf8').split('\n')) {
    const limpia = linea.trim()
    if (limpia === '' || limpia.startsWith('#')) continue
    const corte = limpia.indexOf('=')
    if (corte === -1) continue
    pares[limpia.slice(0, corte).trim()] = limpia.slice(corte + 1).trim()
  }
  return pares
}

const databaseUrl = process.env.DATABASE_URL ?? leerEnv().DATABASE_URL
if (databaseUrl === undefined || databaseUrl === '') {
  throw new Error('DATABASE_URL no está configurada: los siniestros requieren PostgreSQL real.')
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

interface Id {
  readonly id: string
}

const uno = <T>(filas: readonly T[]): T => {
  const [fila] = filas
  if (fila === undefined) throw new Error('se esperaba una fila')
  return fila
}

interface Mundo {
  readonly cliente: string
  readonly poliza: string
  readonly insurer: string
  readonly otraCompania: string
  readonly op: string
  readonly revisor: string
}

const sembrar = async (tx: postgres.TransactionSql): Promise<Mundo> => {
  const cliente = uno(await tx<Id[]>`insert into party (kind) values ('PERSON') returning id`).id
  await tx`insert into person_profile (party_id, first_name, last_name) values (${cliente}, 'Carla', 'Sintética')`
  const compania = async (nombre: string): Promise<string> => {
    const org = uno(await tx<Id[]>`insert into party (kind) values ('ORGANIZATION') returning id`).id
    return uno(await tx<Id[]>`insert into insurer (organization_party_id, canonical_name) values (${org}, ${nombre}) returning id`).id
  }
  const insurer = await compania('Aseguradora Sintética')
  const otraCompania = await compania('Otra Sintética')
  const poliza = uno(await tx<Id[]>`insert into policy (insurer_id, policy_number) values (${insurer}, 'SIN-77') returning id`).id
  await tx`
    insert into policy_version (
      policy_id, version_number, effective_from, holder_party_id, product_reference,
      term_start_date, term_end_date, renewal_mode, status, source_event_type
    )
    values (${poliza}, 1, current_date - 30, ${cliente}, 'Automotor', current_date - 30, current_date + 335, 'MANUAL', 'ACTIVE', 'ISSUANCE')
  `
  const usuario = async (email: string, role: string): Promise<string> =>
    uno(await tx<Id[]>`insert into app_user (email, status, auth_provider, role) values (${email}, 'ACTIVE', 'google', ${role}) returning id`).id
  const op = await usuario('op@sintetico.test', 'OPERADOR')
  const revisor = await usuario('rev@sintetico.test', 'REVISOR')
  await tx`
    insert into client_assignment (user_id, client_party_id, valid) values
      (${op}, ${cliente}, tstzrange(now() - interval '1 day', null, '[)')),
      (${revisor}, ${cliente}, tstzrange(now() - interval '1 day', null, '[)'))
  `
  return { cliente, poliza, insurer, otraCompania, op, revisor }
}

const como = async (tx: postgres.TransactionSql, usuario: string): Promise<void> => {
  await tx`reset role`
  await tx`select set_config('authz.usuario_id', ${usuario}, true)`
  await tx`set local role broker_app`
}

const leer = async (tx: postgres.TransactionSql, id: string): Promise<ClaimDetail> => {
  const s = await getClaim(tx, id)
  assert.ok(s)
  return s
}

/** Cumple (o marca «No aplica») todo lo de la etapa actual y avanza. */
const completarYAvanzar = async (tx: postgres.TransactionSql, id: string, noAplica = false): Promise<void> => {
  const s = await leer(tx, id)
  for (const r of s.case.requirements.filter((x) => x.stage === s.stage && x.doneAt === null)) {
    await (noAplica ? setClaimRequirementNotApplicable(tx, r.id, true) : setClaimRequirementDone(tx, r.id, true))
  }
  await moveClaimStage(tx, id, 'NEXT')
}

const nuevo = (m: Mundo) => ({
  partyId: m.cliente,
  policyId: m.poliza,
  insurerId: null,
  eventType: 'CHOQUE' as const,
  risk: null,
  occurredOn: '2026-12-03',
  occurredTime: '18:30',
  location: ' Av. San Martín 100 ',
  narrative: 'Lo chocaron de atrás en un semáforo.',
  insuredStatement: 'Estaba frenada en el semáforo y me chocó una camioneta.',
  claimNumber: null,
})

describe('siniestros (0053)', () => {
  it('un siniestro denunciado nace en Denuncia con los requisitos de Zoho y la compañía de la póliza', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await como(tx, m.op)
      const id = await createClaim(tx, nuevo(m))
      const s = await leer(tx, id)
      assert.equal(s.title, 'Choque · 03/12/2026')
      assert.equal(s.stage, 'DENUNCIA')
      assert.equal(s.status, 'ABIERTA')
      assert.equal(s.insurerName, 'Aseguradora Sintética')
      assert.equal(s.policyNumber, 'SIN-77')
      assert.equal(s.partyName, 'Carla Sintética')
      assert.equal(s.occurredTime, '18:30')
      assert.equal(s.location, 'Av. San Martín 100')
      // Sin riesgo elegido queda el de la póliza.
      assert.equal(s.risk, 'Automotor')
      assert.equal(s.insuredStatement, 'Estaba frenada en el semáforo y me chocó una camioneta.')
      assert.equal(s.driveFolderUrl, null)
      assert.equal(s.assignedToMe, true)
      assert.equal(s.imported, false)
      assert.deepEqual([s.stageDone, s.stageTotal, s.firstPending], [0, 3, 'Contacto del asegurado verificado'])
      assert.equal(s.case.requirements.length, 12)

      const { claims, total } = await listClaims(tx)
      assert.equal(total, 1)
      assert.deepEqual(claims.map((c) => c.id), [id])

      // Las gestiones dejan de listar siniestros si se lo piden; la carga del equipo los cuenta aparte.
      assert.equal((await listServiceCases(tx, { excludeClaims: true })).length, 0)
      assert.equal((await listServiceCases(tx)).length, 1)
      assert.deepEqual(await getWorkload(tx), [{ userId: m.op, email: 'op@sintetico.test', open: 0, overdue: 0, claims: 1 }])

      // Quien no es del equipo no lo ve.
      await como(tx, m.revisor)
      assert.equal(await getClaim(tx, id), null)
      assert.equal((await tx`select 1 from claim where service_case_id = ${id}`).length, 0)

      // Un usuario del portal de otra empresa, tampoco.
      await tx`reset role`
      const ajena = uno(await tx<Id[]>`insert into party (kind) values ('ORGANIZATION') returning id`).id
      const portal = uno(await tx<Id[]>`
        insert into app_user (email, status, auth_provider, role) values ('cliente@sintetico.test', 'ACTIVE', 'google', 'CLIENTE') returning id`).id
      await tx`
        insert into client_assignment (user_id, client_party_id, valid)
        values (${portal}, ${ajena}, tstzrange(now() - interval '1 day', null, '[)'))`
      await como(tx, portal)
      assert.equal(await getClaim(tx, id), null)
      assert.equal((await listClaims(tx, { scope: 'TODOS' })).total, 0)
      assert.equal((await tx`select 1 from claim where service_case_id = ${id}`).length, 0)
      assert.equal((await tx`select 1 from service_case_requirement where service_case_id = ${id}`).length, 0)
    })
  })

  it('«No aplica» cuenta como cumplido para avanzar y se puede deshacer', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await como(tx, m.op)
      const id = await createClaim(tx, { ...nuevo(m), eventType: 'CRISTALES' })
      const inicial = await leer(tx, id)
      const [contacto, cobertura, denuncia] = inicial.case.requirements
      assert.ok(contacto && cobertura && denuncia)
      await setClaimRequirementDone(tx, contacto.id, true)
      await setClaimRequirementNotApplicable(tx, cobertura.id, true)
      await tx`savepoint s1`
      await assert.rejects(moveClaimStage(tx, id, 'NEXT'), /falta Denuncia presentada a la compañía/)
      await tx`rollback to savepoint s1`

      const parcial = await leer(tx, id)
      assert.deepEqual([parcial.stageDone, parcial.stageTotal, parcial.firstPending], [2, 3, 'Denuncia presentada a la compañía'])
      assert.equal(parcial.case.requirements.find((r) => r.id === cobertura.id)?.notApplicable, true)

      // Destildar un «No aplica» lo vuelve pendiente, sin la marca.
      await setClaimRequirementDone(tx, cobertura.id, false)
      const destildado = (await leer(tx, id)).case.requirements.find((r) => r.id === cobertura.id)
      assert.deepEqual([destildado?.doneAt, destildado?.notApplicable], [null, false])

      await setClaimRequirementNotApplicable(tx, cobertura.id, true)
      await setClaimRequirementDone(tx, denuncia.id, true)
      await moveClaimStage(tx, id, 'NEXT')
      assert.equal((await leer(tx, id)).stage, 'DOCUMENTACION')
      assert.deepEqual(
        (await leer(tx, id)).case.events.filter((e) => e.kind === 'REQUISITO').map((e) => e.body),
        [
          'Cumplido: Contacto del asegurado verificado',
          'No aplica: Cobertura financiera verificada',
          'Pendiente otra vez: Cobertura financiera verificada',
          'No aplica: Cobertura financiera verificada',
          'Cumplido: Denuncia presentada a la compañía',
        ],
      )

      // La marca sola no se puede guardar sin que el requisito cuente como cumplido.
      await tx`reset role`
      await assert.rejects(
        tx`update service_case_requirement set not_applicable = true, done_at = null, done_by_user_id = null where id = ${contacto.id}`,
        /no_aplica_cumplido/,
      )
    })
  })

  it('los datos del siniestro se corrigen, quedan en la historia y el nombre automático se actualiza', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await como(tx, m.op)
      const id = await createClaim(tx, nuevo(m))
      await updateClaim(tx, id, {
        insurerId: m.otraCompania,
        claimNumber: ' 4567890 ',
        eventType: 'ROBO',
        risk: ' Flota automotor ',
        occurredOn: '2026-12-02',
        occurredTime: null,
        location: 'Av. San Martín 100',
        narrative: 'Le robaron el auto.',
        insuredStatement: null,
        cause: null,
        estimatedAmount: '1500000',
        settledAmount: null,
        currency: 'ARS',
        driveFolderUrl: 'https://drive.google.com/drive/folders/carpeta-sintetica',
      })
      const s = await leer(tx, id)
      assert.equal(s.title, 'Robo · 02/12/2026')
      assert.equal(s.claimNumber, '4567890')
      assert.equal(s.insurerName, 'Otra Sintética')
      assert.equal(s.estimatedAmount, '1500000.00')
      assert.equal(s.occurredTime, null)
      assert.deepEqual([s.risk, s.insuredStatement, s.driveFolderUrl], [
        'Flota automotor',
        null,
        'https://drive.google.com/drive/folders/carpeta-sintetica',
      ])
      const nota = s.case.events.at(-1)
      assert.ok(nota)
      assert.equal(nota.kind, 'NOTA')
      assert.equal(
        nota.body,
        'Cambió datos del siniestro: Compañía: Aseguradora Sintética → Otra Sintética · N.º de siniestro: — → 4567890 · Tipo: Choque → Robo · Riesgo: Automotor → Flota automotor · Fecha del evento: 03/12/2026 → 02/12/2026 · Hora: 18:30 → — · Descripción · Relato del asegurado · Monto estimado: — → 1500000.00 · Carpeta de Drive',
      )

      // Guardar lo mismo no deja otra nota.
      const eventos = s.case.events.length
      const mismo = {
        insurerId: m.otraCompania, claimNumber: '4567890', eventType: 'ROBO' as const, risk: 'Flota automotor', occurredOn: '2026-12-02',
        occurredTime: null, location: 'Av. San Martín 100', narrative: 'Le robaron el auto.', insuredStatement: null, cause: null,
        estimatedAmount: '1500000.00', settledAmount: null, currency: 'ARS' as const,
        driveFolderUrl: 'https://drive.google.com/drive/folders/carpeta-sintetica',
      }
      await updateClaim(tx, id, mismo)
      assert.equal((await leer(tx, id)).case.events.length, eventos)

      // La carpeta tiene que ser una carpeta de Drive.
      await tx`savepoint s1`
      await assert.rejects(updateClaim(tx, id, { ...mismo, driveFolderUrl: 'https://example.com/carpeta' }), /carpeta de Drive/)
      await tx`rollback to savepoint s1`

      // Un nombre puesto a mano no se pisa.
      await tx`update service_case set title = 'Robo del Gol' where id = ${id}`
      await updateClaim(tx, id, {
        ...mismo, occurredOn: '2026-12-01', location: null, narrative: null, estimatedAmount: null, driveFolderUrl: null,
      })
      assert.equal((await leer(tx, id)).title, 'Robo del Gol')
    })
  })

  it('pasa a juicio desde cualquier etapa, frena el plazo de la compañía, y uno cerrado se reabre', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await como(tx, m.op)
      const id = await createClaim(tx, {
        partyId: m.cliente, policyId: m.poliza, insurerId: null, eventType: 'CHOQUE', risk: null, occurredOn: '2026-12-01',
        occurredTime: null, location: null, narrative: null, insuredStatement: null, claimNumber: null,
      })
      for (let i = 0; i < 3; i++) await completarYAvanzar(tx, id)
      const antes = await leer(tx, id)
      assert.equal(antes.stage, 'LIQUIDACION')
      assert.notEqual(antes.documentationCompleteAt, null)
      assert.equal(antes.litigation, null)

      await setClaimLitigation(tx, id, { since: '2026-12-10', lawyer: ' Estudio Sintético ', fileNumber: '', nextDate: '2027-02-10' })
      const enJuicio = await leer(tx, id)
      assert.deepEqual(enJuicio.litigation, { since: '2026-12-10', lawyer: 'Estudio Sintético', fileNumber: null, nextDate: '2027-02-10' })
      assert.equal(enJuicio.stage, 'LIQUIDACION', 'la etapa no cambia')
      assert.equal(enJuicio.documentationCompleteAt, null, 'no corre el plazo de la compañía')
      assert.equal(
        enJuicio.case.events.at(-1)?.body,
        'Pasó a juicio: desde el 10/12/2026 · estudio o abogado: Estudio Sintético · próxima fecha: 10/02/2027',
      )

      const cuantos = enJuicio.case.events.length
      await setClaimLitigation(tx, id, enJuicio.litigation)
      assert.equal((await leer(tx, id)).case.events.length, cuantos, 'sin cambios no deja historia')

      await setClaimLitigation(tx, id, null)
      const fuera = await leer(tx, id)
      assert.equal(fuera.litigation, null)
      assert.equal(fuera.documentationCompleteAt, antes.documentationCompleteAt, 'el plazo vuelve a correr desde la misma fecha')

      await changeServiceCaseStatus(tx, id, 'CERRADA', 'El cliente desistió')
      await setClaimLitigation(tx, id, { since: '2026-12-20', lawyer: null, fileNumber: null, nextDate: null })
      const reabierto = await leer(tx, id)
      assert.equal(reabierto.status, 'EN_CURSO')
      assert.equal(reabierto.litigation?.since, '2026-12-20')
      assert.ok((await listClaims(tx, {})).claims.some((c) => c.id === id && c.litigation !== null))
    })
  })

  it('se cierra desde Pago, con resultado y monto, y pasa al historial', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await como(tx, m.op)
      const id = await createClaim(tx, { ...nuevo(m), claimNumber: 'LS-998877' })
      await tx`savepoint s1`
      await assert.rejects(closeClaim(tx, id, 'Pagado', null), /tiene que estar en Pago/)
      await tx`rollback to savepoint s1`

      await completarYAvanzar(tx, id) // Denuncia → Documentación
      await completarYAvanzar(tx, id) // Documentación → Inspección
      // El plazo de la compañía corre desde que se entregó la documentación completa, en día argentino.
      const enInspeccion = await leer(tx, id)
      const entregada = enInspeccion.case.requirements.find((r) => r.name === DOCUMENTATION_DELIVERED_REQUIREMENT)?.doneAt ?? null
      const [dia] = await tx<{ dia: string }[]>`
        select to_char(${entregada}::timestamptz at time zone 'America/Argentina/Buenos_Aires', 'YYYY-MM-DD') as dia`
      assert.equal(enInspeccion.documentationCompleteAt, dia?.dia)
      await completarYAvanzar(tx, id, true) // Inspección (No aplica) → Liquidación
      // Cuando la compañía liquida o rechaza, el plazo deja de correr.
      assert.equal((await leer(tx, id)).insurerResponded, false)
      const respuesta = (await leer(tx, id)).case.requirements.find((r) => r.name === INSURER_RESPONSE_REQUIREMENT)
      assert.ok(respuesta)
      await setClaimRequirementDone(tx, respuesta.id, true)
      assert.equal((await leer(tx, id)).insurerResponded, true)
      await completarYAvanzar(tx, id) // Liquidación → Pago

      await tx`savepoint s2`
      await assert.rejects(closeClaim(tx, id, 'Pagado', null), /falta Indemnización transferida por la compañía/)
      await tx`rollback to savepoint s2`
      for (const r of (await leer(tx, id)).case.requirements.filter((x) => x.stage === 'PAGO')) {
        await setClaimRequirementDone(tx, r.id, true)
      }
      await closeClaim(tx, id, 'Pagó $ 850.000 por transferencia', '850000')

      const s = await leer(tx, id)
      assert.deepEqual([s.stage, s.status, s.outcome, s.settledAmount], ['CIERRE', 'CERRADA', 'Pagó $ 850.000 por transferencia', '850000.00'])
      assert.ok(s.case.events.some((e) => e.kind === 'NOTA' && e.body === 'Monto liquidado: — → 850000.00'))
      assert.equal((await listClaims(tx)).total, 0)
      const historial = await listClaims(tx, { scope: 'CERRADOS', text: '998877' })
      assert.deepEqual(historial.claims.map((c) => c.id), [id])
      assert.equal((await listClaims(tx, { scope: 'CERRADOS', text: 'carla' })).total, 1)
      assert.equal((await listClaims(tx, { scope: 'CERRADOS', text: 'nadie' })).total, 0)
      assert.equal((await listClaims(tx, { scope: 'CERRADOS', year: 2026 })).total, 1)
      assert.equal((await listClaims(tx, { scope: 'CERRADOS', year: 2025 })).total, 0)
      assert.equal((await listClaims(tx, { scope: 'TODOS', policyId: m.poliza })).total, 1)

      // Reabrir lo devuelve al tablero, en Cierre.
      await changeServiceCaseStatus(tx, id, 'EN_CURSO', 'Reclamo por diferencia')
      assert.deepEqual((await listClaims(tx)).claims.map((c) => [c.id, c.stage]), [[id, 'CIERRE']])
    })
  })

  it('la siniestralidad cuenta por tipo los siniestros recientes del cliente y de la póliza', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await como(tx, m.op)
      await createClaim(tx, nuevo(m))
      await createClaim(tx, { ...nuevo(m), occurredOn: '2026-01-10' })
      await createClaim(tx, { ...nuevo(m), eventType: 'CRISTALES', policyId: null })
      await createClaim(tx, { ...nuevo(m), eventType: 'GRANIZO', occurredOn: '2019-02-01' })
      const cliente = await getClaimRecord(tx, { partyId: m.cliente }, '2023-12-15')
      assert.deepEqual(cliente, {
        total: 4,
        open: 4,
        recent: 3,
        recentByType: [
          { eventType: 'CHOQUE', count: 2 },
          { eventType: 'CRISTALES', count: 1 },
        ],
      })
      assert.equal((await getClaimRecord(tx, { policyId: m.poliza }, '2023-12-15')).total, 3)
    })
  })

  it('sólo un siniestro tiene datos de siniestro, y la app no puede inventar un origen de Zoho ni una nota de Zoho', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await como(tx, m.op)
      const endoso = await createServiceCase(tx, {
        kind: 'ENDOSO', title: 'x', partyId: m.cliente, policyId: null, dueDate: null, note: null,
      })
      assert.equal((await tx`select 1 from claim where service_case_id = ${endoso}`).length, 0)
      await tx`savepoint s1`
      await assert.rejects(tx`insert into claim (service_case_id) values (${endoso})`, /sólo un siniestro/)
      await tx`rollback to savepoint s1`
      const id = await createClaim(tx, nuevo(m))
      await tx`savepoint s2`
      await assert.rejects(
        tx`insert into service_case_event (service_case_id, kind, body, author_user_id, source_record_id)
          values (${id}, 'NOTA', 'Nota de Zoho', ${m.op}, 'nota-1')`,
        /row-level security/,
      )
      await tx`rollback to savepoint s2`
      await assert.rejects(
        tx`update claim set source_system = 'Zoho', source_record_id = 'z1' where service_case_id = ${id}`,
        /permission denied/,
      )
    })
  })
})
