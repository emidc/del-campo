// T-0073 — Los correos guardados en la ficha, por tema, contra Postgres real y con datos
// sintéticos. Los hilos entran por la sincronización, con una casilla de Gmail de mentira.
// Cada caso corre en una transacción revertida. Requiere DATABASE_URL con 0043 aplicada.

import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import { conDatos } from '../acceso/datos.ts'
import type { Principal } from '../session/admission.ts'
import { cifrar } from './cifrado.ts'
import { casillasActivas, sincronizarCasilla, type Dependencias } from './sincronizar.ts'
import { agruparHiloCon, hiloCon, porVincularCon, quitarHiloCon, renombrarHiloCon, sumarHiloAGestionCon, temasDeClienteCon, vincularHiloCon, correosDeGestionCon } from './temas.ts'
import { GmailDePrueba } from './testing.ts'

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
const VGV = 'vgv@delcamposeguros.com'
const equipo: Principal = { sub: `sub-${VGV}`, email: VGV, displayName: null }

interface Mundo {
  readonly bodega: string
  readonly otra: string
  readonly vgv: string
  readonly endoso: string
  readonly deOtra: string
}

const id = (filas: readonly { id: string }[]): string => {
  const [fila] = filas
  if (fila === undefined) throw new Error('sin fila')
  return fila.id
}

const empresa = async (tx: postgres.TransactionSql, nombre: string, email: string): Promise<string> => {
  const parte = id(await tx<{ id: string }[]>`insert into party (kind) values ('ORGANIZATION') returning id`)
  await tx`insert into organization_profile (party_id, legal_name) values (${parte}, ${nombre})`
  await tx`insert into contact_point (party_id, channel, value, normalized_value) values (${parte}, 'EMAIL', ${email}, ${email})`
  return parte
}

/** Bodega y Otra son clientes; Victoria es del equipo, con su Gmail recién conectado. */
const sembrar = async (tx: postgres.TransactionSql): Promise<Mundo> => {
  const bodega = await empresa(tx, 'Bodega Sintética SA', 'ana@bodega.test')
  const otra = await empresa(tx, 'Otra Sintética SA', 'luis@otra.test')
  const vgv = id(await tx<{ id: string }[]>`
    insert into app_user (email, status, auth_provider, role) values (${VGV}, 'ACTIVE', 'google', 'OPERADOR') returning id`)
  await tx`insert into user_credential (user_id, provider, subject) values (${vgv}, 'google', ${`sub-${VGV}`})`
  await tx`
    insert into communication.mailbox (user_id, email_address, refresh_token, label_id, history_id, status, last_sync_at)
    values (${vgv}, ${VGV}, ${cifrar(`rt-${VGV}`, CLAVE)}, ${ETIQUETA}, '1000', 'ACTIVE', null)`
  const gestion = async (parte: string, titulo: string) =>
    id(await tx<{ id: string }[]>`
      insert into service_case (kind, title, party_id, created_by_user_id) values ('ENDOSO', ${titulo}, ${parte}, ${vgv}) returning id`)
  return { bodega, otra, vgv, endoso: await gestion(bodega, 'Endoso de flota'), deOtra: await gestion(otra, 'Cotización de otra') }
}

const dependencias = (tx: postgres.TransactionSql, gmail: GmailDePrueba): Dependencias => ({
  sql: tx,
  clave: CLAVE,
  tokenDeAcceso: () => Promise.resolve('at'),
  gmail: () => gmail,
})

/** Copia lo marcado en la casilla de Victoria y devuelve el id de cada hilo, por asunto. */
const copiar = async (tx: postgres.TransactionSql, gmail: GmailDePrueba): Promise<Map<string, string>> => {
  const casilla = (await casillasActivas(tx)).find((c) => c.emailAddress === VGV)
  if (casilla === undefined) throw new Error('sin casilla')
  await sincronizarCasilla(dependencias(tx, gmail), casilla)
  const filas = await tx<{ id: string; subject: string }[]>`select id, subject from communication.email_thread`
  return new Map(filas.map((f) => [f.subject, f.id]))
}

const hilo = (ids: Map<string, string>, asunto: string): string => {
  const valor = ids.get(asunto)
  if (valor === undefined) throw new Error(`sin hilo ${asunto}`)
  return valor
}

