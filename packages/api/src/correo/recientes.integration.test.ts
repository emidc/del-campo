// T-0073 — «Mis correos recientes» contra Postgres real y con datos sintéticos, con una casilla
// de Gmail de mentira. Cada caso corre en una transacción revertida. Requiere DATABASE_URL.

import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import type { Principal } from '../session/admission.ts'
import { cifrar } from './cifrado.ts'
import { PERMISO_DE_GMAIL } from './config.ts'
import { sacarEtiquetasCon } from './etiqueta.ts'
import { PermisoRevocado } from './gmail.ts'
import { correosRecientesCon, guardarRecienteCon } from './recientes.ts'
import { casillasActivas, sincronizarCasilla, type Dependencias } from './sincronizar.ts'
import { quitarHiloCon } from './temas.ts'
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
const MJC = 'mjc@delcamposeguros.com'
const principal = (email: string): Principal => ({ sub: `sub-${email}`, email, displayName: null })

const id = (filas: readonly { id: string }[]): string => {
  const [fila] = filas
  if (fila === undefined) throw new Error('sin fila')
  return fila.id
}

const integrante = async (tx: postgres.TransactionSql, email: string): Promise<string> => {
  const usuario = id(await tx<{ id: string }[]>`
    insert into app_user (email, status, auth_provider, role) values (${email}, 'ACTIVE', 'google', 'OPERADOR') returning id`)
  await tx`insert into user_credential (user_id, provider, subject) values (${usuario}, 'google', ${`sub-${email}`})`
  return usuario
}

/** Bodega es cliente. Victoria tiene su Gmail conectado; Martín no. */
const sembrar = async (tx: postgres.TransactionSql): Promise<{ readonly bodega: string; readonly vgv: string }> => {
  const bodega = id(await tx<{ id: string }[]>`insert into party (kind) values ('ORGANIZATION') returning id`)
  await tx`insert into organization_profile (party_id, legal_name) values (${bodega}, 'Bodega Sintética SA')`
  await tx`insert into contact_point (party_id, channel, value, normalized_value) values (${bodega}, 'EMAIL', 'ana@bodega.test', 'ana@bodega.test')`
  const vgv = await integrante(tx, VGV)
  await integrante(tx, MJC)
  await tx`
    insert into communication.mailbox (user_id, email_address, refresh_token, label_id, history_id, status, last_sync_at)
    values (${vgv}, ${VGV}, ${cifrar(`rt-${VGV}`, CLAVE)}, ${ETIQUETA}, '1000', 'ACTIVE', null)`
  return { bodega, vgv }
}

const dependencias = (tx: postgres.TransactionSql, gmail: GmailDePrueba, token: () => Promise<string> = () => Promise.resolve('at')): Dependencias => ({
  sql: tx,
  clave: CLAVE,
  tokenDeAcceso: token,
  gmail: () => gmail,
})

/** Cuatro hilos: uno de un cliente, uno de alguien desconocido, uno ya marcado y uno con sólo un borrador. */
const casillaDeVictoria = (): GmailDePrueba => {
  const gmail = new GmailDePrueba(VGV)
  gmail.agregar(
    { id: 'g4', threadId: 'h4', messageId: '<4@delcamposeguros.com>', from: VGV, subject: 'Borrador', date: 'Thu, 10 Dec 2026 09:00:00 -0300', labelIds: ['DRAFT'] },
    { id: 'g1', threadId: 'h1', messageId: '<1@bodega.test>', from: 'Ana <ana@bodega.test>', to: VGV, subject: 'RE: Siniestro granizo', date: 'Wed, 9 Dec 2026 10:00:00 -0300', texto: 'Granizo en la planta &amp; el depósito' },
    { id: 'g2', threadId: 'h2', messageId: '<2@otro.test>', from: 'nadie@otro.test', to: VGV, subject: 'Consulta', date: 'Tue, 8 Dec 2026 10:00:00 -0300' },
    { id: 'g3', threadId: 'h3', messageId: '<3@bodega.test>', from: 'ana@bodega.test', to: VGV, subject: 'Póliza auto', date: 'Mon, 7 Dec 2026 10:00:00 -0300', labelIds: ['INBOX', ETIQUETA] },
  )
  return gmail
}

