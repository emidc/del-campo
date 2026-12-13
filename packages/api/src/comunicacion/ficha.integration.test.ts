// La pestaña Comunicación de la ficha contra Postgres real, con datos sintéticos y cada caso
// en una transacción revertida. Requiere DATABASE_URL.

import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import type { Principal } from '../session/admission.ts'
import { comunicacionDeClienteCon } from './ficha.ts'

const databaseUrl = process.env.DATABASE_URL
if (databaseUrl === undefined || databaseUrl === '') {
  throw new Error('DATABASE_URL no está configurada: la ficha requiere PostgreSQL real.')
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

const principal: Principal = { sub: 'sub-ficha', email: 'ficha@sintetico.test', displayName: null }
const NUMERO = '800000000000001'

const id = (filas: readonly { id: string }[]): string => {
  const [fila] = filas
  if (fila === undefined) throw new Error('sin fila')
  return fila.id
}

/**
 * Ana escribió por WhatsApp ayer y hace cuatro meses; tiene un hilo de correo de hoy, que
 * empezó con el envío de su póliza renovada, y otro que el equipo quitó.
 */
const sembrar = async (tx: postgres.TransactionSql): Promise<string> => {
  const usuario = id(await tx<{ id: string }[]>`
    insert into app_user (email, status, auth_provider, role) values ('ficha@sintetico.test', 'ACTIVE', 'google', 'OPERADOR') returning id`)
  await tx`insert into user_credential (user_id, provider, subject) values (${usuario}, 'google', 'sub-ficha')`
  const casilla = id(await tx<{ id: string }[]>`
    insert into communication.mailbox (user_id, email_address, status) values (${usuario}, 'vgv@delcamposeguros.com', 'DISCONNECTED')
    returning id`)
  const ana = id(await tx<{ id: string }[]>`insert into party (kind) values ('PERSON') returning id`)
  await tx`insert into person_profile (party_id, first_name, last_name) values (${ana}, 'Ana', 'Sintética')`
  await tx`
    insert into contact_point (party_id, channel, value, normalized_value)
    values (${ana}, 'PHONE', '+54 9 261 555-0101', '+54 9 261 555-0101')`
  await tx`
    insert into communication.message (wamid, direction, phone_number_id, wa_id, profile_name, body, wa_timestamp)
    values ('wamid.FICHA-1', 'inbound', ${NUMERO}, '5492615550101', 'Ana', 'Hola, ¿me mandan la póliza?', now() - interval '1 day'),
           ('wamid.FICHA-0', 'inbound', ${NUMERO}, '5492615550101', 'Ana', 'Mensaje viejo.', now() - interval '120 days')`

  const org = id(await tx<{ id: string }[]>`insert into party (kind) values ('ORGANIZATION') returning id`)
  await tx`insert into organization_profile (party_id, legal_name) values (${org}, 'Aseguradora Sintética SA')`
  const aseguradora = id(await tx<{ id: string }[]>`
    insert into insurer (organization_party_id, canonical_name) values (${org}, 'Aseguradora Sintética') returning id`)
  const poliza = id(await tx<{ id: string }[]>`insert into policy (insurer_id, policy_number) values (${aseguradora}, 'SIN-FICHA') returning id`)

  const hilo = id(await tx<{ id: string }[]>`
    insert into communication.email_thread (subject, last_message_at, party_id, linked_at) values ('Tu póliza renovada', now(), ${ana}, now()) returning id`)
  await tx`
    insert into communication.email_message (
      email_thread_id, rfc_message_id, from_address, from_name, to_addresses, subject, sent_at, body_text, mailbox_id, gmail_message_id)
    values (${hilo}, '<envio@delcamposeguros.com>', 'vgv@delcamposeguros.com', 'Victoria', '{ana@sintetica.test}',
            'Tu póliza renovada', now() - interval '2 hours', ${'Hola, Ana:\n\nYa renovamos tu póliza.\nTercer renglón.'}, ${casilla}, 'g1'),
           (${hilo}, '<respuesta@sintetica.test>', 'ana@sintetica.test', null, '{vgv@delcamposeguros.com}',
            'RE: Tu póliza renovada', now() - interval '1 hour', ${'¡Gracias!\n\nEl mar, 10 dic 2026 escribió:\n> Hola, Ana:'}, ${casilla}, 'g2')`
  await tx`
    insert into communication.policy_delivery (policy_id, reason, channel, recipient, sent_by_user_id, email_thread_id)
    values (${poliza}, 'RENOVACION', 'EMAIL', 'ana@sintetica.test', ${usuario}, ${hilo})`

  const quitado = id(await tx<{ id: string }[]>`
    insert into communication.email_thread (subject, last_message_at, party_id, linked_at, removed_at, removed_by_user_id)
    values ('Quitado', now(), ${ana}, now(), now(), ${usuario}) returning id`)
  await tx`
    insert into communication.email_message (
      email_thread_id, rfc_message_id, from_address, to_addresses, subject, sent_at, body_text, mailbox_id, gmail_message_id)
    values (${quitado}, '<quitado@sintetica.test>', 'ana@sintetica.test', '{vgv@delcamposeguros.com}', 'Quitado', now(), 'No va.', ${casilla}, 'g3')`
  return ana
}

const hace = (dias: number): Date => new Date(Date.now() - dias * 24 * 60 * 60 * 1000)

describe('La pestaña Comunicación de la ficha', () => {
  it('junta WhatsApp y correos de los últimos 90 días, del más nuevo al más viejo, con el envío marcado', async () => {
    await descartable(async (tx) => {
      const ana = await sembrar(tx)
      const { entradas, conversaciones, anteriores, recortado } = await comunicacionDeClienteCon(tx, principal, ana, hace(90))
      assert.deepEqual(
        entradas.map((e) => (e.canal === 'CORREO' ? `correo: ${e.correo.asunto}` : `whatsapp: ${e.item.kind === 'message' ? e.item.body : ''}`)),
        ['correo: RE: Tu póliza renovada', 'correo: Tu póliza renovada', 'whatsapp: Hola, ¿me mandan la póliza?'],
      )
      const correos = entradas.flatMap((e) => (e.canal === 'CORREO' ? [e.correo] : []))
      assert.deepEqual(
        correos.map((c) => [c.envio, c.extracto]),
        [
          [null, '¡Gracias!'],
          ['Póliza renovada enviada', 'Hola, Ana:\nYa renovamos tu póliza.'],
        ],
        'la marca sólo en el mail del envío; dos renglones, sin lo citado',
      )
      assert.equal(anteriores, true, 'el WhatsApp de hace cuatro meses')
      assert.equal(recortado, false)
      assert.equal(conversaciones.length, 1, 'la conversación de WhatsApp de Ana, para el enlace y el nombre')

      const todo = await comunicacionDeClienteCon(tx, principal, ana, hace(180))
      assert.equal(todo.entradas.length, 4)
      assert.equal(todo.anteriores, false)
    })
  })

  it('con un tema, sólo los correos de ese tema, de cualquier fecha y sin WhatsApp', async () => {
    await descartable(async (tx) => {
      const ana = await sembrar(tx)
      const [usuario] = await tx<{ id: string; casilla: string }[]>`
        select u.id, b.id as casilla from app_user u join communication.mailbox b on b.user_id = u.id where u.email = 'ficha@sintetico.test'`
      if (usuario === undefined) throw new Error('sin usuario')
      const gestion = id(await tx<{ id: string }[]>`
        insert into service_case (kind, title, party_id, created_by_user_id) values ('ENDOSO', 'Cambio de domicilio', ${ana}, ${usuario.id}) returning id`)
      const mudanza = id(await tx<{ id: string }[]>`
        insert into communication.email_thread (subject, title, last_message_at, party_id, linked_at, service_case_id)
        values ('Domicilio', 'Mudanza', now() - interval '200 days', ${ana}, now(), ${gestion}) returning id`)
      await tx`
        insert into communication.email_message (
          email_thread_id, rfc_message_id, from_address, to_addresses, subject, sent_at, body_text, mailbox_id, gmail_message_id)
        values (${mudanza}, '<mudanza@sintetica.test>', 'ana@sintetica.test', '{vgv@delcamposeguros.com}', 'Domicilio',
                now() - interval '200 days', 'Me mudé.', ${usuario.casilla}, 'g4')`
      const asuntos = (c: Awaited<ReturnType<typeof comunicacionDeClienteCon>>) =>
        c.entradas.map((e) => (e.canal === 'CORREO' ? e.correo.asunto : 'whatsapp'))

      const porGestion = await comunicacionDeClienteCon(tx, principal, ana, hace(90), { tipo: 'GESTION', id: gestion })
      assert.deepEqual(asuntos(porGestion), ['Domicilio'], 'el correo de hace 200 días, fuera de la ventana')
      assert.deepEqual([porGestion.conversaciones, porGestion.anteriores], [[], false])

      const [hilo] = await tx<{ id: string }[]>`select id from communication.email_thread where subject = 'Tu póliza renovada'`
      const porHilo = await comunicacionDeClienteCon(tx, principal, ana, hace(90), { tipo: 'HILO', id: hilo?.id ?? '' })
      assert.deepEqual(asuntos(porHilo), ['RE: Tu póliza renovada', 'Tu póliza renovada'])

      // Un tema de otro cliente no trae nada en esta ficha.
      const otro = id(await tx<{ id: string }[]>`insert into party (kind) values ('PERSON') returning id`)
      assert.deepEqual(asuntos(await comunicacionDeClienteCon(tx, principal, otro, hace(90), { tipo: 'GESTION', id: gestion })), [])
    })
  })

  it('un id que no es de un cliente no trae nada', async () => {
    await descartable(async (tx) => {
      await sembrar(tx)
      assert.deepEqual(await comunicacionDeClienteCon(tx, principal, 'no-es-un-id', hace(90)), {
        entradas: [],
        conversaciones: [],
        anteriores: false,
        recortado: false,
      })
    })
  })
})
