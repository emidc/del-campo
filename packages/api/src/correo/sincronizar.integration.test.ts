// T-0073 — La sincronización del correo contra Postgres real, con una casilla de Gmail de
// mentira y datos sintéticos. Cada caso corre en una transacción revertida. Requiere
// DATABASE_URL con 0042 aplicada.

import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import { conDatos } from '../acceso/datos.ts'
import type { Principal } from '../session/admission.ts'
import { cifrar } from './cifrado.ts'
import { PermisoRevocado } from './gmail.ts'
import { casillasActivas, sincronizarCasilla, sincronizarTodas, type Dependencias } from './sincronizar.ts'
import { AlmacenDePrueba, GmailDePrueba } from './testing.ts'

const databaseUrl = process.env.DATABASE_URL
if (databaseUrl === undefined || databaseUrl === '') {
  throw new Error('DATABASE_URL no está configurada: T-0073 requiere PostgreSQL real.')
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

const CLAVE = randomBytes(32)
const ETIQUETA = 'Label_7'

interface Mundo {
  readonly bodega: string
  readonly vgv: string
  readonly jgv: string
}

const usuario = async (tx: postgres.TransactionSql, email: string, rol = 'OPERADOR'): Promise<string> => {
  const [fila] = await tx<{ id: string }[]>`
    insert into app_user (email, status, auth_provider, role) values (${email}, 'ACTIVE', 'google', ${rol}) returning id`
  if (fila === undefined) throw new Error('sin usuario')
  await tx`insert into user_credential (user_id, provider, subject) values (${fila.id}, 'google', ${`sub-${email}`})`
  return fila.id
}

const empresa = async (tx: postgres.TransactionSql, nombre: string): Promise<string> => {
  const [fila] = await tx<{ id: string }[]>`insert into party (kind) values ('ORGANIZATION') returning id`
  if (fila === undefined) throw new Error('sin empresa')
  await tx`insert into organization_profile (party_id, legal_name) values (${fila.id}, ${nombre})`
  return fila.id
}

const contacto = async (tx: postgres.TransactionSql, email: string, de: string | null): Promise<string> => {
  const [fila] = await tx<{ id: string }[]>`insert into party (kind) values ('PERSON') returning id`
  if (fila === undefined) throw new Error('sin persona')
  await tx`insert into contact_point (party_id, channel, value, normalized_value) values (${fila.id}, 'EMAIL', ${email}, ${email})`
  if (de !== null) await tx`insert into organization_membership (organization_party_id, person_party_id) values (${de}, ${fila.id})`
  return fila.id
}

/**
 * Bodega tiene de contacto a Ana; Luis es contacto de dos empresas; la aseguradora tiene un
 * mail cargado. Victoria y Jimena son del equipo y tienen su Gmail conectado.
 */
const sembrar = async (tx: postgres.TransactionSql): Promise<Mundo> => {
  const bodega = await empresa(tx, 'Bodega Sintética SA')
  await contacto(tx, 'Ana@Bodega.test', bodega)
  const otra = await empresa(tx, 'Otra Sintética SA')
  const tercera = await empresa(tx, 'Tercera Sintética SA')
  const luis = await contacto(tx, 'luis@estudio.test', otra)
  await tx`insert into organization_membership (organization_party_id, person_party_id) values (${tercera}, ${luis})`
  const aseguradora = await empresa(tx, 'Aseguradora Sintética')
  await tx`insert into insurer (organization_party_id, canonical_name) values (${aseguradora}, 'Aseguradora Sintética')`
  await tx`insert into contact_point (party_id, channel, value, normalized_value) values (${aseguradora}, 'EMAIL', 'siniestros@aseguradora.test', 'siniestros@aseguradora.test')`

  const vgv = await usuario(tx, 'vgv@delcamposeguros.com')
  const jgv = await usuario(tx, 'jgv@delcamposeguros.com')
  for (const [id, email] of [
    [vgv, 'vgv@delcamposeguros.com'],
    [jgv, 'jgv@delcamposeguros.com'],
  ] as const) {
    await tx`
      insert into communication.mailbox (user_id, email_address, refresh_token, label_id, history_id, status, last_sync_at)
      values (${id}, ${email}, ${cifrar(`rt-${email}`, CLAVE)}, ${ETIQUETA}, '1000', 'ACTIVE', now())`
  }
  return { bodega, vgv, jgv }
}

const dependencias = (tx: postgres.TransactionSql, casillas: Record<string, GmailDePrueba>, almacen = new AlmacenDePrueba()): Dependencias => ({
  sql: tx,
  clave: CLAVE,
  almacen,
  tokenDeAcceso: (permiso) => {
    const email = permiso.replace(/^rt-/, '')
    if (casillas[email] === undefined) return Promise.reject(new PermisoRevocado())
    return Promise.resolve(`at-${email}`)
  },
  gmail: (token) => {
    const casilla = casillas[token.replace(/^at-/, '')]
    if (casilla === undefined) throw new Error('sin casilla')
    return casilla
  },
})

const casillaDe = async (tx: postgres.TransactionSql, email: string) => {
  const casilla = (await casillasActivas(tx)).find((c) => c.emailAddress === email)
  if (casilla === undefined) throw new Error(`sin casilla ${email}`)
  return casilla
}

const hilos = (tx: postgres.TransactionSql) =>
  tx<{ id: string; subject: string; partyId: string | null; linkedAt: Date | null; correos: number; fuentes: number }[]>`
    select t.id, t.subject, t.party_id as "partyId", t.linked_at as "linkedAt",
           (select count(*)::int from communication.email_message m where m.email_thread_id = t.id) as correos,
           (select count(*)::int from communication.email_thread_source s where s.email_thread_id = t.id) as fuentes
    from communication.email_thread t order by t.created_at, t.id`

describe('sincronización del correo (T-0073)', () => {
  it('guarda entero el hilo marcado, con sus adjuntos, y lo vincula al cliente del remitente', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const gmail = new GmailDePrueba('vgv@delcamposeguros.com')
      gmail.agregar(
        { id: 'g1', threadId: 'h1', messageId: '<1@bodega.test>', from: 'Ana <ana@bodega.test>', subject: 'Siniestro granizo', labelIds: ['INBOX', ETIQUETA], adjuntos: [{ id: 'a1', nombre: 'fotos.pdf', tipo: 'application/pdf', contenido: 'PDF-1' }] },
        { id: 'g2', threadId: 'h1', messageId: '<2@delcamposeguros.com>', from: 'Victoria <vgv@delcamposeguros.com>', to: 'ana@bodega.test', subject: 'RE: Siniestro granizo', date: 'Mon, 7 Dec 2026 11:00:00 -0300', labelIds: ['SENT', ETIQUETA] },
        { id: 'g3', threadId: 'h1', messageId: '<3@delcamposeguros.com>', from: 'vgv@delcamposeguros.com', subject: 'borrador', labelIds: ['DRAFT'] },
        { id: 'g9', threadId: 'h9', messageId: '<9@personal.test>', from: 'familia@personal.test', subject: 'Personal' },
      )
      gmail.marcar('h1', ETIQUETA)
      gmail.historyId = '1010'
      const almacen = new AlmacenDePrueba()

      const resultado = await sincronizarCasilla(dependencias(tx, { 'vgv@delcamposeguros.com': gmail }, almacen), await casillaDe(tx, 'vgv@delcamposeguros.com'))
      assert.deepEqual(resultado, { estado: 'ok', hilos: 1, correos: 2 })

      const [hilo, ...resto] = await hilos(tx)
      assert.ok(hilo)
      assert.equal(resto.length, 0, 'el correo personal no marcado no se guarda')
      assert.equal(hilo.subject, 'Siniestro granizo')
      assert.equal(hilo.partyId, m.bodega)
      assert.notEqual(hilo.linkedAt, null)
      assert.equal(hilo.correos, 2, 'el borrador no se guarda')

      const [adjunto] = await tx<{ filename: string; storageKey: string; size: number }[]>`
        select filename, storage_key as "storageKey", size_bytes as size from communication.email_attachment`
      assert.ok(adjunto)
      assert.equal(adjunto.filename, 'fotos.pdf')
      assert.equal(adjunto.size, 5)
      assert.deepEqual([...almacen.guardados.keys()], [adjunto.storageKey])
      assert.equal(almacen.guardados.get(adjunto.storageKey)?.toString(), 'PDF-1')

      const [fuente] = await tx<{ marcadoPor: string }[]>`select marked_by_user_id as "marcadoPor" from communication.email_thread_source`
      assert.equal(fuente?.marcadoPor, m.vgv)
      const [casilla] = await tx<{ historyId: string; lastError: string | null }[]>`
        select history_id as "historyId", last_error as "lastError" from communication.mailbox where user_id = ${m.vgv}`
      assert.deepEqual(casilla, { historyId: '1010', lastError: null })
    })
  })

  it('un correo que está en dos casillas se guarda una vez, con las dos marcas', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const correo = { messageId: '<g@bodega.test>', from: 'ana@bodega.test', to: 'gestion@delcampobroker.com', subject: 'Endoso', labelIds: ['INBOX', ETIQUETA] }
      const victoria = new GmailDePrueba('vgv@delcamposeguros.com')
      victoria.agregar({ ...correo, id: 'v1', threadId: 'hv' })
      victoria.marcar('hv', ETIQUETA)
      const jimena = new GmailDePrueba('jgv@delcamposeguros.com')
      jimena.agregar({ ...correo, id: 'j1', threadId: 'hj' })
      jimena.marcar('hj', ETIQUETA)

      const deps = dependencias(tx, { 'vgv@delcamposeguros.com': victoria, 'jgv@delcamposeguros.com': jimena })
      const resultados = await sincronizarTodas(deps)
      assert.equal(resultados.length, 2)
      // En el mismo minuto, otro pedido no las vuelve a copiar.
      assert.deepEqual(await sincronizarTodas(deps), [])
      const [hilo, ...resto] = await hilos(tx)
      assert.ok(hilo)
      assert.equal(resto.length, 0)
      assert.equal(hilo.correos, 1)
      assert.equal(hilo.fuentes, 2)
      const marcas = await tx<{ id: string }[]>`select marked_by_user_id as id from communication.email_thread_source order by marked_by_user_id`
      assert.deepEqual(marcas.map((r) => r.id).sort(), [m.vgv, m.jgv].sort())
    })
  })

  it('las casillas que no entraron en el tiempo quedan libres para el próximo pedido', async () => {
    await descartable(async (tx) => {
      await sembrar(tx)
      assert.deepEqual(await sincronizarTodas(dependencias(tx, {}), 0), [])
      const [reclamadas] = await tx<{ n: number }[]>`select count(*)::int as n from communication.mailbox where sync_claimed_at is not null`
      assert.equal(reclamadas?.n, 0)
    })
  })

  it('suma solos los correos nuevos de un hilo ya guardado, sin volver a marcar', async () => {
    await descartable(async (tx) => {
      await sembrar(tx)
      const gmail = new GmailDePrueba('vgv@delcamposeguros.com')
      gmail.agregar({ id: 'g1', threadId: 'h1', messageId: '<1@bodega.test>', from: 'ana@bodega.test', labelIds: ['INBOX', ETIQUETA] })
      gmail.marcar('h1', ETIQUETA)
      const deps = dependencias(tx, { 'vgv@delcamposeguros.com': gmail })
      await sincronizarCasilla(deps, await casillaDe(tx, 'vgv@delcamposeguros.com'))

      // Llega la respuesta, sin etiqueta, y un correo a otro hilo que nadie marcó.
      gmail.historialActual = []
      gmail.agregar(
        { id: 'g2', threadId: 'h1', messageId: '<2@bodega.test>', from: 'ana@bodega.test', subject: 'RE: Consulta' },
        { id: 'g5', threadId: 'h5', messageId: '<5@x.test>', from: 'otro@x.test' },
      )
      gmail.llego('h1', 'g2')
      gmail.llego('h5', 'g5')
      gmail.historyId = '1020'
      const resultado = await sincronizarCasilla(deps, await casillaDe(tx, 'vgv@delcamposeguros.com'))
      assert.deepEqual(resultado, { estado: 'ok', hilos: 1, correos: 1 })
      const todos = await hilos(tx)
      assert.equal(todos.length, 1)
      assert.equal(todos[0]?.correos, 2)

      // Repetir la corrida no duplica nada.
      await sincronizarCasilla(deps, await casillaDe(tx, 'vgv@delcamposeguros.com'))
      assert.equal((await hilos(tx))[0]?.correos, 2)
    })
  })

  it('deja «Por vincular» lo que no lleva a un solo cliente', async () => {
    await descartable(async (tx) => {
      await sembrar(tx)
      const gmail = new GmailDePrueba('vgv@delcamposeguros.com')
      gmail.agregar(
        // Desconocido.
        { id: 'g1', threadId: 'h1', messageId: '<1@x.test>', from: 'nadie@desconocido.test', labelIds: [ETIQUETA] },
        // Contacto de dos empresas.
        { id: 'g2', threadId: 'h2', messageId: '<2@x.test>', from: 'luis@estudio.test', labelIds: [ETIQUETA] },
        // Sólo la aseguradora y el equipo: la aseguradora no es cliente.
        { id: 'g3', threadId: 'h3', messageId: '<3@x.test>', from: 'siniestros@aseguradora.test', to: 'jgv@delcamposeguros.com', labelIds: [ETIQUETA] },
      )
      for (const h of ['h1', 'h2', 'h3']) gmail.marcar(h, ETIQUETA)
      await sincronizarCasilla(dependencias(tx, { 'vgv@delcamposeguros.com': gmail }), await casillaDe(tx, 'vgv@delcamposeguros.com'))
      const todos = await hilos(tx)
      assert.equal(todos.length, 3)
      assert.deepEqual(todos.map((h) => h.partyId), [null, null, null])
    })
  })

  it('si Google revocó el permiso, lo borra y pide reconectar', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const resultado = await sincronizarCasilla(dependencias(tx, {}), await casillaDe(tx, 'vgv@delcamposeguros.com'))
      assert.deepEqual(resultado, { estado: 'reconectar' })
      const [casilla] = await tx<{ status: string; token: Buffer | null }[]>`
        select status, refresh_token as token from communication.mailbox where user_id = ${m.vgv}`
      assert.deepEqual(casilla, { status: 'RECONNECT', token: null })
      assert.equal((await casillasActivas(tx)).some((c) => c.emailAddress === 'vgv@delcamposeguros.com'), false)
    })
  })

  it('al conectar trae lo que ya tenía la etiqueta, y si se pierde el historial vuelve a revisar', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await tx`update communication.mailbox set last_sync_at = null where user_id = ${m.vgv}`
      const gmail = new GmailDePrueba('vgv@delcamposeguros.com')
      gmail.agregar({ id: 'g1', threadId: 'h1', messageId: '<1@bodega.test>', from: 'ana@bodega.test', labelIds: [ETIQUETA] })
      const deps = dependencias(tx, { 'vgv@delcamposeguros.com': gmail })
      await sincronizarCasilla(deps, await casillaDe(tx, 'vgv@delcamposeguros.com'))
      assert.equal((await hilos(tx)).length, 1)

      gmail.vencido = true
      gmail.historyId = '5000'
      gmail.agregar({ id: 'g2', threadId: 'h2', messageId: '<2@bodega.test>', from: 'ana@bodega.test', labelIds: [ETIQUETA] })
      const resultado = await sincronizarCasilla(deps, await casillaDe(tx, 'vgv@delcamposeguros.com'))
      assert.deepEqual(resultado, { estado: 'ok', hilos: 1, correos: 1 })
      const [casilla] = await tx<{ historyId: string }[]>`select history_id as "historyId" from communication.mailbox where user_id = ${m.vgv}`
      assert.equal(casilla?.historyId, '5000')
    })
  })

  it('el equipo lee los correos guardados pero no el permiso de Google; un cliente no ve nada', async () => {
    await descartable(async (tx) => {
      await sembrar(tx)
      const gmail = new GmailDePrueba('vgv@delcamposeguros.com')
      gmail.agregar({ id: 'g1', threadId: 'h1', messageId: '<1@bodega.test>', from: 'ana@bodega.test', labelIds: [ETIQUETA] })
      gmail.marcar('h1', ETIQUETA)
      await sincronizarCasilla(dependencias(tx, { 'vgv@delcamposeguros.com': gmail }), await casillaDe(tx, 'vgv@delcamposeguros.com'))

      const equipo: Principal = { sub: 'sub-jgv@delcamposeguros.com', email: 'jgv@delcamposeguros.com', displayName: null }
      const vistos = await conDatos(tx, equipo, (q) => q<{ n: number }[]>`select count(*)::int as n from communication.email_message`)
      assert.equal(vistos[0]?.n, 1)
      await assert.rejects(
        conDatos(tx, equipo, (q) => q`select refresh_token from communication.mailbox`),
        /permission denied/,
      )

      await usuario(tx, 'cliente@bodega.test', 'CLIENTE')
      const cliente: Principal = { sub: 'sub-cliente@bodega.test', email: 'cliente@bodega.test', displayName: null }
      const delCliente = await conDatos(tx, cliente, (q) => q<{ n: number }[]>`select count(*)::int as n from communication.email_message`)
      assert.equal(delCliente[0]?.n, 0)
    })
  })
})
