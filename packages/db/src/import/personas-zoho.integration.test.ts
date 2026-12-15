// CUIT/CUIL y fecha de nacimiento de personas desde Contactos de Zoho: encuentra a la
// persona por vínculo o por DNI, sólo llena lo vacío y una segunda corrida no cambia nada.
// Datos sintéticos, en una transacción revertida.

import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import { completarPersonas, nacimientoDeZoho } from './personas-zoho.ts'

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

const persona = async (tx: postgres.TransactionSql, dni: string, cuil: string | null, nacimiento: string | null): Promise<string> => {
  const [{ id } = { id: '' }] = await tx<{ id: string }[]>`insert into party (kind) values ('PERSON') returning id`
  await tx`insert into person_profile (party_id, first_name, last_name, dni, cuil, birth_date)
    values (${id}, 'Sintética', 'Persona', ${dni}, ${cuil}, ${nacimiento}::date)`
  return id
}

describe('personas desde Zoho', () => {
  it('lee la fecha de nacimiento en los dos formatos y descarta las inválidas', () => {
    assert.equal(nacimientoDeZoho('1980-03-07', '2026-12-15'), '1980-03-07')
    assert.equal(nacimientoDeZoho('7/3/1980', '2026-12-15'), '1980-03-07')
    assert.equal(nacimientoDeZoho('1980-02-30', '2026-12-15'), null)
    assert.equal(nacimientoDeZoho('2030-01-01', '2026-12-15'), null)
    assert.equal(nacimientoDeZoho('', '2026-12-15'), null)
  })

  it('completa CUIT/CUIL y nacimiento vacíos, por vínculo o por DNI, sin pisar lo cargado', async () => {
    await descartable(async (tx) => {
      const ana = await persona(tx, '90000001', null, null)
      const beto = await persona(tx, '90000002', null, null)
      const caro = await persona(tx, '90000003', '27900000034', '1970-01-01')
      const vinculos = new Map([['Contactos:z-ana', ana], ['Contactos:z-caro', caro]])
      const contactos = [
        { 'ID de registro': 'z-ana', DNI: '', CUIL: '20-90000001-5', 'Fecha de nacimiento': '1980-03-07' },
        { 'ID de registro': 'z-beto', DNI: '90.000.002', CUIL: '', 'Fecha de nacimiento': '1990-12-31' },
        { 'ID de registro': 'z-caro', DNI: '', CUIL: '27-90000003-9', 'Fecha de nacimiento': '1970-01-01' },
        { 'ID de registro': 'z-nadie', DNI: '99999999', CUIL: '20999999990', 'Fecha de nacimiento': '' },
        { 'ID de registro': 'z-vacio', DNI: '', CUIL: '', 'Fecha de nacimiento': '' },
      ]
      const seco = await completarPersonas(tx, contactos, vinculos, '2026-12-15', false)
      assert.deepEqual(
        { conDatos: seco.conDatos, porVinculo: seco.porVinculo, porDni: seco.porDni, sinPersona: seco.sinPersona },
        { conDatos: 4, porVinculo: 2, porDni: 1, sinPersona: 1 },
      )
      assert.deepEqual(seco.cuil, { enZoho: 2, aCompletar: 1, distintas: 1 })
      assert.deepEqual(seco.nacimiento, { enZoho: 3, aCompletar: 2, distintas: 0 })
      const [sinCambios] = await tx<{ cuil: string | null }[]>`select cuil from person_profile where party_id = ${ana}`
      assert.equal(sinCambios?.cuil, null, 'sin --aplicar no escribe')

      await completarPersonas(tx, contactos, vinculos, '2026-12-15', true)
      const filas = await tx<{ party_id: string; cuil: string | null; nacimiento: string | null }[]>`
        select party_id::text, cuil, to_char(birth_date, 'YYYY-MM-DD') as nacimiento
        from person_profile where party_id = any(${[ana, beto, caro]}::uuid[])`
      const de = (id: string) => filas.find((f) => f.party_id === id)
      assert.deepEqual({ cuil: de(ana)?.cuil, nacimiento: de(ana)?.nacimiento }, { cuil: '20900000015', nacimiento: '1980-03-07' })
      assert.deepEqual({ cuil: de(beto)?.cuil, nacimiento: de(beto)?.nacimiento }, { cuil: null, nacimiento: '1990-12-31' })
      assert.deepEqual({ cuil: de(caro)?.cuil, nacimiento: de(caro)?.nacimiento }, { cuil: '27900000034', nacimiento: '1970-01-01' })

      const otra = await completarPersonas(tx, contactos, vinculos, '2026-12-15', true)
      assert.equal(otra.cuil.aCompletar + otra.nacimiento.aCompletar, 0, 'una segunda corrida no cambia nada')
    })
  })
})
