// Pasar a nombre propio lo cargado en mayúsculas: cambia sólo lo que está todo en
// mayúsculas, deja auditoría y una segunda corrida no cambia nada. Datos sintéticos, en una
// transacción revertida. Requiere DATABASE_URL.

import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import { pasarANombrePropio } from './nombre-propio.ts'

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

interface Id {
  readonly id: string
}
const uno = <T>(filas: readonly T[]): T => {
  const [fila] = filas
  if (fila === undefined) throw new Error('sin filas')
  return fila
}

describe('nombre propio', () => {
  it('pasa a nombre propio lo que está en mayúsculas, deja lo demás y no repite', async () => {
    await descartable(async (tx) => {
      const usuario = uno(
        await tx<Id[]>`insert into app_user (email, status, auth_provider, role) values ('nombre-propio@sintetico.test', 'ACTIVE', 'google', 'OPERADOR') returning id`,
      ).id
      const persona = uno(await tx<Id[]>`insert into party (kind, display_name_cache) values ('PERSON', 'ANA MARIA DE LA SINTESIS') returning id`).id
      await tx`insert into person_profile (party_id, first_name, last_name) values (${persona}, 'ANA MARIA', 'DE LA SINTESIS')`
      const escrita = uno(await tx<Id[]>`insert into party (kind, display_name_cache) values ('PERSON', 'Juan mcSintético') returning id`).id
      await tx`insert into person_profile (party_id, first_name, last_name) values (${escrita}, 'Juan', 'mcSintético')`
      const empresa = uno(await tx<Id[]>`insert into party (kind, display_name_cache) values ('ORGANIZATION', 'TRANSPORTES SINTETICOS DEL SUR S.A.') returning id`).id
      await tx`insert into organization_profile (party_id, legal_name) values (${empresa}, 'TRANSPORTES SINTETICOS DEL SUR S.A.')`
      const vehiculo = uno(
        await tx<Id[]>`insert into vehicle (party_id, plate, brand, model, source) values (${empresa}, 'SN123TT', 'VOLKSWAGEN', 'AMAROK 2.0 TDI 4X2 HIGHLINE', 'Zoho') returning id`,
      ).id
      const caso = uno(
        await tx<Id[]>`insert into service_case (kind, title, party_id, created_by_user_id) values ('SINIESTRO', 'Siniestro sintético', ${empresa}, ${usuario}) returning id`,
      ).id
      await tx`
        update claim set location = 'RUTA 7 Y ACCESO SUR', cause = 'CHOQUE EN CADENA', narrative = 'CHOQUE.\nSIN HERIDOS'
        where service_case_id = ${caso}`
      await tx`insert into service_case_contact (service_case_id, role, name) values (${caso}, 'LIQUIDADOR', 'ESTUDIO SINTETICO')`

      const r = await pasarANombrePropio(tx, usuario)
      assert.ok(r.personas >= 1 && r.empresas >= 1 && r.vehiculos >= 1 && r.siniestros >= 1 && r.interlocutores >= 1)
      assert.ok(r.ejemplos.includes('TRANSPORTES SINTETICOS DEL SUR S.A. → Transportes Sinteticos del Sur S.A.'))

      const p = uno(await tx<{ nombre: string; apellido: string; visible: string }[]>`
        select first_name as nombre, last_name as apellido, display_name_cache as visible
        from person_profile join party on party.id = party_id where party_id = ${persona}`)
      assert.deepEqual(p, { nombre: 'Ana Maria', apellido: 'De la Sintesis', visible: 'Ana Maria De la Sintesis' })
      const e = uno(await tx<{ nombre: string }[]>`select last_name as nombre from person_profile where party_id = ${escrita}`)
      assert.equal(e.nombre, 'mcSintético')
      const o = uno(await tx<{ razon: string; visible: string }[]>`
        select legal_name as razon, display_name_cache as visible from organization_profile join party on party.id = party_id where party_id = ${empresa}`)
      assert.deepEqual(o, { razon: 'Transportes Sinteticos del Sur S.A.', visible: 'Transportes Sinteticos del Sur S.A.' })
      const v = uno(await tx<{ marca: string; modelo: string }[]>`select brand as marca, model as modelo from vehicle where id = ${vehiculo}`)
      assert.deepEqual(v, { marca: 'Volkswagen', modelo: 'Amarok 2.0 TDI 4X2 Highline' })
      const c = uno(await tx<{ lugar: string; causa: string; descripcion: string }[]>`
        select location as lugar, cause as causa, narrative as descripcion from claim where service_case_id = ${caso}`)
      assert.deepEqual(c, { lugar: 'Ruta 7 y Acceso Sur', causa: 'Choque en cadena', descripcion: 'Choque.\nSin heridos' })
      const i = uno(await tx<{ nombre: string }[]>`select name as nombre from service_case_contact where service_case_id = ${caso}`)
      assert.equal(i.nombre, 'Estudio Sintetico')

      const auditados = await tx<{ tipo: string }[]>`
        select object_type as tipo from audit_event
        where actor_user_id = ${usuario} and reason_code = 'MAYUSCULAS_A_NOMBRE_PROPIO'
          and object_id = any(${tx.array([persona, empresa, vehiculo, caso])}::text[])
        order by object_type`
      assert.deepEqual(auditados.map((a) => a.tipo), ['party', 'party', 'service_case', 'vehicle'])

      assert.deepEqual(await pasarANombrePropio(tx, usuario), { personas: 0, empresas: 0, vehiculos: 0, siniestros: 0, interlocutores: 0, ejemplos: [] })
    })
  })
})
