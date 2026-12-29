// Los mails de un endoso contra Postgres real, con datos sintéticos y un Gmail de mentira.
// Cada caso corre en una transacción revertida. Requiere DATABASE_URL.

import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import { cifrar } from '../correo/cifrado.ts'
import { PERMISO_DE_GMAIL } from '../correo/config.ts'
import { GmailDePrueba } from '../correo/testing.ts'
import type { Principal } from '../session/admission.ts'
import type { DependenciasDeEnvio } from './mail.ts'
import { enviarMailDeEndosoCon, prepararMailDeEndosoCon } from './paso-de-endoso.ts'

const databaseUrl = process.env.DATABASE_URL
if (databaseUrl === undefined || databaseUrl === '') {
  throw new Error('DATABASE_URL no está configurada: el mail de endosos requiere PostgreSQL real.')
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
const PILAR = 'pilar@delcamposeguros.com'
const principal: Principal = { sub: `sub-${PILAR}`, email: PILAR, displayName: null }

const id = (filas: readonly { id: string }[]): string => {
  const [fila] = filas
  if (fila === undefined) throw new Error('sin fila')
  return fila.id
}

/** Un endoso pedido por un cliente con mail, sobre una póliza de una compañía con una gestora. */
const sembrar = async (tx: postgres.TransactionSql) => {
  const pilar = id(await tx<{ id: string }[]>`
    insert into app_user (email, status, auth_provider, role, display_name)
    values (${PILAR}, 'ACTIVE', 'google', 'OPERADOR', 'Pilar Sintética') returning id`)
  await tx`insert into user_credential (user_id, provider, subject) values (${pilar}, 'google', ${`sub-${PILAR}`})`
  await tx`
    insert into communication.mailbox (user_id, email_address, refresh_token, label_id, history_id, status, last_sync_at, scopes)
    values (${pilar}, ${PILAR}, ${cifrar(`rt-${PILAR}`, CLAVE)}, 'Label_7', '1000', 'ACTIVE', now(), ${[PERMISO_DE_GMAIL]}::text[])`
  const agro = id(await tx<{ id: string }[]>`insert into party (kind) values ('ORGANIZATION') returning id`)
  await tx`insert into organization_profile (party_id, legal_name) values (${agro}, 'Agro Sintético')`
  await tx`insert into contact_point (party_id, channel, value, normalized_value, is_primary) values (${agro}, 'EMAIL', 'agro@cliente.test', 'agro@cliente.test', true)`
  const compania = id(await tx<{ id: string }[]>`insert into party (kind) values ('ORGANIZATION') returning id`)
  const insurer = id(await tx<{ id: string }[]>`
    insert into insurer (organization_party_id, canonical_name) values (${compania}, 'Aseguradora Sintética') returning id`)
  await tx`insert into insurer_handler (party_id, name, email, created_by_user_id) values (${compania}, 'Laura Gestora', 'laura@aseguradora.test', ${pilar})`
  const poliza = id(await tx<{ id: string }[]>`insert into policy (insurer_id, policy_number) values (${insurer}, 'E-1002003') returning id`)
  const caso = id(await tx<{ id: string }[]>`
    insert into service_case (kind, title, party_id, policy_id, assigned_user_id, created_by_user_id, request_number)
    values ('ENDOSO', 'Uso del tráiler', ${agro}, ${poliza}, ${pilar}, ${pilar}, '554120') returning id`)
  await tx`
    insert into service_case_event (service_case_id, kind, body, to_status, author_user_id)
    values (${caso}, 'ALTA', 'Cambiar el uso [a caballos]', 'ABIERTA', ${pilar})`
  const cumplir = (etapa: string) => tx`
    update service_case_requirement set done_at = now(), done_by_user_id = ${pilar} where service_case_id = ${caso} and stage = ${etapa}`
  const situacion = async () => {
    const [c] = await tx<{ status: string; pendiente: string | null }[]>`
      select c.status, (select r.stage from service_case_requirement r where r.service_case_id = c.id and r.done_at is null
        order by array_position('{PEDIDO,EMISION,ENTREGA}'::text[], r.stage) limit 1) as pendiente
      from service_case c where c.id = ${caso}`
    return [c?.pendiente ?? null, c?.status]
  }
  return { agro, caso, cumplir, situacion }
}

const dependencias = (tx: postgres.TransactionSql, gmail: GmailDePrueba): DependenciasDeEnvio => ({
  sql: tx,
  clave: CLAVE,
  tokenDeAcceso: () => Promise.resolve('at'),
  gmail: () => gmail,
})

describe('Los mails de un endoso', () => {
  it('el pedido sale a la compañía, queda en la gestión y pasa a esperarla', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const deps = dependencias(tx, new GmailDePrueba(PILAR))
      const mail = await prepararMailDeEndosoCon(deps, principal, m.caso, 'PEDIDO')
      assert.equal(mail.estado, 'LISTO')
      assert.equal(mail.asunto, 'ENDOSO AGRO SINTÉTICO / Póliza E-1002003')
      // La nota interna va entre corchetes, para revisarla antes de enviar.
      assert.match(mail.cuerpo, /N\.º de solicitud: 554120\n- Qué cambiar: \[revisar: Cambiar el uso a caballos\]/)
      assert.deepEqual(mail.opciones[0]?.sugeridos, [{ mail: 'laura@aseguradora.test', nombre: 'Laura Gestora' }])
      const enviado = await enviarMailDeEndosoCon(deps, principal, {
        gestionId: m.caso, mail: 'PEDIDO', para: ['laura@aseguradora.test'], asunto: 'Endoso', cuerpo: 'Buen día.', cumplir: mail.paso.requisito?.id ?? null,
      })
      assert.equal(enviado.estado, 'ENVIADO')
      assert.deepEqual(enviado.sinRegistrar, [])
      const [hilo] = await tx<{ party_id: string; service_case_id: string }[]>`
        select party_id, service_case_id from communication.email_thread where id = ${enviado.hiloId}`
      assert.deepEqual({ ...hilo }, { party_id: m.agro, service_case_id: m.caso })
      assert.deepEqual(await m.situacion(), ['EMISION', 'ESPERANDO_COMPANIA'])
    })
  })

  it('el reclamo no mueve el paso y la corrección lo devuelve a Emisión', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const deps = dependencias(tx, new GmailDePrueba(PILAR))
      const enviar = (mail: 'RECLAMO' | 'CORRECCION') =>
        enviarMailDeEndosoCon(deps, principal, { gestionId: m.caso, mail, para: ['laura@aseguradora.test'], asunto: 'Endoso', cuerpo: 'Buen día.' })
      await m.cumplir('PEDIDO')
      assert.equal((await enviar('RECLAMO')).estado, 'ENVIADO')
      assert.equal((await m.situacion())[0], 'EMISION')
      await m.cumplir('EMISION')
      assert.equal((await enviar('CORRECCION')).estado, 'ENVIADO')
      assert.deepEqual(await m.situacion(), ['EMISION', 'ESPERANDO_COMPANIA'])
    })
  })

  it('la entrega va al mail del cliente; un mail de otro paso o de una cerrada no sale', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const gmail = new GmailDePrueba(PILAR)
      const deps = dependencias(tx, gmail)
      const pedido = { gestionId: m.caso, mail: 'ENTREGA', para: ['agro@cliente.test'], asunto: 'Endoso', cuerpo: 'Hola.' } as const
      assert.deepEqual(await prepararMailDeEndosoCon(deps, principal, m.caso, 'ENTREGA'), { estado: 'NO_CORRESPONDE' })
      assert.deepEqual(await enviarMailDeEndosoCon(deps, principal, pedido), { estado: 'NO_CORRESPONDE' })
      await m.cumplir('PEDIDO')
      await m.cumplir('EMISION')
      const mail = await prepararMailDeEndosoCon(deps, principal, m.caso, 'ENTREGA')
      assert.equal(mail.estado, 'LISTO')
      assert.deepEqual(mail.opciones.map((o) => o.mails), [['agro@cliente.test']])
      await tx`update service_case set status = 'CERRADA', closed_at = now() where id = ${m.caso}`
      assert.deepEqual(await enviarMailDeEndosoCon(deps, principal, pedido), { estado: 'CERRADO' })
      assert.deepEqual(gmail.enviados, [])
    })
  })
})
