// Dirección del cliente y ubicaciones de la empresa como las edita el equipo: por
// `conDatos`, como `broker_app`, con RLS decidiendo. Contra Postgres real, con datos
// sintéticos y cada caso en una transacción revertida. Requiere DATABASE_URL con 0058.

import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'

import { getPartyOverview } from '@del-campo/db'
import postgres from 'postgres'

import { AccesoDenegado } from '../acceso/datos.ts'
import type { Principal } from '../session/admission.ts'
import {
  agregarUbicacionCon,
  corregirUbicacionCon,
  editarDireccionCon,
  formatAddress,
  quitarUbicacionCon,
  ubicacionesDeClienteCon,
} from './direccion.ts'

const databaseUrl = process.env.DATABASE_URL
if (databaseUrl === undefined || databaseUrl === '') {
  throw new Error('DATABASE_URL no está configurada: la dirección requiere PostgreSQL real.')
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

const quien: Principal = { sub: 'sub-direccion', email: 'sub-direccion@sintetico.test', displayName: null }

const uno = <T>(filas: readonly T[]): T => {
  const [fila] = filas
  if (fila === undefined) throw new Error('sin fila')
  return fila
}

const sembrar = async (tx: postgres.TransactionSql, estado = 'ACTIVE') => {
  const { id: usuario } = uno(await tx<{ id: string }[]>`
    insert into app_user (email, status, auth_provider, role)
    values ('sub-direccion@sintetico.test', ${estado}, 'google', 'OPERADOR') returning id`)
  await tx`insert into user_credential (user_id, provider, subject) values (${usuario}, 'google', 'sub-direccion')`
  const { id: ana } = uno(await tx<{ id: string }[]>`insert into party (kind) values ('PERSON') returning id`)
  const { id: empresa } = uno(await tx<{ id: string }[]>`insert into party (kind) values ('ORGANIZATION') returning id`)
  return { usuario, ana, empresa }
}

const dir = (address: string, locality = '', province = '', postalCode = '') => ({ address, locality, province, postalCode })

describe('dirección del cliente', () => {
  it('se guarda con formato, se lee en la ficha y queda en la auditoría', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const r = await editarDireccionCon(tx, quien, m.ana, dir('LOPEZ 1282', 'la puntilla', 'MENDOZA', 'm 5505'))
      assert.deepEqual(r, { kind: 'ok' })
      const ficha = await getPartyOverview(tx, m.ana, '2026-12-18', '2026-12-18T12:00:00Z')
      if (ficha === null) throw new Error('sin ficha')
      assert.deepEqual(ficha.address, { address: 'Lopez 1282', locality: 'La Puntilla', province: 'Mendoza', postalCode: 'M5505' })
      assert.equal(formatAddress(ficha.address), 'Lopez 1282, La Puntilla, Mendoza (M5505)')
      const { n } = uno(await tx<{ n: number }[]>`
        select count(*)::int as n from audit_event where action = 'party.update_address' and object_id = ${m.ana}`)
      assert.equal(n, 1)
    })
  })

  it('lo vacío se borra', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await editarDireccionCon(tx, quien, m.empresa, dir('Ruta 7 km 1020', 'Luján de Cuyo', 'Mendoza', '5507'))
      await editarDireccionCon(tx, quien, m.empresa, dir('', '', 'Mendoza', ''))
      const ficha = await getPartyOverview(tx, m.empresa, '2026-12-18', '2026-12-18T12:00:00Z')
      assert.deepEqual(ficha?.address, { address: null, locality: null, province: 'Mendoza', postalCode: null })
      await editarDireccionCon(tx, quien, m.empresa, dir(''))
      assert.equal(formatAddress((await getPartyOverview(tx, m.empresa, '2026-12-18', '2026-12-18T12:00:00Z'))?.address ?? dir('x')), null)
    })
  })

  it('quien fue dado de baja no la edita', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx, 'INACTIVE')
      await assert.rejects(editarDireccionCon(tx, quien, m.ana, dir('Lopez 1282')), AccesoDenegado)
    })
  })
})

describe('ubicaciones de la empresa', () => {
  it('se agregan, corrigen y eliminan; el nombre es obligatorio', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      assert.equal(await agregarUbicacionCon(tx, quien, m.empresa, 'Planta Luján', dir('RUTA 7 KM 1020', 'LUJAN DE CUYO', 'MENDOZA', '5507')), 'guardado')
      assert.equal(await agregarUbicacionCon(tx, quien, m.empresa, 'Depósito', dir('')), 'guardado')
      assert.equal(await agregarUbicacionCon(tx, quien, m.empresa, '  ', dir('Lopez 1282')), 'invalido')
      assert.equal(await agregarUbicacionCon(tx, quien, m.ana, 'Casa', dir('Lopez 1282')), 'inexistente')

      const [deposito, planta] = await ubicacionesDeClienteCon(tx, quien, m.empresa)
      if (deposito === undefined || planta === undefined) throw new Error('faltan ubicaciones')
      assert.deepEqual({ ...planta, id: undefined }, {
        id: undefined,
        name: 'Planta Luján',
        address: 'Ruta 7 KM 1020',
        locality: 'Lujan de Cuyo',
        province: 'Mendoza',
        postalCode: '5507',
      })

      assert.equal(await corregirUbicacionCon(tx, quien, m.empresa, deposito.id, 'Depósito central', dir('San Martín 100', 'Godoy Cruz', 'Mendoza', '')), 'guardado')
      assert.equal(await corregirUbicacionCon(tx, quien, m.ana, deposito.id, 'Otro', dir('')), 'inexistente')
      const { autor } = uno(await tx<{ autor: string }[]>`select updated_by_user_id as autor from client_location where id = ${deposito.id}`)
      assert.equal(autor, m.usuario)

      assert.equal(await quitarUbicacionCon(tx, quien, m.empresa, deposito.id), 'quitado')
      assert.equal(await quitarUbicacionCon(tx, quien, m.empresa, deposito.id), 'inexistente')
      assert.deepEqual((await ubicacionesDeClienteCon(tx, quien, m.empresa)).map((u) => u.name), ['Planta Luján'])
    })
  })

  it('una ubicación con datos de riesgos no se elimina', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await agregarUbicacionCon(tx, quien, m.empresa, 'Planta', dir(''))
      const [planta] = await ubicacionesDeClienteCon(tx, quien, m.empresa)
      if (planta === undefined) throw new Error('sin ubicación')
      await tx`
        insert into location_fact (party_id, location_id, attribute, value, status, source, created_by_user_id)
        values (${m.empresa}, ${planta.id}, 'zona_inundable', 'sí', 'DECLARADO', 'CLIENTE', ${m.usuario})`
      assert.equal(await quitarUbicacionCon(tx, quien, m.empresa, planta.id), 'en_uso')
    })
  })
})
