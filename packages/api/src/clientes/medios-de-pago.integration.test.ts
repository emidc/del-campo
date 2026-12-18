// Medios de pago de un cliente: por `conDatos`, como `broker_app`, con RLS decidiendo. Contra
// Postgres real, con datos sintéticos (números de prueba de las redes y CBU inventados) y cada
// caso en una transacción revertida. Requiere DATABASE_URL con 0057 aplicada.

import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, describe, it } from 'node:test'

import { datosBancariosEn } from '@del-campo/identidad'
import postgres from 'postgres'

import { AccesoDenegado } from '../acceso/datos.ts'
import type { Principal } from '../session/admission.ts'
import type { DatosDeMedioDePago } from './medios-de-pago.ts'
import { claveMediosDePago, eliminarMedioDePagoCon, guardarMedioDePagoCon, mediosDePagoCon, revelarNumeroCon } from './medios-de-pago.ts'

const databaseUrl = process.env.DATABASE_URL
if (databaseUrl === undefined || databaseUrl === '') {
  throw new Error('DATABASE_URL no está configurada: los medios de pago requieren PostgreSQL real.')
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

const quien: Principal = { sub: 'sub-medios', email: 'sub-medios@sintetico.test', displayName: null }
const CLAVE = randomBytes(32)

/** Dos clientes inventados; quien mira es del equipo (o lo que se pida). */
const sembrar = async (tx: postgres.TransactionSql, rol = 'OPERADOR', estado = 'ACTIVE') => {
  const [cliente] = await tx<{ id: string }[]>`insert into party (kind, display_name_cache) values ('PERSON', 'Cliente Sintético') returning id`
  const [otro] = await tx<{ id: string }[]>`insert into party (kind) values ('ORGANIZATION') returning id`
  const [usuario] = await tx<{ id: string }[]>`
    insert into app_user (email, status, auth_provider, role, display_name)
    values ('sub-medios@sintetico.test', ${estado}, 'google', ${rol}, 'Ana Sintética') returning id`
  if (cliente === undefined || otro === undefined || usuario === undefined) throw new Error('sin semilla')
  await tx`insert into user_credential (user_id, provider, subject) values (${usuario.id}, 'google', 'sub-medios')`
  return { cliente: cliente.id, otro: otro.id, usuario: usuario.id }
}

const VISA = '4111111111111111'
/** Un CBU inventado del Banco Galicia (007) con sus dígitos verificadores bien. */
const CBU = '0070999000000123456784'

const tarjeta = (cambios: Partial<DatosDeMedioDePago> = {}): DatosDeMedioDePago => ({
  tipo: 'CREDITO',
  numero: '4111 1111 1111 1111',
  marca: '',
  titular: 'Ana Sintética',
  vencimiento: '08/29',
  banco: 'Banco Galicia',
  ...cambios,
})

const debito = (cambios: Partial<DatosDeMedioDePago> = {}): DatosDeMedioDePago => ({
  tipo: 'DEBITO',
  numero: CBU,
  marca: '',
  titular: '',
  vencimiento: '',
  banco: '',
  ...cambios,
})

describe('medios de pago de un cliente', () => {
  it('el equipo suma una tarjeta, ve su número entero y lo cambia', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      assert.equal(await guardarMedioDePagoCon(tx, quien, CLAVE, m.cliente, '', tarjeta()), 'guardado')

      const [medio] = await mediosDePagoCon(tx, quien, m.cliente)
      assert.ok(medio !== undefined)
      assert.deepEqual(
        [medio.kind, medio.cardBrand, medio.holderName, medio.cardExpiry, medio.bank, medio.last4, medio.updatedBy],
        ['CREDITO', 'VISA', 'Ana Sintética', '2029-08-01', 'Banco Galicia', '1111', 'Ana Sintética'],
      )

      // En la base sólo hay texto cifrado y los cuatro últimos.
      const [guardado] = await tx<{ cipher: Buffer }[]>`select number_cipher as cipher from party_payment_method where id = ${medio.id}`
      assert.ok(guardado !== undefined)
      assert.equal(guardado.cipher.includes(Buffer.from(VISA)), false)

      assert.deepEqual(await revelarNumeroCon(tx, quien, CLAVE, m.cliente, medio.id), { ok: true, numero: VISA })
      const auditoria = await tx<{ actor: string; accion: string }[]>`
        select actor_user_id as actor, action as accion from audit_event
        where object_type = 'party_payment_method' and object_id = ${medio.id}`
      assert.deepEqual([...auditoria], [{ actor: m.usuario, accion: 'payment_method.reveal' }])

      // Sin número nuevo queda el que estaba; con uno nuevo, lo reemplaza con su marca.
      assert.equal(await guardarMedioDePagoCon(tx, quien, CLAVE, m.cliente, medio.id, tarjeta({ numero: '', vencimiento: '09/30' })), 'guardado')
      assert.deepEqual(await revelarNumeroCon(tx, quien, CLAVE, m.cliente, medio.id), { ok: true, numero: VISA })
      assert.equal((await mediosDePagoCon(tx, quien, m.cliente))[0]?.cardExpiry, '2030-09-01')
      assert.equal(await guardarMedioDePagoCon(tx, quien, CLAVE, m.cliente, medio.id, tarjeta({ numero: '5555 5555 5555 4444' })), 'guardado')
      const [cambiado] = await mediosDePagoCon(tx, quien, m.cliente)
      assert.deepEqual([cambiado?.cardBrand, cambiado?.last4], ['MASTERCARD', '4444'])
    })
  })

  it('un débito toma el banco del CBU, y su tipo no cambia al editarlo', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      assert.equal(await guardarMedioDePagoCon(tx, quien, CLAVE, m.cliente, '', debito()), 'guardado')
      const [medio] = await mediosDePagoCon(tx, quien, m.cliente)
      assert.ok(medio !== undefined)
      assert.deepEqual(
        [medio.kind, medio.cardBrand, medio.holderName, medio.cardExpiry, medio.bank, medio.last4],
        ['DEBITO', null, null, null, 'Banco Galicia', '6784'],
      )
      assert.deepEqual(await revelarNumeroCon(tx, quien, CLAVE, m.cliente, medio.id), { ok: true, numero: CBU })
      // Aunque llegue como crédito, se edita como débito.
      assert.equal(await guardarMedioDePagoCon(tx, quien, CLAVE, m.cliente, medio.id, tarjeta({ numero: '', banco: 'Galicia Más' })), 'guardado')
      const [editado] = await mediosDePagoCon(tx, quien, m.cliente)
      assert.deepEqual([editado?.kind, editado?.bank, editado?.cardBrand], ['DEBITO', 'Galicia Más', null])
    })
  })

  it('sin MEDIOS_DE_PAGO_KEY no guarda números, y con otra clave no se pueden leer', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      assert.equal(await guardarMedioDePagoCon(tx, quien, null, m.cliente, '', tarjeta()), 'sin-clave')
      assert.equal((await mediosDePagoCon(tx, quien, m.cliente)).length, 0)
      assert.equal(await guardarMedioDePagoCon(tx, quien, CLAVE, m.cliente, '', tarjeta()), 'guardado')
      const id = (await mediosDePagoCon(tx, quien, m.cliente))[0]?.id ?? ''
      assert.equal(await guardarMedioDePagoCon(tx, quien, null, m.cliente, id, tarjeta({ numero: '' })), 'guardado', 'sin número nuevo se edita igual')
      assert.deepEqual(await revelarNumeroCon(tx, quien, null, m.cliente, id), { ok: false, motivo: 'sin-clave' })
      assert.deepEqual(await revelarNumeroCon(tx, quien, randomBytes(32), m.cliente, id), { ok: false, motivo: 'ilegible' })
    })
  })

  it('valida los datos y no toca el medio de pago de otro cliente', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      assert.equal(await guardarMedioDePagoCon(tx, quien, CLAVE, m.cliente, '', tarjeta({ numero: '4111 1111 1111 1112' })), 'numero')
      assert.equal(await guardarMedioDePagoCon(tx, quien, CLAVE, m.cliente, '', tarjeta({ titular: ' ' })), 'titular')
      assert.equal(await guardarMedioDePagoCon(tx, quien, CLAVE, m.cliente, '', tarjeta({ vencimiento: '2029' })), 'vencimiento')
      assert.equal(await guardarMedioDePagoCon(tx, quien, CLAVE, m.cliente, '', debito({ numero: `${CBU.slice(0, 21)}0` })), 'cbu')
      assert.equal(await guardarMedioDePagoCon(tx, quien, CLAVE, '00000000-0000-4000-8000-000000000000', '', tarjeta()), 'inexistente')

      assert.equal(await guardarMedioDePagoCon(tx, quien, CLAVE, m.cliente, '', tarjeta()), 'guardado')
      const id = (await mediosDePagoCon(tx, quien, m.cliente))[0]?.id ?? ''
      assert.equal(await guardarMedioDePagoCon(tx, quien, CLAVE, m.otro, id, tarjeta()), 'inexistente')
      assert.deepEqual(await revelarNumeroCon(tx, quien, CLAVE, m.otro, id), { ok: false, motivo: 'inexistente' })
      assert.equal(await eliminarMedioDePagoCon(tx, quien, m.otro, id), 'inexistente')
      assert.equal((await mediosDePagoCon(tx, quien, m.cliente)).length, 1)
    })
  })

  it('eliminar lo borra para siempre y queda registrado, sin datos bancarios en la auditoría', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      assert.equal(await guardarMedioDePagoCon(tx, quien, CLAVE, m.cliente, '', tarjeta()), 'guardado')
      assert.equal(await guardarMedioDePagoCon(tx, quien, CLAVE, m.cliente, '', debito()), 'guardado')
      const [primero, segundo] = await mediosDePagoCon(tx, quien, m.cliente)
      assert.ok(primero !== undefined && segundo !== undefined)
      await revelarNumeroCon(tx, quien, CLAVE, m.cliente, segundo.id)
      assert.equal(await eliminarMedioDePagoCon(tx, quien, m.cliente, primero.id), 'guardado')
      assert.equal(await eliminarMedioDePagoCon(tx, quien, m.cliente, primero.id), 'inexistente')
      assert.deepEqual(
        (await mediosDePagoCon(tx, quien, m.cliente)).map((p) => p.id),
        [segundo.id],
      )
      const auditoria = await tx<{ fila: string }[]>`
        select row_to_json(a)::text as fila from audit_event a where object_type = 'party_payment_method' order by occurred_at`
      assert.equal(auditoria.length, 2)
      assert.deepEqual(auditoria.flatMap((a) => datosBancariosEn(a.fila)), [])
    })
  })

  it('quien no es del equipo no ve ni escribe medios de pago', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx, 'OPERADOR', 'INACTIVE')
      await assert.rejects(mediosDePagoCon(tx, quien, m.cliente), AccesoDenegado)
      await assert.rejects(guardarMedioDePagoCon(tx, quien, CLAVE, m.cliente, '', tarjeta()), AccesoDenegado)
    })
  })

  it('un usuario del portal de clientes no ve los medios de pago ni puede cargarlos', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      assert.equal(await guardarMedioDePagoCon(tx, quien, CLAVE, m.cliente, '', tarjeta()), 'guardado')
      const id = (await mediosDePagoCon(tx, quien, m.cliente))[0]?.id ?? ''
      await tx`update app_user set role = 'CLIENTE' where id = ${m.usuario}`
      assert.equal((await mediosDePagoCon(tx, quien, m.cliente)).length, 0)
      assert.deepEqual(await revelarNumeroCon(tx, quien, CLAVE, m.cliente, id), { ok: false, motivo: 'inexistente' })
      assert.equal(await guardarMedioDePagoCon(tx, quien, CLAVE, m.cliente, id, tarjeta()), 'inexistente')
      assert.equal(await eliminarMedioDePagoCon(tx, quien, m.cliente, id), 'inexistente')
    })
  })
})

describe('MEDIOS_DE_PAGO_KEY', () => {
  it('sin valor no hay clave; con 32 bytes en base64 sí; con otro largo es un error de configuración', () => {
    assert.equal(claveMediosDePago({}), null)
    assert.equal(claveMediosDePago({ MEDIOS_DE_PAGO_KEY: '  ' }), null)
    assert.equal(claveMediosDePago({ MEDIOS_DE_PAGO_KEY: CLAVE.toString('base64') })?.length, 32)
    assert.throws(() => claveMediosDePago({ MEDIOS_DE_PAGO_KEY: randomBytes(16).toString('base64') }), /MEDIOS_DE_PAGO_KEY tiene que ser de 32 bytes/)
  })
})
