// T-0061 — La sección Riesgos de la ficha como la usa el equipo: por `conDatos`, como
// `broker_app`, con RLS decidiendo. Contra Postgres real, con datos sintéticos y cada caso en
// una transacción revertida. Requiere DATABASE_URL con 0030 aplicada.

import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import { AccesoDenegado } from '../acceso/datos.ts'
import type { Principal } from '../session/admission.ts'
import { carteraDeRiesgosCon, comentarItemCon, crearItemCon, darDeBajaItemCon, editarCampoCon, editarItemCon, historialDeRiesgosCon, riesgosDeEmpresaCon } from './seccion.ts'

const databaseUrl = process.env.DATABASE_URL
if (databaseUrl === undefined || databaseUrl === '') {
  throw new Error('DATABASE_URL no está configurada: T-0061 requiere PostgreSQL real.')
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

const quien: Principal = { sub: 'sub-riesgos', email: 'sub-riesgos@sintetico.test', displayName: null }

const sembrar = async (tx: postgres.TransactionSql, rol = 'OPERADOR'): Promise<string> => {
  const [empresa] = await tx<{ id: string }[]>`insert into party (kind, display_name_cache) values ('ORGANIZATION', 'Bodega Sintética') returning id`
  const [usuario] = await tx<{ id: string }[]>`
    insert into app_user (email, status, auth_provider, role, display_name)
    values ('sub-riesgos@sintetico.test', 'ACTIVE', 'google', ${rol}, 'Manu') returning id`
  if (empresa === undefined || usuario === undefined) throw new Error('sin semilla')
  await tx`insert into organization_profile (party_id, legal_name) values (${empresa.id}, 'Bodega Sintética')`
  await tx`insert into user_credential (user_id, provider, subject) values (${usuario.id}, 'google', 'sub-riesgos')`
  return empresa.id
}

describe('sección Riesgos de la ficha (T-0061)', () => {
  it('el equipo carga, edita, comenta y da de baja ítems de las listas', async () => {
    await descartable(async (tx) => {
      const empresa = await sembrar(tx)
      assert.equal(await crearItemCon(tx, quien, empresa, 'RIESGO', 'r1', { riesgo: 'Incendio', impacto: '4' }), 'guardado')
      assert.equal(await crearItemCon(tx, quien, empresa, 'RIESGO', 'R9', { impacto: 'Alto' }), 'valor_invalido')
      assert.equal(await crearItemCon(tx, quien, empresa, 'RETENCION', 'RT1', { motivo: 'deducible' }), 'guardado')
      assert.equal(await crearItemCon(tx, quien, empresa, 'RIESGO', 'R1', { riesgo: 'Otro' }), 'repetido')
      assert.equal(await crearItemCon(tx, quien, empresa, 'RIESGO', 'R 1', {}), 'codigo_invalido')
      assert.equal(await crearItemCon(tx, quien, empresa, 'TRANSFERENCIA', 'T01', { cobertura: 'Robo' }), 'guardado')

      const [r1] = (await riesgosDeEmpresaCon(tx, quien, empresa)).items
      assert.ok(r1)
      assert.equal(r1.code, 'R1')
      assert.equal(await editarItemCon(tx, quien, empresa, r1.id, 'RIESGO', { riesgo: 'Incendio', impacto: '3' }), 'guardado')
      assert.equal(await comentarItemCon(tx, quien, empresa, r1.id, '  '), 'vacio')
      assert.equal(await comentarItemCon(tx, quien, empresa, r1.id, 'Confirmado en la visita'), 'guardado')
      assert.equal(await darDeBajaItemCon(tx, quien, empresa, r1.id, true), 'guardado')

      const vista = await riesgosDeEmpresaCon(tx, quien, empresa)
      const editado = vista.items.find((i) => i.code === 'R1')
      assert.ok(editado)
      assert.equal(editado.fields.impacto, '3')
      assert.equal(editado.retired, true)
      assert.equal(editado.updatedByName, 'Manu')
      assert.deepEqual(editado.comments.map((c) => c.body), ['Confirmado en la visita'])
      assert.deepEqual(vista.items.map((i) => i.list), ['RIESGO', 'TRANSFERENCIA', 'RETENCION'])
      assert.equal(vista.items.find((i) => i.code === 'RT1')?.fields.motivo, 'Deducible')
    })
  })

  it('cada columna se edita sola y el historial guarda cada versión de los riesgos', async () => {
    await descartable(async (tx) => {
      const empresa = await sembrar(tx)
      assert.equal(await crearItemCon(tx, quien, empresa, 'RIESGO', 'R1', { riesgo: 'Incendio', probabilidad: '3', impacto: '5', vulnerabilidad: '4' }), 'guardado')
      assert.equal(await crearItemCon(tx, quien, empresa, 'ACCION', 'A1', { accion: 'Hidrantes' }), 'guardado')
      const items = (await riesgosDeEmpresaCon(tx, quien, empresa)).items
      const r1 = items.find((i) => i.code === 'R1')
      const a1 = items.find((i) => i.code === 'A1')
      assert.ok(r1 && a1)
      // Una acción vieja con un plazo en texto: editar otra columna no la frena.
      await tx`
        insert into risk_item_version (item_id, fields, created_by_user_id)
        select ${a1.id}, ${tx.json({ accion: 'Hidrantes', fecha_objetivo: '30 días' })}, id from app_user where email = 'sub-riesgos@sintetico.test'`

      assert.equal(await editarCampoCon(tx, quien, empresa, r1.id, 'RIESGO', 'vulnerabilidad', '2'), 'guardado')
      assert.equal(await editarCampoCon(tx, quien, empresa, r1.id, 'RIESGO', 'vulnerabilidad', '2'), 'guardado')
      assert.equal(await editarCampoCon(tx, quien, empresa, r1.id, 'RIESGO', 'impacto', 'Alto'), 'valor_invalido')
      assert.equal(await editarCampoCon(tx, quien, empresa, r1.id, 'RIESGO', 'inventada', 'x'), 'valor_invalido')
      assert.equal(await editarCampoCon(tx, quien, empresa, r1.id, 'ACCION', 'accion', 'x'), 'inexistente')
      assert.equal(await editarCampoCon(tx, quien, empresa, a1.id, 'ACCION', 'estado', 'en curso'), 'guardado')
      assert.equal(await editarCampoCon(tx, quien, empresa, r1.id, 'RIESGO', 'riesgo', ''), 'guardado')

      const vista = (await riesgosDeEmpresaCon(tx, quien, empresa)).items
      assert.deepEqual(vista.find((i) => i.code === 'R1')?.fields, { probabilidad: '3', impacto: '5', vulnerabilidad: '2' })
      assert.deepEqual(vista.find((i) => i.code === 'A1')?.fields, { accion: 'Hidrantes', fecha_objetivo: '30 días', estado: 'En curso' })

      // El historial trae la última versión de cada riesgo en el día, sólo con los tres factores.
      const historial = await historialDeRiesgosCon(tx, quien, empresa)
      assert.deepEqual(
        historial.map((v) => [v.itemId, v.fields, v.retired]),
        [[r1.id, { probabilidad: '3', impacto: '5', vulnerabilidad: '2' }, false]],
      )

      // Un ítem dado de baja no se edita: hay que reactivarlo primero.
      assert.equal(await darDeBajaItemCon(tx, quien, empresa, r1.id, true), 'guardado')
      assert.equal(await editarCampoCon(tx, quien, empresa, r1.id, 'RIESGO', 'impacto', '1'), 'inexistente')
    })
  })

  it('la cartera junta los riesgos, acciones y coberturas vigentes de cada empresa', async () => {
    await descartable(async (tx) => {
      const empresa = await sembrar(tx)
      assert.equal(await crearItemCon(tx, quien, empresa, 'RIESGO', 'R1', { riesgo: 'Incendio', probabilidad: '3', impacto: '5', vulnerabilidad: '4' }), 'guardado')
      assert.equal(await crearItemCon(tx, quien, empresa, 'ACCION', 'A1', { accion: 'Hidrantes', fecha_objetivo: '2026-01-10' }), 'guardado')
      assert.equal(await crearItemCon(tx, quien, empresa, 'RETENCION', 'RT1', { motivo: 'deducible' }), 'guardado')
      assert.equal(await crearItemCon(tx, quien, empresa, 'RIESGO', 'R2', { riesgo: 'Robo' }), 'guardado')
      const r2 = (await riesgosDeEmpresaCon(tx, quien, empresa)).items.find((i) => i.code === 'R2')
      assert.ok(r2)
      assert.equal(await darDeBajaItemCon(tx, quien, empresa, r2.id, true), 'guardado')

      const deLaEmpresa = (await carteraDeRiesgosCon(tx, quien)).filter((i) => i.partyId === empresa)
      assert.deepEqual(deLaEmpresa.map((i) => [i.list, i.code, i.score]).sort(), [['ACCION', 'A1', null], ['RIESGO', 'R1', 60]])
      assert.equal(deLaEmpresa[0]?.partyName, 'Bodega Sintética')
    })
  })

  it('quien no es del equipo no llega a las listas', async () => {
    await descartable(async (tx) => {
      const empresa = await sembrar(tx, 'REVISOR')
      try {
        const vista = await riesgosDeEmpresaCon(tx, quien, empresa)
        assert.deepEqual([vista.items, vista.ubicaciones, vista.condiciones, vista.relevamientos, vista.conclusiones].map((l) => l.length), [0, 0, 0, 0, 0])
      } catch (error) {
        assert.ok(error instanceof AccesoDenegado, String(error))
      }
    })
  })

  it('quien no es del equipo no ve la cartera', async () => {
    await descartable(async (tx) => {
      const empresa = await sembrar(tx, 'REVISOR')
      try {
        const cartera = await carteraDeRiesgosCon(tx, quien)
        assert.equal(cartera.filter((i) => i.partyId === empresa).length, 0)
      } catch (error) {
        assert.ok(error instanceof AccesoDenegado, String(error))
      }
    })
  })
})
