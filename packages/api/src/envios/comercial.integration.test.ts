// Los mails de una oportunidad contra Postgres real, con datos sintéticos y un Gmail de mentira.
// Cada caso corre en una transacción revertida. Requiere DATABASE_URL.

import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, describe, it } from 'node:test'

import { createOpportunity, getOpportunity } from '@del-campo/db'
import postgres from 'postgres'

import { conDatos } from '../acceso/datos.ts'
import { cifrar } from '../correo/cifrado.ts'
import { PERMISO_DE_GMAIL } from '../correo/config.ts'
import { GmailDePrueba } from '../correo/testing.ts'
import type { Principal } from '../session/admission.ts'
import { enviarMailDeOportunidadCon, prepararMailDeOportunidadCon } from './comercial.ts'
import type { DependenciasDeEnvio } from './mail.ts'

const databaseUrl = process.env.DATABASE_URL
if (databaseUrl === undefined || databaseUrl === '') {
  throw new Error('DATABASE_URL no está configurada: el mail comercial requiere PostgreSQL real.')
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
const HOY = '2026-12-28'

const id = (filas: readonly { id: string }[]): string => {
  const [fila] = filas
  if (fila === undefined) throw new Error('sin fila')
  return fila.id
}

/** Pilar, con su Gmail conectado, abre una oportunidad de una bodega inventada que tiene un mail. */
const sembrar = async (tx: postgres.TransactionSql) => {
  const pilar = id(await tx<{ id: string }[]>`
    insert into app_user (email, status, auth_provider, role, display_name)
    values (${PILAR}, 'ACTIVE', 'google', 'OPERADOR', 'Pilar Sintética') returning id`)
  await tx`insert into user_credential (user_id, provider, subject) values (${pilar}, 'google', ${principal.sub})`
  await tx`
    insert into communication.mailbox (user_id, email_address, refresh_token, label_id, history_id, status, last_sync_at, scopes)
    values (${pilar}, ${PILAR}, ${cifrar(`rt-${PILAR}`, CLAVE)}, 'Label_7', '1000', 'ACTIVE', now(), ${[PERMISO_DE_GMAIL]}::text[])`
  const bodega = id(await tx<{ id: string }[]>`insert into party (kind) values ('ORGANIZATION') returning id`)
  await tx`insert into organization_profile (party_id, legal_name) values (${bodega}, 'Bodega Sintética')`
  await tx`insert into contact_point (party_id, channel, value, normalized_value, is_primary) values (${bodega}, 'EMAIL', 'Compras@bodega.test', 'compras@bodega.test', true)`
  const oportunidad = await conDatos(tx, principal, (e) =>
    createOpportunity(e, { partyId: bodega, coverage: 'ART', origin: 'WEB', nextContactOn: HOY }),
  )
  return { bodega, oportunidad }
}

const dependencias = (tx: postgres.TransactionSql, gmail: GmailDePrueba): DependenciasDeEnvio => ({
  sql: tx,
  clave: CLAVE,
  tokenDeAcceso: () => Promise.resolve('at'),
  gmail: () => gmail,
})

describe('El mail comercial', () => {
  it('propone la plantilla del paso, y para una compañía no pone el mail del cliente', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const deps = dependencias(tx, new GmailDePrueba(PILAR))
      const mail = await prepararMailDeOportunidadCon(deps, principal, m.oportunidad, null, HOY)
      assert.equal(mail.estado, 'LISTO')
      assert.equal(mail.para, 'PRIMER_CONTACTO_ART')
      assert.equal(mail.paso.requisito?.nombre, 'Primer contacto hecho')
      assert.deepEqual(mail.opciones.find((o) => o.destinatario === mail.para)?.mails, ['compras@bodega.test'])
      assert.equal(mail.asunto, 'Bodega Sintética: revisión de la ART')
      assert.equal(mail.seguimiento.proximoContacto, '2026-12-31')
      assert.equal(mail.seguimiento.validez, null)

      const compania = await prepararMailDeOportunidadCon(deps, principal, m.oportunidad, 'PEDIR_COTIZACION', HOY)
      assert.equal(compania.estado, 'LISTO')
      assert.deepEqual(compania.opciones.find((o) => o.destinatario === 'PEDIR_COTIZACION')?.mails, [])
    })
  })

  it('al enviarlo queda en los correos y en la historia, cumple el requisito y fija el próximo contacto', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const gmail = new GmailDePrueba(PILAR)
      const deps = dependencias(tx, gmail)
      const mail = await prepararMailDeOportunidadCon(deps, principal, m.oportunidad, null, HOY)
      assert.equal(mail.estado, 'LISTO')
      const pedido = {
        oportunidadId: m.oportunidad,
        plantilla: 'PRIMER_CONTACTO_ART' as const,
        para: ['compras@bodega.test'],
        asunto: 'Revisión de la ART',
        cuerpo: 'Hola.',
        cumplir: mail.paso.requisito?.id ?? null,
        proximoContacto: '2026-12-31',
        validez: null,
      }
      assert.deepEqual(await enviarMailDeOportunidadCon(deps, principal, { ...pedido, cuerpo: 'Hola [completar: nombre]' }, HOY), { estado: 'TEXTO' })
      assert.deepEqual(gmail.enviados, [], 'con una parte sin completar no sale')

      const resultado = await enviarMailDeOportunidadCon(deps, principal, pedido, HOY)
      assert.equal(resultado.estado, 'ENVIADO')
      assert.deepEqual(resultado.sinRegistrar, [])
      const [hilo] = await tx<{ caso: string }[]>`select service_case_id as caso from communication.email_thread where id = ${resultado.hiloId}`
      assert.equal(hilo?.caso, m.oportunidad)
      const o = await conDatos(tx, principal, (e) => getOpportunity(e, m.oportunidad))
      assert.equal(o?.nextContactOn, '2026-12-31')
      assert.equal(o.requirements[0]?.done, true)
      assert.ok(o.events.some((e) => e.kind === 'CONTACTO' && e.channel === 'MAIL' && e.body === 'Envió «Revisión de la ART»'))
    })
  })
})
