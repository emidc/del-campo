// El mail del próximo paso de una caución contra Postgres real, con datos sintéticos y un
// Gmail de mentira. Cada caso corre en una transacción revertida. Requiere DATABASE_URL.

import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, describe, it } from 'node:test'

import { SURETY_REQUIREMENTS as R, startSuretyRelease } from '@del-campo/db'
import postgres from 'postgres'

import { cifrar } from '../correo/cifrado.ts'
import { PERMISO_DE_GMAIL } from '../correo/config.ts'
import { GmailDePrueba } from '../correo/testing.ts'
import type { Principal } from '../session/admission.ts'
import type { DependenciasDeEnvio } from './mail.ts'
import { enviarMailDePasoDeCaucionCon, prepararMailDePasoDeCaucionCon } from './paso-de-caucion.ts'

const databaseUrl = process.env.DATABASE_URL
if (databaseUrl === undefined || databaseUrl === '') {
  throw new Error('DATABASE_URL no está configurada: el mail de cauciones requiere PostgreSQL real.')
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
const principal = (email: string): Principal => ({ sub: `sub-${email}`, email, displayName: null })

const id = (filas: readonly { id: string }[]): string => {
  const [fila] = filas
  if (fila === undefined) throw new Error('sin fila')
  return fila.id
}

const integrante = async (tx: postgres.TransactionSql, email: string, nombre: string | null): Promise<string> => {
  const usuario = id(await tx<{ id: string }[]>`
    insert into app_user (email, status, auth_provider, role, display_name)
    values (${email}, 'ACTIVE', 'google', 'OPERADOR', ${nombre}) returning id`)
  await tx`insert into user_credential (user_id, provider, subject) values (${usuario}, 'google', ${`sub-${email}`})`
  return usuario
}

/** Una constructora pide una caución; la Aseguradora Sintética, consultada, tiene una gestora con mail. */
const sembrar = async (tx: postgres.TransactionSql) => {
  const pilar = await integrante(tx, PILAR, 'Pilar Sintética')
  await tx`
    insert into communication.mailbox (user_id, email_address, refresh_token, label_id, history_id, status, last_sync_at, scopes)
    values (${pilar}, ${PILAR}, ${cifrar(`rt-${PILAR}`, CLAVE)}, 'Label_7', '1000', 'ACTIVE', now(), ${[PERMISO_DE_GMAIL]}::text[])`
  const obra = id(await tx<{ id: string }[]>`insert into party (kind) values ('ORGANIZATION') returning id`)
  await tx`insert into organization_profile (party_id, legal_name, cuit) values (${obra}, 'Constructora Sintética', '30-11111111-1')`
  const compania = id(await tx<{ id: string }[]>`insert into party (kind) values ('ORGANIZATION') returning id`)
  const insurer = id(await tx<{ id: string }[]>`
    insert into insurer (organization_party_id, canonical_name) values (${compania}, 'Aseguradora Sintética') returning id`)
  await tx`insert into insurer_handler (party_id, name, email, created_by_user_id) values (${compania}, 'Laura Gestora', 'laura@aseguradora.test', ${pilar})`
  const caso = id(await tx<{ id: string }[]>`
    insert into service_case (kind, title, party_id, assigned_user_id, created_by_user_id)
    values ('CAUCION', 'Garantía de obra', ${obra}, ${pilar}, ${pilar}) returning id`)
  await tx`insert into service_case_quote_option (service_case_id, insurer_id) values (${caso}, ${insurer})`
  const hasta = async (paso: string) => {
    await tx`
      update service_case_requirement r set done_at = now(), done_by_user_id = ${pilar}
      where r.service_case_id = ${caso}
        and (array_position('{PEDIDO,COTIZACION,EMISION,ENTREGA}'::text[], r.stage), r.position) <
          (select array_position('{PEDIDO,COTIZACION,EMISION,ENTREGA}'::text[], p.stage), p.position
           from service_case_requirement p where p.service_case_id = ${caso} and p.name = ${paso})`
    return id(await tx<{ id: string }[]>`select id from service_case_requirement where service_case_id = ${caso} and name = ${paso}`)
  }
  const estado = async () => (await tx<{ status: string }[]>`select status from service_case where id = ${caso}`)[0]?.status
  return { obra, caso, hasta, estado }
}

const dependencias = (tx: postgres.TransactionSql, gmail: GmailDePrueba): DependenciasDeEnvio => ({
  sql: tx,
  clave: CLAVE,
  tokenDeAcceso: () => Promise.resolve('at'),
  gmail: () => gmail,
})

describe('El mail del próximo paso de la caución', () => {
  it('el pedido a la compañía ofrece a sus gestores, sale, queda en la gestión y pasa a esperarla', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const gmail = new GmailDePrueba(PILAR)
      const deps = dependencias(tx, gmail)
      const requisito = await m.hasta(R.pedido)
      const mail = await prepararMailDePasoDeCaucionCon(deps, principal(PILAR), m.caso, null)
      assert.equal(mail.estado, 'LISTO')
      assert.equal(mail.para, 'COMPANIA')
      assert.match(mail.cuerpo, /Tomador: Constructora Sintética \(CUIT 30-11111111-1\)/)
      assert.deepEqual(mail.opciones[1]?.sugeridos, [{ mail: 'laura@aseguradora.test', nombre: 'Laura Gestora (Aseguradora Sintética)' }])
      const enviado = await enviarMailDePasoDeCaucionCon(deps, principal(PILAR), {
        gestionId: m.caso, para: ['laura@aseguradora.test'], asunto: 'Caución', cuerpo: 'Buen día.', cumplir: requisito,
      })
      assert.equal(enviado.estado, 'ENVIADO')
      assert.deepEqual(enviado.sinRegistrar, [])
      assert.equal(gmail.enviados.length, 1)
      const [hilo] = await tx<{ party_id: string; service_case_id: string }[]>`
        select party_id, service_case_id from communication.email_thread where id = ${enviado.hiloId}`
      assert.deepEqual({ ...hilo }, { party_id: m.obra, service_case_id: m.caso })
      assert.equal(await m.estado(), 'ESPERANDO_COMPANIA')
    })
  })

  it('pedir una corrección devuelve la póliza a Emisión', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const deps = dependencias(tx, new GmailDePrueba(PILAR))
      await m.hasta(R.control)
      assert.deepEqual(await prepararMailDePasoDeCaucionCon(deps, principal(PILAR), m.caso, null), { estado: 'NO_CORRESPONDE' })
      assert.equal((await prepararMailDePasoDeCaucionCon(deps, principal(PILAR), m.caso, null, 'CORRECCION')).estado, 'LISTO')
      const enviado = await enviarMailDePasoDeCaucionCon(deps, principal(PILAR), {
        gestionId: m.caso, para: ['laura@aseguradora.test'], asunto: 'Corrección', cuerpo: 'Buen día.', corregir: true,
      })
      assert.equal(enviado.estado, 'ENVIADO')
      const [r] = await tx<{ hecho: boolean }[]>`
        select done_at is not null as hecho from service_case_requirement where service_case_id = ${m.caso} and name = ${R.recibida}`
      assert.equal(r?.hecho, false)
      assert.equal(await m.estado(), 'ESPERANDO_COMPANIA')
    })
  })

  it('no envía desde una caución cerrada', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const gmail = new GmailDePrueba(PILAR)
      await tx`update service_case set status = 'CERRADA', closed_at = now() where id = ${m.caso}`
      const pedido = { gestionId: m.caso, para: ['a@test.com'], asunto: 'Hola', cuerpo: 'Texto' }
      assert.deepEqual(await enviarMailDePasoDeCaucionCon(dependencias(tx, gmail), principal(PILAR), pedido), { estado: 'CERRADO' })
      assert.deepEqual(gmail.enviados, [])
    })
  })

  it('la baja se le pide a la compañía elegida en la caución de origen', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const deps = dependencias(tx, new GmailDePrueba(PILAR))
      await tx`select set_config('authz.usuario_id', (select id::text from app_user where email = ${PILAR}), true)`
      await m.hasta(R.entrega)
      await tx`update service_case_quote_option set status = 'ELEGIDA', premium = 1000 where service_case_id = ${m.caso}`
      await tx`update service_case_requirement set done_at = now(), done_by_user_id = authz.usuario() where service_case_id = ${m.caso} and name = ${R.entrega}`
      const baja = await startSuretyRelease(tx, m.caso)
      await tx`update service_case_requirement set done_at = now(), done_by_user_id = authz.usuario() where service_case_id = ${baja} and stage in ('FIN', 'NOTA')`
      const mail = await prepararMailDePasoDeCaucionCon(deps, principal(PILAR), baja, null)
      assert.equal(mail.estado, 'LISTO')
      assert.equal(mail.para, 'COMPANIA')
      assert.match(mail.cuerpo, /Te pedimos la baja/)
      assert.deepEqual(mail.opciones[1]?.sugeridos, [{ mail: 'laura@aseguradora.test', nombre: 'Laura Gestora (Aseguradora Sintética)' }])
    })
  })
})