const copiarMarcados = async (tx: postgres.TransactionSql, gmail: GmailDePrueba): Promise<void> => {
  const casilla = (await casillasActivas(tx)).find((c) => c.emailAddress === VGV)
  if (casilla === undefined) throw new Error('sin casilla')
  await sincronizarCasilla(dependencias(tx, gmail), casilla)
}

/** Victoria reconectó su Gmail con el permiso para etiquetar. */
const conPermisoParaEtiquetar = async (tx: postgres.TransactionSql): Promise<void> => {
  await tx`update communication.mailbox set scopes = ${[PERMISO_DE_GMAIL]}::text[] where email_address = ${VGV}`
}

const hilos = async (tx: postgres.TransactionSql): Promise<number> => {
  const [fila] = await tx<{ n: number }[]>`select count(*)::int as n from communication.email_thread`
  return fila?.n ?? 0
}

describe('«Mis correos recientes» (T-0073)', () => {
  it('lista los últimos hilos de la propia casilla, con el cliente destacado y lo ya guardado, sin guardar nada', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const gmail = casillaDeVictoria()
      await copiarMarcados(tx, gmail)
      assert.equal(await hilos(tx), 1, 'sólo el marcado con la etiqueta')

      const recientes = await correosRecientesCon(dependencias(tx, gmail), principal(VGV), '')
      assert.equal(recientes.estado, 'OK')
      assert.equal(recientes.email, VGV)
      assert.equal(recientes.puedeEtiquetar, false, 'conectó antes del permiso para etiquetar')
      assert.deepEqual(gmail.consultas, ['-in:chats -in:drafts -category:promotions -category:social'])
      // El hilo con sólo un borrador no se lista.
      assert.deepEqual(
        recientes.correos.map((c) => [c.gmailThreadId, c.asunto, c.de.direccion, c.cliente?.nombre ?? null, c.guardado !== null]),
        [
          ['h1', 'Siniestro granizo', 'ana@bodega.test', 'Bodega Sintética SA', false],
          ['h2', 'Consulta', 'nadie@otro.test', null, false],
          ['h3', 'Póliza auto', 'ana@bodega.test', 'Bodega Sintética SA', true],
        ],
      )
      assert.equal(recientes.correos[0]?.cliente?.id, m.bodega)
      assert.equal(recientes.correos[0].de.nombre, 'Ana')
      assert.equal(recientes.correos[0].fragmento, 'Granizo en la planta & el depósito')
      assert.equal(await hilos(tx), 1, 'listar no guarda nada')

      await correosRecientesCon(dependencias(tx, gmail), principal(VGV), 'siniestro')
      assert.equal(gmail.consultas[1], '(siniestro) -in:chats -in:drafts')
    })
  })

  it('guardar copia el hilo, le pone la etiqueta en Gmail, lo vincula al cliente y sigue sus respuestas', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await conPermisoParaEtiquetar(tx)
      const gmail = casillaDeVictoria()
      const guardado = await guardarRecienteCon(dependencias(tx, gmail), principal(VGV), 'h1')
      assert.equal(guardado.estado, 'GUARDADO')
      assert.equal(guardado.etiquetado, true)
      assert.deepEqual(gmail.etiquetados, [{ hilo: 'h1', poner: ['Label_7'], sacar: [] }])

      const [hilo] = await tx<{ partyId: string | null; subject: string }[]>`
        select party_id as "partyId", subject from communication.email_thread where id = ${guardado.hiloId}`
      assert.deepEqual(hilo, { partyId: m.bodega, subject: 'Siniestro granizo' })
      const [fuente] = await tx<{ marcadoPor: string }[]>`
        select marked_by_user_id as "marcadoPor" from communication.email_thread_source where gmail_thread_id = 'h1'`
      assert.equal(fuente?.marcadoPor, m.vgv)

      // Guardar otra vez no duplica; la respuesta que llega después se suma sola.
      assert.deepEqual(await guardarRecienteCon(dependencias(tx, gmail), principal(VGV), 'h1'), guardado)
      gmail.agregar({ id: 'g5', threadId: 'h1', messageId: '<5@bodega.test>', from: 'ana@bodega.test', to: VGV, subject: 'RE: Siniestro granizo', date: 'Thu, 10 Dec 2026 11:00:00 -0300', inReplyTo: '<1@bodega.test>' })
      gmail.llego('h1', 'g5')
      await copiarMarcados(tx, gmail)
      const [cuenta] = await tx<{ n: number }[]>`
        select count(*)::int as n from communication.email_message where email_thread_id = ${guardado.hiloId}`
      assert.equal(cuenta?.n, 2)

      const recientes = await correosRecientesCon(dependencias(tx, gmail), principal(VGV), '')
      assert.equal(recientes.estado === 'OK' ? recientes.correos.find((c) => c.gmailThreadId === 'h1')?.guardado : null, guardado.hiloId)
      assert.deepEqual(await guardarRecienteCon(dependencias(tx, gmail), principal(VGV), 'h4'), { estado: 'VACIO' })
      assert.deepEqual(await guardarRecienteCon(dependencias(tx, gmail), principal(VGV), '../h1'), { estado: 'ERROR' })
    })
  })

  it('sin el permiso nuevo guarda sin etiqueta; lo quitado pierde la etiqueta y no se vuelve a guardar', async () => {
    await descartable(async (tx) => {
      await sembrar(tx)
      const gmail = casillaDeVictoria()
      const sinEtiqueta = await guardarRecienteCon(dependencias(tx, gmail), principal(VGV), 'h2')
      if (sinEtiqueta.estado !== 'GUARDADO') throw new Error('no se guardó')
      assert.equal(sinEtiqueta.etiquetado, false)
      assert.deepEqual(gmail.etiquetados, [])

      // Con el permiso, quitar le saca la etiqueta en Gmail a la casilla que lo marcó.
      await conPermisoParaEtiquetar(tx)
      const guardado = await guardarRecienteCon(dependencias(tx, gmail), principal(VGV), 'h2')
      if (guardado.estado !== 'GUARDADO') throw new Error('no se guardó')
      assert.equal((await quitarHiloCon(tx, principal(VGV), guardado.hiloId)).resultado, 'guardado')
      assert.equal(await sacarEtiquetasCon(dependencias(tx, gmail), guardado.hiloId), 1)
      assert.deepEqual(gmail.etiquetados, [
        { hilo: 'h2', poner: ['Label_7'], sacar: [] },
        { hilo: 'h2', poner: [], sacar: ['Label_7'] },
      ])
      assert.deepEqual(await guardarRecienteCon(dependencias(tx, gmail), principal(VGV), 'h2'), { estado: 'QUITADO' })
      const recientes = await correosRecientesCon(dependencias(tx, gmail), principal(VGV), '')
      const quitado = recientes.estado === 'OK' ? recientes.correos.find((c) => c.gmailThreadId === 'h2') : undefined
      assert.deepEqual([quitado?.guardado, quitado?.quitado], [null, true])

      // Martín no conectó su Gmail: nunca ve la casilla de otra persona.
      assert.deepEqual(await correosRecientesCon(dependencias(tx, gmail), principal(MJC), ''), { estado: 'SIN_CONECTAR' })
      assert.deepEqual(await guardarRecienteCon(dependencias(tx, gmail), principal(MJC), 'h1'), { estado: 'SIN_CONECTAR' })

      // Google cortó el permiso: la casilla pasa a «Reconectar».
      const revocado = () => Promise.reject(new PermisoRevocado())
      assert.deepEqual(await correosRecientesCon(dependencias(tx, gmail, revocado), principal(VGV), ''), { estado: 'RECONECTAR' })
      const [casilla] = await tx<{ status: string }[]>`select status from communication.mailbox where email_address = ${VGV}`
      assert.equal(casilla?.status, 'RECONNECT')
      assert.deepEqual(await guardarRecienteCon(dependencias(tx, gmail), principal(VGV), 'h1'), { estado: 'RECONECTAR' })
    })
  })
})
