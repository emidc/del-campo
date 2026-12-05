// Listas de riesgos de una empresa (0030, T-0061). Contra Postgres real, con datos sintéticos
// y cada caso en una transacción revertida. Requiere DATABASE_URL con 0030 aplicada.

import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import {
  checkRiskItemFields,
  esFecha,
  cleanRiskItemCode,
  commentRiskItem,
  createRiskItem,
  listRiskItems,
  retireRiskItem,
  riskColumnRule,
  riskScore,
  updateRiskItem,
} from './listas-de-riesgos.ts'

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
  throw new Error('DATABASE_URL no está configurada: el modelo de riesgos requiere PostgreSQL real.')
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
      throw new Rollback()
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
  readonly bodega: string
  readonly otra: string
  readonly ana: string
  readonly beto: string
}

const sembrar = async (tx: postgres.TransactionSql): Promise<Mundo> => {
  const empresa = async (nombre: string): Promise<string> => {
    const id = uno(await tx<Id[]>`insert into party (kind, display_name_cache) values ('ORGANIZATION', ${nombre}) returning id`).id
    await tx`insert into organization_profile (party_id, legal_name) values (${id}, ${nombre})`
    return id
  }
  const usuario = async (email: string, nombre: string, rol: string): Promise<string> =>
    uno(
      await tx<Id[]>`
        insert into app_user (email, status, auth_provider, role, display_name)
        values (${email}, 'ACTIVE', 'google', ${rol}, ${nombre}) returning id
      `,
    ).id
  const bodega = await empresa('Bodega Sintética SA')
  const otra = await empresa('Otra Sintética SA')
  const ana = await usuario('ana@sintetico.test', 'Ana', 'OPERADOR')
  const beto = await usuario('beto@sintetico.test', 'Beto', 'OPERADOR')
  await tx`set local role broker_app`
  return { bodega, otra, ana, beto }
}

const comoUsuario = async (tx: postgres.TransactionSql, id: string): Promise<void> => {
  await tx`select set_config('authz.usuario_id', ${id}, true)`
}

