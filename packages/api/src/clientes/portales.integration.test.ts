// Accesos de los productores al portal de cada compañía: por `conDatos`, como `broker_app`,
// con RLS decidiendo. Contra Postgres real, con datos sintéticos y cada caso en una
// transacción revertida. Requiere DATABASE_URL con 0056 aplicada.

import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import { AccesoDenegado } from '../acceso/datos.ts'
import type { Principal } from '../session/admission.ts'
import type { DatosDeAcceso } from './portales.ts'
import { accesosDeCompaniaCon, clavePortales, eliminarAccesoCon, guardarAccesoCon, revelarContrasenaCon } from './portales.ts'

const databaseUrl = process.env.DATABASE_URL
if (databaseUrl === undefined || databaseUrl === '') {
  throw new Error('DATABASE_URL no está configurada: los accesos a portales requieren PostgreSQL real.')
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

const quien: Principal = { sub: 'sub-portales', email: 'sub-portales@sintetico.test', displayName: null }
const CLAVE = randomBytes(32)

/** Una compañía (proveedor) y una empresa cliente; quien mira es del equipo (o lo que se pida). */
const sembrar = async (tx: postgres.TransactionSql, rol = 'OPERADOR', estado = 'ACTIVE') => {
  const [compania] = await tx<{ id: string }[]>`insert into party (kind, display_name_cache) values ('ORGANIZATION', 'Aseguradora Sintética') returning id`
  const [cliente] = await tx<{ id: string }[]>`insert into party (kind) values ('ORGANIZATION') returning id`
  const [usuario] = await tx<{ id: string }[]>`
    insert into app_user (email, status, auth_provider, role, display_name)
    values ('sub-portales@sintetico.test', ${estado}, 'google', ${rol}, 'Ana Sintética') returning id`
  if (compania === undefined || cliente === undefined || usuario === undefined) throw new Error('sin semilla')
  await tx`insert into party_role (party_id, role, provider_category) values (${compania.id}, 'PROVEEDOR', 'COMPANIA')`
  await tx`insert into user_credential (user_id, provider, subject) values (${usuario.id}, 'google', 'sub-portales')`
  return { compania: compania.id, cliente: cliente.id, usuario: usuario.id }
}

const datos = (cambios: Partial<DatosDeAcceso> = {}): DatosDeAcceso => ({
  productor: ' manu ',
  usuario: ' mdelcampo ',
  contrasena: 'S3creta!',
  codigo: ' 01234 ',
  portal: 'productores.sintetica.com.ar',
  ...cambios,
})

describe('accesos a los portales de las compañías', () => {
  it('el equipo suma un acceso, ve y copia la contraseña, y la cambia', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      assert.equal(await guardarAccesoCon(tx, quien, CLAVE, m.compania, '', datos()), 'guardado')

      const { accesos, productores } = await accesosDeCompaniaCon(tx, quien, m.compania)
      assert.equal(accesos.length, 1)
      const acceso = accesos[0]
      assert.ok(acceso !== undefined)
      assert.deepEqual(
        [acceso.producer, acceso.username, acceso.producerCode, acceso.portalUrl, acceso.hasPassword, acceso.passwordChangedBy],
        ['Manuel del Campo', 'mdelcampo', '01234', 'https://productores.sintetica.com.ar/', true, 'Ana Sintética'],
      )
      assert.ok(acceso.passwordChangedAt instanceof Date)
      assert.ok(productores.includes('Manuel del Campo'), 'sugiere a los productores ya cargados')

      // En la base sólo hay texto cifrado.
      const [guardada] = await tx<{ cipher: Buffer }[]>`select password_cipher as cipher from portal_access where id = ${acceso.id}`
      assert.ok(guardada !== undefined)
      assert.equal(guardada.cipher.includes(Buffer.from('S3creta!')), false)

      assert.deepEqual(await revelarContrasenaCon(tx, quien, CLAVE, m.compania, acceso.id), { ok: true, contrasena: 'S3creta!' })
      const auditoria = await tx<{ actor: string; accion: string }[]>`
        select actor_user_id as actor, action as accion from audit_event
        where object_type = 'portal_access' and object_id = ${acceso.id}`
      assert.deepEqual([...auditoria], [{ actor: m.usuario, accion: 'portal_access.reveal' }])

      // Sin contraseña nueva queda la que estaba; con una nueva, la reemplaza.
      assert.equal(await guardarAccesoCon(tx, quien, CLAVE, m.compania, acceso.id, datos({ contrasena: '', codigo: '' })), 'guardado')
      assert.deepEqual(await revelarContrasenaCon(tx, quien, CLAVE, m.compania, acceso.id), { ok: true, contrasena: 'S3creta!' })
      assert.equal((await accesosDeCompaniaCon(tx, quien, m.compania)).accesos[0]?.producerCode, null)
      assert.equal(await guardarAccesoCon(tx, quien, CLAVE, m.compania, acceso.id, datos({ contrasena: 'Otra-2027' })), 'guardado')
      assert.deepEqual(await revelarContrasenaCon(tx, quien, CLAVE, m.compania, acceso.id), { ok: true, contrasena: 'Otra-2027' })
    })
  })

  it('sin PORTALES_KEY guarda el usuario pero no contraseñas', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      assert.equal(await guardarAccesoCon(tx, quien, null, m.compania, '', datos()), 'sin-clave')
      assert.equal(await guardarAccesoCon(tx, quien, null, m.compania, '', datos({ contrasena: '' })), 'guardado')
      const [acceso] = (await accesosDeCompaniaCon(tx, quien, m.compania)).accesos
      assert.ok(acceso !== undefined)
      assert.deepEqual([acceso.hasPassword, acceso.passwordChangedAt], [false, null])
      assert.deepEqual(await revelarContrasenaCon(tx, quien, null, m.compania, acceso.id), { ok: false, motivo: 'sin-clave' })
      assert.deepEqual(await revelarContrasenaCon(tx, quien, CLAVE, m.compania, acceso.id), { ok: false, motivo: 'inexistente' })
    })
  })

  it('con otra clave la contraseña no se puede leer', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      assert.equal(await guardarAccesoCon(tx, quien, CLAVE, m.compania, '', datos()), 'guardado')
      const id = (await accesosDeCompaniaCon(tx, quien, m.compania)).accesos[0]?.id ?? ''
      assert.deepEqual(await revelarContrasenaCon(tx, quien, randomBytes(32), m.compania, id), { ok: false, motivo: 'ilegible' })
    })
  })

  it('valida los datos, no toca el acceso de otra compañía y sólo suma accesos a un proveedor', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      assert.equal(await guardarAccesoCon(tx, quien, CLAVE, m.compania, '', datos({ productor: '  ' })), 'productor')
      assert.equal(await guardarAccesoCon(tx, quien, CLAVE, m.compania, '', datos({ usuario: '' })), 'usuario')
      assert.equal(await guardarAccesoCon(tx, quien, CLAVE, m.compania, '', datos({ portal: 'no es una dirección' })), 'portal')
      assert.equal(await guardarAccesoCon(tx, quien, CLAVE, m.compania, '', datos({ portal: 'ftp://sintetica.com.ar' })), 'portal')
      assert.equal(await guardarAccesoCon(tx, quien, CLAVE, m.compania, '', datos({ codigo: 'x'.repeat(61) })), 'codigo')
      assert.equal(await guardarAccesoCon(tx, quien, CLAVE, m.compania, '', datos({ contrasena: 'x'.repeat(201) })), 'contrasena')
      assert.equal(await guardarAccesoCon(tx, quien, CLAVE, m.cliente, '', datos()), 'inexistente', 'el cliente no es proveedor')

      assert.equal(await guardarAccesoCon(tx, quien, CLAVE, m.compania, '', datos({ portal: '' })), 'guardado')
      const [acceso] = (await accesosDeCompaniaCon(tx, quien, m.compania)).accesos
      assert.ok(acceso !== undefined)
      assert.equal(acceso.portalUrl, null)
      assert.equal(await guardarAccesoCon(tx, quien, CLAVE, m.cliente, acceso.id, datos()), 'inexistente')
      assert.deepEqual(await revelarContrasenaCon(tx, quien, CLAVE, m.cliente, acceso.id), { ok: false, motivo: 'inexistente' })
      assert.equal(await eliminarAccesoCon(tx, quien, m.cliente, acceso.id), 'inexistente')
      assert.equal((await accesosDeCompaniaCon(tx, quien, m.compania)).accesos.length, 1)
    })
  })

  it('eliminar lo borra para siempre y queda registrado', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      assert.equal(await guardarAccesoCon(tx, quien, CLAVE, m.compania, '', datos()), 'guardado')
      assert.equal(await guardarAccesoCon(tx, quien, CLAVE, m.compania, '', datos({ productor: 'Victoria', usuario: 'vgonzalez' })), 'guardado')
      const [primero, segundo] = (await accesosDeCompaniaCon(tx, quien, m.compania)).accesos
      assert.ok(primero !== undefined && segundo !== undefined)
      assert.equal(await eliminarAccesoCon(tx, quien, m.compania, primero.id), 'guardado')
      assert.equal(await eliminarAccesoCon(tx, quien, m.compania, primero.id), 'inexistente')
      const [borrado] = await tx<{ n: number }[]>`
        select count(*)::int as n from audit_event where action = 'portal_access.delete' and object_id = ${primero.id}`
      assert.equal(borrado?.n, 1)
      assert.deepEqual(
        (await accesosDeCompaniaCon(tx, quien, m.compania)).accesos.map((a) => a.id),
        [segundo.id],
      )
    })
  })

  it('quien no es del equipo no ve ni escribe accesos', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx, 'OPERADOR', 'INACTIVE')
      await assert.rejects(accesosDeCompaniaCon(tx, quien, m.compania), AccesoDenegado)
      await assert.rejects(guardarAccesoCon(tx, quien, CLAVE, m.compania, '', datos()), AccesoDenegado)
    })
  })

  it('un usuario del portal de clientes no ve las contraseñas ni puede cargarlas', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      assert.equal(await guardarAccesoCon(tx, quien, CLAVE, m.compania, '', datos()), 'guardado')
      const id = (await accesosDeCompaniaCon(tx, quien, m.compania)).accesos[0]?.id ?? ''
      await tx`update app_user set role = 'CLIENTE' where id = ${m.usuario}`
      assert.equal((await accesosDeCompaniaCon(tx, quien, m.compania)).accesos.length, 0)
      assert.deepEqual(await revelarContrasenaCon(tx, quien, CLAVE, m.compania, id), { ok: false, motivo: 'inexistente' })
      assert.equal(await guardarAccesoCon(tx, quien, CLAVE, m.compania, id, datos()), 'inexistente')
      assert.equal(await eliminarAccesoCon(tx, quien, m.compania, id), 'inexistente')
    })
  })
})

describe('PORTALES_KEY', () => {
  it('sin valor no hay clave; con 32 bytes en base64 sí; con otro largo es un error de configuración', () => {
    assert.equal(clavePortales({}), null)
    assert.equal(clavePortales({ PORTALES_KEY: '  ' }), null)
    assert.equal(clavePortales({ PORTALES_KEY: CLAVE.toString('base64') })?.length, 32)
    assert.throws(() => clavePortales({ PORTALES_KEY: randomBytes(16).toString('base64') }), /PORTALES_KEY tiene que ser de 32 bytes/)
  })
})
