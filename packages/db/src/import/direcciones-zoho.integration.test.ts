// Dirección de los clientes desde Contactos y Cuentas de Zoho: encuentra al cliente por su
// vínculo, sólo llena a quien no tiene dirección y una segunda corrida no cambia nada.
// Datos sintéticos, en una transacción revertida.

import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import { completarDirecciones, direccionDeZoho } from './direcciones-zoho.ts'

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

const cliente = async (tx: postgres.TransactionSql, kind: 'PERSON' | 'ORGANIZATION'): Promise<string> => {
  const [{ id } = { id: '' }] = await tx<{ id: string }[]>`insert into party (kind) values (${kind}) returning id`
  return id
}

const direccion = async (tx: postgres.TransactionSql, id: string) => {
  const [fila] = await tx<{ address: string | null; locality: string | null; province: string | null; postal_code: string | null }[]>`
    select address, locality, province, postal_code from party where id = ${id}`
  return fila
}

const contacto = (id: string, domicilio: string, ciudad: string, estado: string, cp: string) => ({
  'ID de registro': id,
  'Domicilio para correspondencia': domicilio,
  'Ciudad para correspondencia': ciudad,
  'Estado para correspondencia': estado,
  'Código postal para correspondencia': cp,
  'País para correspondencia': 'Argentina',
})

const cuenta = (id: string, domicilio: string, ciudad: string, estado: string, cp: string) => ({
  'ID de registro': id,
  'Domicilio de facturación': domicilio,
  'Ciudad de facturación': ciudad,
  'Estado de facturación': estado,
  'Código Postal': cp,
})

describe('direcciones desde Zoho', () => {
  it('lee la de correspondencia del contacto y la de facturación de la cuenta', () => {
    assert.deepEqual(direccionDeZoho('Contactos', contacto('1', 'LOPEZ 1282', 'LA PUNTILLA', 'MENDOZA', 'M5505')), {
      address: 'Lopez 1282',
      locality: 'La Puntilla',
      province: 'Mendoza',
      postalCode: 'M5505',
    })
    assert.deepEqual(direccionDeZoho('Cuentas', cuenta('2', 'Acceso Este 100', 'Guaymallén', 'Mendoza', '')), {
      address: 'Acceso Este 100',
      locality: 'Guaymallén',
      province: 'Mendoza',
      postalCode: null,
    })
    assert.equal(direccionDeZoho('Contactos', contacto('3', ' ', '', '', '')), null)
  })

  it('completa a quien no tiene dirección, no pisa la cargada y repetir no cambia nada', async () => {
    await descartable(async (tx) => {
      const ana = await cliente(tx, 'PERSON')
      const beto = await cliente(tx, 'PERSON')
      const empresa = await cliente(tx, 'ORGANIZATION')
      await tx`update party set province = 'San Juan' where id = ${beto}`
      const vinculos = new Map([
        ['Contactos:c-ana', ana],
        ['Contactos:c-beto', beto],
        ['Cuentas:a-emp', empresa],
      ])
      const contactos = [
        contacto('c-ana', 'LOPEZ 1282', 'LA PUNTILLA', 'MENDOZA', 'M5505'),
        contacto('c-beto', 'Otra 1', 'Rivadavia', 'Mendoza', ''),
        contacto('c-sin', 'Calle 3', '', '', ''),
        contacto('c-vacio', '', '', '', ''),
      ]
      const cuentas = [cuenta('a-emp', 'Ruta 40 km 3', 'Luján de Cuyo', 'Mendoza', '5507')]

      const ensayo = await completarDirecciones(tx, contactos, cuentas, vinculos, false)
      assert.deepEqual(ensayo, { leidas: 5, conDireccion: 4, sinCliente: 1, yaTenian: 1, aCompletar: 2 })
      assert.equal((await direccion(tx, ana))?.address, null)

      await completarDirecciones(tx, contactos, cuentas, vinculos, true)
      assert.deepEqual(await direccion(tx, ana), { address: 'Lopez 1282', locality: 'La Puntilla', province: 'Mendoza', postal_code: 'M5505' })
      assert.deepEqual(await direccion(tx, beto), { address: null, locality: null, province: 'San Juan', postal_code: null })
      assert.equal((await direccion(tx, empresa))?.locality, 'Luján de Cuyo')

      const otra = await completarDirecciones(tx, contactos, cuentas, vinculos, true)
      assert.equal(otra.aCompletar, 0)
      assert.equal(otra.yaTenian, 3)
    })
  })
})
