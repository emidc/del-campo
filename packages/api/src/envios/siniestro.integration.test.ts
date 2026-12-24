// El mail del próximo paso de un siniestro contra Postgres real, con datos sintéticos y un
// Gmail de mentira. Cada caso corre en una transacción revertida. Requiere DATABASE_URL.

import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import { cifrar } from '../correo/cifrado.ts'
import { PERMISO_DE_GMAIL } from '../correo/config.ts'
import { GmailDePrueba } from '../correo/testing.ts'
import type { Principal } from '../session/admission.ts'
import type { DependenciasDeEnvio } from './mail.ts'
import { enviarMailDeSiniestroCon, prepararMailDeSiniestroCon } from './siniestro.ts'

const databaseUrl = process.env.DATABASE_URL
if (databaseUrl === undefined || databaseUrl === '') {
  throw new Error('DATABASE_URL no está configurada: el mail de siniestros requiere PostgreSQL real.')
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
const MJC = 'mjc@delcamposeguros.com'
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

/**
 * Ana es la asegurada, con un mail. Su siniestro de choque está en Denuncia, con los dos
 * primeros requisitos cumplidos: falta presentar la denuncia. Laura es la gestora de la
 * compañía y Lucas el liquidador, cargado con el mail a mano. Pilar tiene su Gmail conectado.
 */
const sembrar = async (tx: postgres.TransactionSql) => {
  const pilar = await integrante(tx, PILAR, 'Pilar Sintética')
  await integrante(tx, MJC, null)
  await tx`
    insert into communication.mailbox (user_id, email_address, refresh_token, label_id, history_id, status, last_sync_at, scopes)
    values (${pilar}, ${PILAR}, ${cifrar(`rt-${PILAR}`, CLAVE)}, 'Label_7', '1000', 'ACTIVE', now(), ${[PERMISO_DE_GMAIL]}::text[])`

  const ana = id(await tx<{ id: string }[]>`insert into party (kind) values ('PERSON') returning id`)
  await tx`insert into person_profile (party_id, first_name, last_name) values (${ana}, 'Ana', 'Sintética')`
  await tx`insert into contact_point (party_id, channel, value, normalized_value, is_primary) values (${ana}, 'EMAIL', 'Ana@Test.com', 'ana@test.com', true)`
  const laura = id(await tx<{ id: string }[]>`insert into party (kind) values ('PERSON') returning id`)
  await tx`insert into person_profile (party_id, first_name, last_name) values (${laura}, 'Laura', 'Gestora')`
  await tx`insert into contact_point (party_id, channel, value, normalized_value) values (${laura}, 'EMAIL', 'laura@aseguradora.test', 'laura@aseguradora.test')`

  const caso = id(await tx<{ id: string }[]>`
    insert into service_case (kind, title, party_id, assigned_user_id, created_by_user_id, status)
    values ('SINIESTRO', 'Choque', ${ana}, ${pilar}, ${pilar}, 'EN_CURSO') returning id`)
  await tx`update claim set event_type = 'CHOQUE', occurred_on = '2026-12-10', location = 'Mendoza' where service_case_id = ${caso}`
  await tx`
    update service_case_requirement set done_at = now(), done_by_user_id = ${pilar}
    where service_case_id = ${caso} and stage = 'DENUNCIA' and position in (1, 2)`
  const gestora = id(await tx<{ id: string }[]>`
    insert into service_case_contact (service_case_id, role, name, party_id) values (${caso}, 'GESTOR', 'Laura Gestora', ${laura}) returning id`)
  await tx`insert into service_case_contact (service_case_id, role, name, contact) values (${caso}, 'LIQUIDADOR', 'Lucas', 'lucas@liquida.test · 261 555 0000')`
  const denuncia = id(await tx<{ id: string }[]>`
    select id from service_case_requirement where service_case_id = ${caso} and name = 'Denuncia presentada a la compañía'`)
  return { pilar, ana, caso, gestora, denuncia }
}

const dependencias = (tx: postgres.TransactionSql, gmail: GmailDePrueba): DependenciasDeEnvio => ({
  sql: tx,
  clave: CLAVE,
  tokenDeAcceso: () => Promise.resolve('at'),
  gmail: () => gmail,
})

describe('El mail del próximo paso del siniestro', () => {
  it('propone escribirle al gestor por la denuncia, con los mails de cada destinatario', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const mail = await prepararMailDeSiniestroCon(dependencias(tx, new GmailDePrueba(PILAR)), principal(PILAR), m.caso, null, null, '2026-12-24')
      assert.equal(mail.estado, 'LISTO')
      assert.equal(mail.paso.que, 'Cargar la denuncia en la web de la compañía y escribirle al gestor')
      assert.equal(mail.paso.requisito?.id, m.denuncia)
      assert.deepEqual(
        mail.opciones.map((o) => [o.destinatario, o.mails]),
        [
          ['ASEGURADO', ['ana@test.com']],
          ['GESTOR', ['laura@aseguradora.test']],
          ['LIQUIDADOR', ['lucas@liquida.test']],
        ],
      )
      assert.equal(mail.para, 'GESTOR', 'la denuncia va al gestor')
      assert.equal(mail.asunto, 'SINIESTRO ANA SINTÉTICA (choque)')
      assert.match(mail.cuerpo, /^Hola, Laura\./)
      assert.match(mail.cuerpo, /Saludos,\nPilar Sintética\nDel Campo Broker$/)

      const alAsegurado = await prepararMailDeSiniestroCon(dependencias(tx, new GmailDePrueba(PILAR)), principal(PILAR), m.caso, 'ASEGURADO', null, '2026-12-24')
      assert.equal(alAsegurado.estado, 'LISTO')
      assert.match(alAsegurado.cuerpo, /^Hola, Ana\./)

      assert.deepEqual(await prepararMailDeSiniestroCon(dependencias(tx, new GmailDePrueba(PILAR)), principal(MJC), m.caso, null), { estado: 'SIN_CONECTAR' })
    })
  })

  it('ofrece pedir la revisión sólo con la compañía pronunciada, y va al liquidador', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const pedir = () => prepararMailDeSiniestroCon(dependencias(tx, new GmailDePrueba(PILAR)), principal(PILAR), m.caso, null, 'REVISION', '2026-12-24')
      assert.deepEqual(await pedir(), { estado: 'NO_CORRESPONDE' })
      await tx`
        update service_case_requirement set done_at = now(), done_by_user_id = ${m.pilar}
        where service_case_id = ${m.caso} and (stage in ('DENUNCIA', 'DOCUMENTACION', 'INSPECCION') or name = 'Liquidación o rechazo de la compañía')`
      for (const etapa of ['DOCUMENTACION', 'INSPECCION', 'LIQUIDACION']) await tx`update service_case set claim_stage = ${etapa} where id = ${m.caso}`
      const mail = await pedir()
      assert.equal(mail.estado, 'LISTO')
      assert.equal(mail.para, 'LIQUIDADOR')
      assert.match(mail.cuerpo, /^Hola, Lucas\.\n\nRevisamos la liquidación/)
    })
  })

  it('sale del Gmail de quien envía, queda en los correos del siniestro y no como nota, y cumple el requisito', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const gmail = new GmailDePrueba(PILAR)
      const resultado = await enviarMailDeSiniestroCon(dependencias(tx, gmail), principal(PILAR), {
        siniestroId: m.caso,
        destinatario: 'GESTOR',
        para: ['Laura@aseguradora.test'],
        asunto: 'Denuncia de siniestro',
        cuerpo: 'Hola, Laura.\r\nTe paso la denuncia.',
        cumplir: m.denuncia,
        adjuntos: [{ nombre: 'denuncia.pdf', tipo: 'application/pdf', contenido: Buffer.from('pdf') }],
      })
      assert.equal(resultado.estado, 'ENVIADO')
      assert.deepEqual(resultado.sinRegistrar, [])
      assert.deepEqual(gmail.enviados, [{ para: 'laura@aseguradora.test', asunto: 'Denuncia de siniestro', cuerpo: 'Hola, Laura.\r\nTe paso la denuncia.', adjuntos: [{ nombre: 'denuncia.pdf', tipo: 'application/pdf', contenido: 'pdf' }] }])

      const [hilo] = await tx<{ party_id: string; service_case_id: string }[]>`
        select party_id, service_case_id from communication.email_thread where id = ${resultado.hiloId}`
      assert.equal(hilo?.party_id, m.ana)
      assert.equal(hilo.service_case_id, m.caso, 'el hilo queda en los correos del siniestro')

      const eventos = await tx<{ kind: string; body: string }[]>`
        select kind, body from service_case_event where service_case_id = ${m.caso} order by created_at, id`
      assert.ok(!eventos.some((e) => e.kind === 'NOTA'), 'las notas son sólo para notas')
      assert.ok(eventos.some((e) => e.kind === 'REQUISITO' && e.body === 'Cumplido: Denuncia presentada a la compañía'))
      const [k] = await tx<{ hoy: boolean }[]>`select last_contact_on = current_date as hoy from service_case_contact where id = ${m.gestora}`
      assert.equal(k?.hoy, true, 'el último contacto de la gestora es hoy')
    })
  })

  it('sin marcar el requisito, el mail queda en los correos y el requisito sigue pendiente', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const pedido = { siniestroId: m.caso, destinatario: 'GESTOR' as const, para: ['laura@aseguradora.test'], asunto: 'Denuncia', cuerpo: 'Texto', cumplir: null }
      const resultado = await enviarMailDeSiniestroCon(dependencias(tx, new GmailDePrueba(PILAR)), principal(PILAR), pedido)
      assert.equal(resultado.estado, 'ENVIADO')
      const [r] = await tx<{ pendiente: boolean }[]>`select done_at is null as pendiente from service_case_requirement where id = ${m.denuncia}`
      assert.equal(r?.pendiente, true)
      const hilos = await tx`select 1 from communication.email_thread where service_case_id = ${m.caso}`
      assert.equal(hilos.length, 1)
    })
  })

  it('si el mail sale y no se puede registrar, dice que salió y qué quedó sin registrar', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const gmail = new GmailDePrueba(PILAR)
      gmail.hilo = () => Promise.reject(new Error('Gmail no devolvió el hilo'))
      await tx`alter table service_case_event add constraint prueba_sin_requisitos check (kind <> 'REQUISITO') not valid`
      const resultado = await enviarMailDeSiniestroCon(dependencias(tx, gmail), principal(PILAR), {
        siniestroId: m.caso,
        destinatario: 'GESTOR',
        para: ['laura@aseguradora.test'],
        asunto: 'Denuncia',
        cuerpo: 'Texto',
        cumplir: m.denuncia,
      })
      assert.deepEqual(resultado, { estado: 'ENVIADO', hiloId: null, sinRegistrar: ['CORREO', 'SEGUIMIENTO'] })
      assert.equal(gmail.enviados.length, 1, 'salió una sola vez')
      const [r] = await tx<{ pendiente: boolean }[]>`select done_at is null as pendiente from service_case_requirement where id = ${m.denuncia}`
      assert.equal(r?.pendiente, true)
    })
  })

  it('no envía sin destinatario válido ni a un siniestro cerrado', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const gmail = new GmailDePrueba(PILAR)
      const pedido = { siniestroId: m.caso, destinatario: 'ASEGURADO' as const, para: ['no-es-un-mail'], asunto: 'Hola', cuerpo: 'Texto' }
      assert.deepEqual(await enviarMailDeSiniestroCon(dependencias(tx, gmail), principal(PILAR), pedido), { estado: 'DESTINATARIO' })
      const grande = { nombre: 'fotos.zip', tipo: 'application/zip', contenido: Buffer.alloc(4 * 1024 * 1024 + 1) }
      assert.deepEqual(await enviarMailDeSiniestroCon(dependencias(tx, gmail), principal(PILAR), { ...pedido, para: ['ana@test.com'], adjuntos: [grande] }), { estado: 'ADJUNTOS' })
      await tx`update service_case set status = 'CERRADA', closed_at = now() where id = ${m.caso}`
      assert.deepEqual(await enviarMailDeSiniestroCon(dependencias(tx, gmail), principal(PILAR), { ...pedido, para: ['ana@test.com'] }), { estado: 'CERRADO' })
      assert.deepEqual(gmail.enviados, [])
    })
  })
})