describe('correos en la ficha, por tema (T-0073)', () => {
  it('agrupa los hilos de una gestión bajo su título y deja los sueltos con el suyo', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const gmail = new GmailDePrueba(VGV)
      gmail.agregar(
        { id: 'g1', threadId: 'h1', messageId: '<1@bodega.test>', from: 'ana@bodega.test', subject: 'Endoso camión', date: 'Mon, 7 Dec 2026 10:00:00 -0300', labelIds: [ETIQUETA] },
        { id: 'g2', threadId: 'h2', messageId: '<2@delcamposeguros.com>', from: VGV, to: 'ana@bodega.test', subject: 'Endoso: pedido a la compañía', date: 'Tue, 8 Dec 2026 10:00:00 -0300', labelIds: [ETIQUETA] },
        { id: 'g3', threadId: 'h3', messageId: '<3@bodega.test>', from: 'ana@bodega.test', subject: 'Factura de noviembre', date: 'Wed, 9 Dec 2026 10:00:00 -0300', labelIds: [ETIQUETA] },
      )
      const ids = await copiar(tx, gmail)
      assert.equal(await agruparHiloCon(tx, equipo, hilo(ids, 'Endoso camión'), m.endoso), 'guardado')
      assert.equal(await agruparHiloCon(tx, equipo, hilo(ids, 'Endoso: pedido a la compañía'), m.endoso), 'guardado')
      // Una gestión de otro cliente no es un tema de este hilo.
      assert.equal(await agruparHiloCon(tx, equipo, hilo(ids, 'Factura de noviembre'), m.deOtra), 'invalido')

      const temas = await temasDeClienteCon(tx, equipo, m.bodega)
      assert.deepEqual(
        temas.map((t) => [t.tipo, t.titulo, t.hilos, t.correos]),
        [
          ['HILO', 'Factura de noviembre', 1, 1],
          ['GESTION', 'Endoso de flota', 2, 2],
        ],
      )
      assert.deepEqual(temas[1]?.marcadoPor, [m.vgv])

      const deLaGestion = await correosDeGestionCon(tx, equipo, m.endoso)
      assert.deepEqual(
        deLaGestion.correos.map((c) => c.asunto),
        ['Endoso camión', 'Endoso: pedido a la compañía'],
      )
    })
  })

  it('el hilo se lee como conversación, con lo citado aparte, sus adjuntos y quién lo marcó', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const gmail = new GmailDePrueba(VGV)
      gmail.agregar(
        { id: 'g1', threadId: 'h1', messageId: '<1@bodega.test>', from: 'Ana <ana@bodega.test>', subject: 'Siniestro granizo', texto: 'Les mando las fotos.', labelIds: [ETIQUETA], adjuntos: [{ id: 'a1', nombre: 'fotos.pdf', tipo: 'application/pdf', contenido: 'PDF' }] },
        { id: 'g2', threadId: 'h1', messageId: '<2@delcamposeguros.com>', from: VGV, subject: 'RE: Siniestro granizo', date: 'Mon, 7 Dec 2026 11:00:00 -0300', texto: 'Recibidas, gracias.\n\nEl lun, 7 dic 2026 a las 10:00, Ana <ana@bodega.test> escribió:\n> Les mando las fotos.' },
      )
      const ids = await copiar(tx, gmail)
      const leido = await hiloCon(tx, equipo, hilo(ids, 'Siniestro granizo'))
      assert.ok(leido)
      assert.equal(leido.partyId, m.bodega)
      assert.equal(leido.partyName, 'Bodega Sintética SA')
      assert.equal(leido.vinculadoPor, null)
      assert.deepEqual(leido.marcas.map((x) => x.userId), [m.vgv])
      assert.deepEqual(
        leido.correos.map((c) => [c.de.nombre, c.propio, c.citado === null, c.adjuntos.map((a) => a.nombre)]),
        [
          ['Ana', 'Les mando las fotos.', true, ['fotos.pdf']],
          [null, 'Recibidas, gracias.', false, []],
        ],
      )
    })
  })

  it('«Por vincular»: se vincula a un cliente, se renombra y, al cambiar de cliente, sale de la gestión', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const gmail = new GmailDePrueba(VGV)
      gmail.agregar({ id: 'g1', threadId: 'h1', messageId: '<1@desconocido.test>', from: 'Pedro <pedro@desconocido.test>', subject: 'RE: Consulta', labelIds: [ETIQUETA] })
      const ids = await copiar(tx, gmail)
      const id = hilo(ids, 'Consulta')

      assert.deepEqual(
        (await porVincularCon(tx, equipo)).map((h) => [h.titulo, h.remitente, h.correos]),
        [['Consulta', 'Pedro', 1]],
      )
      assert.equal(await agruparHiloCon(tx, equipo, id, m.endoso), 'invalido')
      assert.equal(await vincularHiloCon(tx, equipo, id, m.bodega), 'guardado')
      assert.equal((await porVincularCon(tx, equipo)).length, 0)
      assert.equal(await agruparHiloCon(tx, equipo, id, m.endoso), 'guardado')

      assert.equal(await renombrarHiloCon(tx, equipo, id, '  Consulta   por   la flota '), 'guardado')
      assert.equal((await hiloCon(tx, equipo, id))?.titulo, 'Consulta por la flota')
      assert.equal(await renombrarHiloCon(tx, equipo, id, ''), 'guardado')
      assert.equal((await hiloCon(tx, equipo, id))?.titulo, 'Consulta')

      // Desde la gestión: suma los de su cliente y los que no tenían, nunca los de otro.
      assert.equal(await sumarHiloAGestionCon(tx, equipo, id, m.deOtra), 'invalido')
      await tx`update communication.email_thread set party_id = null, service_case_id = null, linked_by_user_id = null, linked_at = null where id = ${id}`
      assert.equal(await sumarHiloAGestionCon(tx, equipo, id, m.endoso), 'guardado')
      const sumado = await hiloCon(tx, equipo, id)
      assert.deepEqual([sumado?.partyId, sumado?.gestionId, sumado?.vinculadoPor], [m.bodega, m.endoso, m.vgv])

      assert.equal(await vincularHiloCon(tx, equipo, id, m.otra), 'guardado')
      const movido = await hiloCon(tx, equipo, id)
      assert.equal(movido?.partyId, m.otra)
      assert.equal(movido.gestionId, null)
      assert.equal(movido.vinculadoPor, m.vgv)
    })
  })

  it('quitar un hilo borra sus correos y la sincronización no lo vuelve a copiar', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const gmail = new GmailDePrueba(VGV)
      gmail.agregar({ id: 'g1', threadId: 'h1', messageId: '<1@bodega.test>', from: 'ana@bodega.test', subject: 'Personal', labelIds: [ETIQUETA], adjuntos: [{ id: 'a1', nombre: 'dni.jpg', tipo: 'image/jpeg', contenido: 'JPG' }] })
      const ids = await copiar(tx, gmail)
      const id = hilo(ids, 'Personal')

      assert.deepEqual(await quitarHiloCon(tx, equipo, id), { resultado: 'guardado', partyId: m.bodega })
      assert.equal(await hiloCon(tx, equipo, id), null)
      assert.deepEqual(await temasDeClienteCon(tx, equipo, m.bodega), [])

      gmail.agregar({ id: 'g2', threadId: 'h1', messageId: '<2@bodega.test>', from: 'ana@bodega.test', subject: 'RE: Personal', labelIds: [ETIQUETA] })
      gmail.llego('h1', 'g2')
      await copiar(tx, gmail)
      const [quedan] = await tx<{ correos: number; adjuntos: number }[]>`
        select (select count(*)::int from communication.email_message) as correos,
               (select count(*)::int from communication.email_attachment) as adjuntos`
      assert.deepEqual(quedan, { correos: 0, adjuntos: 0 })
      assert.equal((await quitarHiloCon(tx, equipo, id)).resultado, 'inexistente')
    })
  })

  it('si se elimina el cliente, sus hilos vuelven a «Por vincular»', async () => {
    await descartable(async (tx) => {
      await sembrar(tx)
      const gmail = new GmailDePrueba(VGV)
      const tercera = await empresa(tx, 'Tercera Sintética SA', 'eva@tercera.test')
      gmail.agregar({ id: 'g1', threadId: 'h1', messageId: '<1@tercera.test>', from: 'eva@tercera.test', subject: 'Hola', labelIds: [ETIQUETA] })
      assert.equal((await copiar(tx, gmail)).size, 1)
      assert.equal((await porVincularCon(tx, equipo)).length, 0)
      const [bloqueos] = await conDatos(tx, equipo, (q) => q<{ b: string[] }[]>`select public.eliminar_contacto(${tercera}::uuid) as b`)
      assert.deepEqual(bloqueos?.b, [])
      assert.deepEqual(
        (await porVincularCon(tx, equipo)).map((h) => h.titulo),
        ['Hola'],
      )
    })
  })

  it('sólo el equipo lee y cambia los hilos', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const gmail = new GmailDePrueba(VGV)
      gmail.agregar({ id: 'g1', threadId: 'h1', messageId: '<1@bodega.test>', from: 'ana@bodega.test', subject: 'Endoso', labelIds: [ETIQUETA] })
      const ids = await copiar(tx, gmail)

      const cliente = id(await tx<{ id: string }[]>`
        insert into app_user (email, status, auth_provider, role) values ('cliente@bodega.test', 'ACTIVE', 'google', 'CLIENTE') returning id`)
      await tx`insert into user_credential (user_id, provider, subject) values (${cliente}, 'google', 'sub-cliente@bodega.test')`
      const delCliente: Principal = { sub: 'sub-cliente@bodega.test', email: 'cliente@bodega.test', displayName: null }

      assert.deepEqual(await temasDeClienteCon(tx, delCliente, m.bodega), [])
      assert.equal(await hiloCon(tx, delCliente, hilo(ids, 'Endoso')), null)
      assert.equal(await renombrarHiloCon(tx, delCliente, hilo(ids, 'Endoso'), 'Otro'), 'inexistente')
      assert.equal((await quitarHiloCon(tx, delCliente, hilo(ids, 'Endoso'))).resultado, 'inexistente')
      assert.equal((await hiloCon(tx, equipo, hilo(ids, 'Endoso')))?.titulo, 'Endoso')
    })
  })
})