describe('listas de riesgos (0030, 0040)', () => {
  it('crea, edita y da de baja un ítem, y queda quién hizo cada cambio', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await comoUsuario(tx, m.ana)
      const creado = await createRiskItem(tx, {
        partyId: m.bodega, list: 'RIESGO', code: 'R1',
        fields: { sector: 'Bodega', riesgo: 'Incendio o explosión', impacto: '4' },
      })
      assert.equal(creado.kind, 'ok')
      await createRiskItem(tx, { partyId: m.bodega, list: 'RIESGO', code: 'R10', fields: { riesgo: 'Robo' } })
      await createRiskItem(tx, { partyId: m.bodega, list: 'RIESGO', code: 'R2', fields: { riesgo: 'Sismo' } })
      await createRiskItem(tx, { partyId: m.bodega, list: 'ACCION', code: 'A01', fields: { accion: 'Despejar salidas' } })

      await comoUsuario(tx, m.beto)
      await updateRiskItem(tx, m.bodega, creado.id, { sector: 'Bodega', riesgo: 'Incendio o explosión', impacto: '3' })
      await commentRiskItem(tx, m.bodega, creado.id, 'Revisado en la visita del 17/11.')

      const riesgos = await listRiskItems(tx, m.bodega, { list: 'RIESGO' })
      assert.deepEqual(riesgos.map((r) => r.code), ['R1', 'R2', 'R10'])
      const r1 = riesgos[0]
      assert.ok(r1)
      assert.equal(r1.fields.impacto, '3')
      assert.equal(r1.versions, 2)
      assert.equal(r1.createdByName, 'Ana')
      assert.equal(r1.updatedByName, 'Beto')
      assert.deepEqual(r1.comments.map((c) => [c.body, c.authorName]), [['Revisado en la visita del 17/11.', 'Beto']])

      // La versión anterior queda.
      const historia = await tx<{ impacto: string }[]>`
        select fields->>'impacto' as impacto from risk_item_version where item_id = ${creado.id} order by created_at`
      assert.deepEqual(historia.map((h) => h.impacto), ['4', '3'])

      assert.equal((await retireRiskItem(tx, m.bodega, creado.id)).kind, 'ok')
      assert.deepEqual((await listRiskItems(tx, m.bodega, { list: 'RIESGO' })).map((r) => r.code), ['R2', 'R10'])
      const conBajas = await listRiskItems(tx, m.bodega, { list: 'RIESGO', includeRetired: true })
      assert.equal(conBajas.find((r) => r.code === 'R1')?.fields.impacto, '3')
      assert.equal((await listRiskItems(tx, m.bodega)).length, 3)
    })
  })

  it('dice desde cuándo una acción tiene su estado, aunque se edite otra cosa', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await comoUsuario(tx, m.ana)
      const a = await createRiskItem(tx, { partyId: m.bodega, list: 'ACCION', code: 'A01', fields: { accion: 'Despejar salidas', estado: 'Pendiente' } })
      assert.equal(a.kind, 'ok')
      const fechas = async () =>
        (await tx<{ creada: string }[]>`
          select to_json(created_at) #>> '{}' as creada from risk_item_version where item_id = ${a.id} order by created_at`).map((v) => v.creada)
      const desde = async () => (await listRiskItems(tx, m.bodega, { list: 'ACCION' }))[0]?.statusSince

      await updateRiskItem(tx, m.bodega, a.id, { accion: 'Despejar salidas del depósito', estado: 'Pendiente' })
      assert.equal(await desde(), (await fechas())[0])
      await updateRiskItem(tx, m.bodega, a.id, { accion: 'Despejar salidas del depósito', estado: 'En curso' })
      await updateRiskItem(tx, m.bodega, a.id, { accion: 'Despejar salidas del depósito', estado: 'En curso', fecha_objetivo: '2027-01-15' })
      assert.equal(await desde(), (await fechas())[2])
      await updateRiskItem(tx, m.bodega, a.id, { accion: 'Despejar salidas del depósito' })
      assert.equal(await desde(), null)
    })
  })

  it('no repite un código en la misma lista ni toca ítems de otra empresa', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await comoUsuario(tx, m.ana)
      const r1 = await createRiskItem(tx, { partyId: m.bodega, list: 'RIESGO', code: 'R1', fields: {} })
      assert.equal(r1.kind, 'ok')
      assert.deepEqual(await createRiskItem(tx, { partyId: m.bodega, list: 'RIESGO', code: 'R1', fields: {} }), { kind: 'duplicate' })
      assert.equal((await createRiskItem(tx, { partyId: m.otra, list: 'RIESGO', code: 'R1', fields: {} })).kind, 'ok')
      assert.deepEqual(await updateRiskItem(tx, m.otra, r1.id, { riesgo: 'x' }), { kind: 'not_found' })
      assert.deepEqual(await retireRiskItem(tx, m.otra, r1.id), { kind: 'not_found' })
      assert.deepEqual(await commentRiskItem(tx, m.otra, r1.id, 'x'), { kind: 'not_found' })
    })
  })

  it('quien no es del equipo no ve ni escribe las listas', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await comoUsuario(tx, m.ana)
      await createRiskItem(tx, { partyId: m.bodega, list: 'RIESGO', code: 'R1', fields: { riesgo: 'Incendio' } })
      await tx`reset role`
      const revisor = uno(
        await tx<Id[]>`
          insert into app_user (email, status, auth_provider, role) values ('rev@sintetico.test', 'ACTIVE', 'google', 'REVISOR') returning id`,
      ).id
      await tx`set local role broker_app`
      await comoUsuario(tx, revisor)
      assert.equal((await listRiskItems(tx, m.bodega)).length, 0)
      await tx`savepoint s1`
      await assert.rejects(createRiskItem(tx, { partyId: m.bodega, list: 'RIESGO', code: 'R2', fields: {} }), /row-level security/)
      await tx`rollback to savepoint s1`
    })
  })

  it('ordena Riesgos por puntaje P × I × V y deja al final los que no tienen', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await comoUsuario(tx, m.ana)
      const nivel = (p: string, i: string, v: string) => ({ probabilidad: p, impacto: i, vulnerabilidad: v })
      await createRiskItem(tx, { partyId: m.bodega, list: 'RIESGO', code: 'R1', fields: nivel('2', '3', '3') })
      await createRiskItem(tx, { partyId: m.bodega, list: 'RIESGO', code: 'R2', fields: { riesgo: 'Sin valorar' } })
      await createRiskItem(tx, { partyId: m.bodega, list: 'RIESGO', code: 'R3', fields: nivel('4', '4', '3') })
      await createRiskItem(tx, { partyId: m.bodega, list: 'RIESGO', code: 'R4', fields: nivel('3', '3', '2') })
      const riesgos = await listRiskItems(tx, m.bodega, { list: 'RIESGO' })
      assert.deepEqual(riesgos.map((r) => [r.code, r.score]), [['R3', 48], ['R1', 18], ['R4', 18], ['R2', null]])
    })
  })

  it('acepta las listas Retenciones e Información faltante', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await comoUsuario(tx, m.ana)
      const rt = await createRiskItem(tx, { partyId: m.bodega, list: 'RETENCION', code: 'RT1', fields: { motivo: 'Deducible' } })
      const pv = await createRiskItem(tx, { partyId: m.bodega, list: 'FALTANTE', code: 'PV01', fields: { que_falta: 'Inventario' } })
      assert.equal(rt.kind, 'ok')
      assert.equal(pv.kind, 'ok')
      const listas = (await listRiskItems(tx, m.bodega)).map((i) => [i.list, i.score])
      assert.deepEqual(listas, [['RETENCION', null], ['FALTANTE', null]])
    })
  })

  it('guarda sólo las columnas de la lista, con niveles y opciones válidos, y códigos válidos', () => {
    assert.deepEqual(checkRiskItemFields('ACCION', { accion: '  Despejar salidas ', riesgo: 'no es de acciones', decision: '' }), {
      ok: true,
      fields: { accion: 'Despejar salidas' },
    })
    assert.deepEqual(checkRiskItemFields('FUENTE', { documento: 'x'.repeat(4001) }), { ok: false, reason: 'too_long' })
    // Las opciones se escriben como en la columna, aunque lleguen sin acentos o en minúsculas.
    assert.deepEqual(
      checkRiskItemFields('RIESGO', { probabilidad: ' 4 ', estado: 'estimado', etiquetas: 'financiero, personas' }),
      { ok: true, fields: { probabilidad: '4', estado: 'Estimado', etiquetas: 'Personas, Financiero' } },
    )
    assert.deepEqual(checkRiskItemFields('TRANSFERENCIA', { estado: 'sin poliza' }), { ok: true, fields: { estado: 'Sin póliza' } })
    const alto = checkRiskItemFields('RIESGO', { impacto: 'Alto' })
    assert.ok(!alto.ok && alto.reason === 'invalid')
    assert.equal(riskColumnRule(alto.column), 'Impacto va de 1 a 5')
    assert.equal(checkRiskItemFields('RIESGO', { probabilidad: '6' }).ok, false)
    assert.equal(checkRiskItemFields('RIESGO', { etiquetas: 'Personas, Reputación' }).ok, false)
    assert.equal(checkRiskItemFields('ACCION', { tipo: 'Evitar' }).ok, false)
    assert.deepEqual(
      checkRiskItemFields('ACCION', {
        costo_implementacion: 'Requiere cotización: tableros del laboratorio',
        costo_recurrente: 'USD 300 por año',
        alternativa_menor_costo: 'Señalizar y despejar; queda la exposición eléctrica',
      }),
      {
        ok: true,
        fields: {
          costo_implementacion: 'Requiere cotización: tableros del laboratorio',
          costo_recurrente: 'USD 300 por año',
          alternativa_menor_costo: 'Señalizar y despejar; queda la exposición eléctrica',
        },
      },
    )
    // Acciones: fecha objetivo como fecha, el plazo en texto en el disparador, y estado.
    assert.deepEqual(
      checkRiskItemFields('ACCION', { fecha_objetivo: '2027-03-31', disparador: 'Antes de la próxima bajada', estado: 'en curso' }),
      { ok: true, fields: { fecha_objetivo: '2027-03-31', disparador: 'Antes de la próxima bajada', estado: 'En curso' } },
    )
    const plazo = checkRiskItemFields('ACCION', { fecha_objetivo: '30 días' })
    assert.ok(!plazo.ok && plazo.reason === 'invalid')
    assert.match(riskColumnRule(plazo.column), /AAAA-MM-DD/)
    assert.equal(checkRiskItemFields('ACCION', { fecha_objetivo: '2027-02-30' }).ok, false)
    assert.equal(checkRiskItemFields('ACCION', { fecha_objetivo: '31/03/2027' }).ok, false)
    assert.equal(checkRiskItemFields('ACCION', { estado: 'Cerrada' }).ok, false)
    assert.equal(esFecha('2028-02-29'), true)
    assert.equal(esFecha('2027-02-29'), false)
    // Riesgos: decisión de tratamiento y quién aceptó lo residual.
    assert.deepEqual(
      checkRiskItemFields('RIESGO', { tratamiento: 'aceptar', residual_aceptado_por: 'Gerencia', residual_aceptado_el: '2026-12-05' }),
      { ok: true, fields: { tratamiento: 'Aceptar', residual_aceptado_por: 'Gerencia', residual_aceptado_el: '2026-12-05' } },
    )
    assert.equal(checkRiskItemFields('RIESGO', { tratamiento: 'Evitar' }).ok, false)
    assert.equal(riskScore({ probabilidad: '4', impacto: '4', vulnerabilidad: '3' }), 48)
    assert.equal(riskScore({ probabilidad: '4', impacto: 'Alto', vulnerabilidad: '3' }), null)
    assert.equal(cleanRiskItemCode(' a01 '), 'A01')
    assert.equal(cleanRiskItemCode('gap01'), 'GAP01')
    assert.equal(cleanRiskItemCode('R-1'), null)
    assert.equal(cleanRiskItemCode(''), null)
  })
})
