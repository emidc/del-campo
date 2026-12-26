// El mail del próximo paso de una renovación contra Postgres real, con datos sintéticos y un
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
import { setRenewalRequirement } from '@del-campo/db'

import { conDatos } from '../acceso/datos.ts'
import { controlDePolizaCon } from '../renovaciones/control.ts'
import { enviarMailDePasoDeRenovacionCon, prepararMailDePasoDeRenovacionCon, prepararReclamoDePolizaCon } from './paso-de-renovacion.ts'

const databaseUrl = process.env.DATABASE_URL
if (databaseUrl === undefined || databaseUrl === '') {
  throw new Error('DATABASE_URL no está configurada: el mail de renovaciones requiere PostgreSQL real.')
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

/** Ana renueva un automotor manual con la Aseguradora Sintética, que tiene una gestora con mail. */
const sembrar = async (tx: postgres.TransactionSql) => {
  const pilar = await integrante(tx, PILAR, 'Pilar Sintética')
  await tx`
    insert into communication.mailbox (user_id, email_address, refresh_token, label_id, history_id, status, last_sync_at, scopes)
    values (${pilar}, ${PILAR}, ${cifrar(`rt-${PILAR}`, CLAVE)}, 'Label_7', '1000', 'ACTIVE', now(), ${[PERMISO_DE_GMAIL]}::text[])`
  const ana = id(await tx<{ id: string }[]>`insert into party (kind) values ('PERSON') returning id`)
  await tx`insert into person_profile (party_id, first_name, last_name) values (${ana}, 'Ana', 'Sintética')`
  await tx`insert into contact_point (party_id, channel, value, normalized_value, is_primary) values (${ana}, 'EMAIL', 'Ana@Test.com', 'ana@test.com', true)`
  const compania = id(await tx<{ id: string }[]>`insert into party (kind) values ('ORGANIZATION') returning id`)
  const insurer = id(await tx<{ id: string }[]>`
    insert into insurer (organization_party_id, canonical_name) values (${compania}, 'Aseguradora Sintética') returning id`)
  await tx`insert into insurer_handler (party_id, name, email, created_by_user_id) values (${compania}, 'Laura Gestora', 'laura@aseguradora.test', ${pilar})`
  const poliza = id(await tx<{ id: string }[]>`insert into policy (insurer_id, policy_number) values (${insurer}, 'SINT-1') returning id`)
  await tx`
    insert into policy_version (policy_id, version_number, effective_from, holder_party_id, term_start_date, term_end_date, renewal_mode, source_event_type, product_reference)
    values (${poliza}, 1, '2026-02-10', ${ana}, '2026-02-10', '2027-02-10', 'MANUAL', 'ISSUANCE', 'Automotor')`
  const caso = id(await tx<{ id: string }[]>`
    insert into service_case (kind, title, party_id, policy_id, due_date, assigned_user_id, created_by_user_id)
    values ('RENOVACION', 'Renovación', ${ana}, ${poliza}, '2027-02-10', ${pilar}, ${pilar}) returning id`)
  const aviso = id(await tx<{ id: string }[]>`
    select id from service_case_requirement where service_case_id = ${caso} and name = 'Cliente avisado del vencimiento'`)
  return { pilar, ana, insurer, poliza, caso, aviso }
}

const dependencias = (tx: postgres.TransactionSql, gmail: GmailDePrueba): DependenciasDeEnvio => ({
  sql: tx,
  clave: CLAVE,
  tokenDeAcceso: () => Promise.resolve('at'),
  gmail: () => gmail,
})

describe('El mail del próximo paso de la renovación', () => {
  it('empieza por el aviso al cliente y sugiere el mail de la gestora sin ponerlo solo', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const mail = await prepararMailDePasoDeRenovacionCon(dependencias(tx, new GmailDePrueba(PILAR)), principal(PILAR), m.caso, null, null, '2026-12-25')
      assert.equal(mail.estado, 'LISTO')
      assert.equal(mail.para, 'CLIENTE')
      assert.equal(mail.paso.requisito?.id, m.aviso)
      assert.deepEqual(
        mail.opciones.map((o) => [o.destinatario, o.mails, o.sugeridos]),
        [
          ['CLIENTE', ['ana@test.com'], []],
          ['COMPANIA', [], [{ mail: 'laura@aseguradora.test', nombre: 'Laura Gestora' }]],
        ],
      )
      assert.match(mail.cuerpo, /^Hola, Ana\.\n\nTe escribo por tu póliza de automotor con Aseguradora Sintética \(n\.º SINT-1\), que vence el 10\/02\/2027\./)
      assert.match(mail.cuerpo, /Saludos,\nPilar Sintética\nDel Campo Broker$/)
      const prorroga = await prepararMailDePasoDeRenovacionCon(dependencias(tx, new GmailDePrueba(PILAR)), principal(PILAR), m.caso, null, 'PRORROGA', '2026-12-25')
      assert.deepEqual(prorroga, { estado: 'NO_CORRESPONDE' })
    })
  })

  it('sale del Gmail de quien envía, queda en los correos de la gestión, cumple el requisito y avanza la etapa', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const gmail = new GmailDePrueba(PILAR)
      const deps = dependencias(tx, gmail)
      const resultado = await enviarMailDePasoDeRenovacionCon(deps, principal(PILAR), {
        gestionId: m.caso,
        para: ['ana@test.com'],
        asunto: 'Renovación',
        cuerpo: 'Hola, Ana.',
        cumplir: m.aviso,
      })
      assert.equal(resultado.estado, 'ENVIADO')
      assert.deepEqual(resultado.sinRegistrar, [])
      assert.equal(gmail.enviados.length, 1)
      const [hilo] = await tx<{ party_id: string; service_case_id: string }[]>`
        select party_id, service_case_id from communication.email_thread where id = ${resultado.hiloId}`
      assert.deepEqual({ ...hilo }, { party_id: m.ana, service_case_id: m.caso })
      const [r] = await tx<{ hecho: boolean }[]>`select done_at is not null as hecho from service_case_requirement where id = ${m.aviso}`
      assert.equal(r?.hecho, true)
      // Sigue la revisión de la póliza, que se resuelve adentro: no hay mail para preparar.
      assert.deepEqual(await prepararMailDePasoDeRenovacionCon(deps, principal(PILAR), m.caso, null), { estado: 'NO_CORRESPONDE' })
    })
  })

  it('no envía a una gestión cerrada ni desde una gestión que no es de renovación', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const gmail = new GmailDePrueba(PILAR)
      const pedido = { gestionId: m.caso, para: ['ana@test.com'], asunto: 'Hola', cuerpo: 'Texto' }
      const otra = id(await tx<{ id: string }[]>`
        insert into service_case (kind, title, party_id, assigned_user_id, created_by_user_id)
        values ('ENDOSO', 'Endoso', ${m.ana}, ${m.pilar}, ${m.pilar}) returning id`)
      assert.deepEqual(await enviarMailDePasoDeRenovacionCon(dependencias(tx, gmail), principal(PILAR), { ...pedido, gestionId: otra }), { estado: 'INEXISTENTE' })
      await tx`update service_case set status = 'CERRADA', closed_at = now() where id = ${m.caso}`
      assert.deepEqual(await enviarMailDePasoDeRenovacionCon(dependencias(tx, gmail), principal(PILAR), pedido), { estado: 'CERRADO' })
      assert.deepEqual(gmail.enviados, [])
    })
  })

  it('controla la póliza nueva, le reclama a la compañía sin cumplir el paso y, ya controlada, nos toca enviarla', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const gmail = new GmailDePrueba(PILAR)
      const deps = dependencias(tx, gmail)
      const control = () => controlDePolizaCon(tx, principal(PILAR), m.caso)
      assert.equal((await control())?.nueva, null)
      const cubrir = async (poliza: string, desde: string, franquicia: string) => {
        await tx`
          insert into policy_coverage (policy_id, kind, coverage, deductible, effective_from, source_document, source_location, created_by_user_id)
          values (${poliza}, 'COBERTURA', 'Todo riesgo', ${franquicia}, ${desde}, 'Póliza.pdf', 'pág. 2', ${m.pilar})`
      }
      const nueva = id(await tx<{ id: string }[]>`
        insert into policy (insurer_id, policy_number, renewed_from_policy_id) values (${m.insurer}, 'SINT-2', ${m.poliza}) returning id`)
      await tx`
        insert into policy_version (policy_id, version_number, effective_from, holder_party_id, term_start_date, term_end_date, renewal_mode, source_event_type, product_reference)
        values (${nueva}, 1, '2027-02-10', ${m.ana}, '2027-02-10', '2028-02-10', 'MANUAL', 'ISSUANCE', 'Automotor')`
      await cubrir(m.poliza, '2026-02-10', 'USD 500')
      await cubrir(nueva, '2027-02-10', 'USD 5.000')
      const franquicia = (await control())?.nueva?.comparacion.revisar[0]
      assert.equal(franquicia?.aviso, 'Franquicia más alta')

      // Antes del paso de control no hay nada para reclamar.
      assert.deepEqual(await prepararReclamoDePolizaCon(deps, principal(PILAR), m.caso, [franquicia.clave]), { estado: 'NO_CORRESPONDE' })
      await tx`
        update service_case_requirement set done_at = now(), done_by_user_id = ${m.pilar}
        where service_case_id = ${m.caso} and name not in ('Póliza nueva controlada contra lo acordado', 'Póliza nueva enviada al cliente')`
      const mail = await prepararReclamoDePolizaCon(deps, principal(PILAR), m.caso, [franquicia.clave])
      assert.equal(mail.estado, 'LISTO')
      assert.match(mail.asunto, /SINT-2/)
      assert.match(mail.cuerpo, /Todo riesgo: franquicia: dice USD 5\.000\. La póliza anterior tenía: USD 500/)
      assert.deepEqual(mail.opciones.map((o) => [o.mails, o.sugeridos.map((g) => g.mail)]), [[[], ['laura@aseguradora.test']]])

      const enviado = await enviarMailDePasoDeRenovacionCon(deps, principal(PILAR), {
        gestionId: m.caso, para: ['laura@aseguradora.test'], asunto: mail.asunto, cuerpo: mail.cuerpo, reclamar: [franquicia.clave],
      })
      assert.equal(enviado.estado, 'ENVIADO')
      assert.deepEqual(enviado.sinRegistrar, [])
      const estado = async () => (await tx<{ status: string }[]>`select status from service_case where id = ${m.caso}`)[0]?.status
      assert.equal(await estado(), 'ESPERANDO_COMPANIA')
      const [evento] = await tx<{ body: string }[]>`select body from service_case_event where service_case_id = ${m.caso} and to_status = 'ESPERANDO_COMPANIA'`
      assert.equal(evento?.body, 'Reclamo por la póliza nueva: Todo riesgo: franquicia')
      const [paso] = await tx<{ id: string; hecho: boolean }[]>`
        select id, done_at is not null as hecho from service_case_requirement
        where service_case_id = ${m.caso} and name = 'Póliza nueva controlada contra lo acordado'`
      assert.equal(paso?.hecho, false)
      await conDatos(tx, principal(PILAR), (t) => setRenewalRequirement(t, m.caso, paso.id, 'CUMPLIDO'))
      assert.equal(await estado(), 'EN_CURSO')
    })
  })
})
