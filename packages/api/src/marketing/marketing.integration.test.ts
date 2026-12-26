// La vista Marketing contra Postgres real, con datos sintéticos y cada caso en una transacción
// revertida: lo que lee de la cartera, lo que guarda el equipo y los momentos por mail.
// Requiere DATABASE_URL con 0060 aplicada.

import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import { cifrar } from '../correo/cifrado.ts'
import { PERMISO_DE_GMAIL } from '../correo/config.ts'
import { GmailDePrueba } from '../correo/testing.ts'
import { enviarMailDeMomentoCon, prepararMailDeMomentoCon } from '../envios/momentos.ts'
import { autosParaLlamarCon } from '../renovaciones/para-llamar.ts'
import type { Principal } from '../session/admission.ts'
import { guardarPermisoCon, guardarUmbralCon, marcarMomentoCon, marketingCon, noContactarCon, seguirOportunidadCon } from './marketing.ts'

const databaseUrl = process.env.DATABASE_URL
if (databaseUrl === undefined || databaseUrl === '') {
  throw new Error('DATABASE_URL no está configurada: la vista Marketing requiere PostgreSQL real.')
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

const VGV = 'vgv-marketing@sintetico.test'
const CLAVE = randomBytes(32)
const quien: Principal = { sub: `sub-${VGV}`, email: VGV, displayName: null }
/** Un día relativo a hoy, para que el test no envejezca. */
const dia = (dias: number): string => new Date(Date.now() + dias * 86_400_000).toISOString().slice(0, 10)

const id = (filas: readonly { id: string }[]): string => {
  const [fila] = filas
  if (fila === undefined) throw new Error('sin fila')
  return fila.id
}

interface Mundo {
  readonly ana: string
  readonly bodega: string
  readonly polizaDeAna: string
  readonly polizaDeBodega: string
  readonly anulada: string
}

/**
 * Ana es persona, cumple mañana y tiene un auto (primera póliza recién cargada). Bodega es
 * empresa con Incendio y sin RC general, una renovación con 60 % de aumento y una póliza
 * anulada hace diez días. Victoria tiene su Gmail conectado.
 */
const sembrar = async (tx: postgres.TransactionSql): Promise<Mundo> => {
  const usuario = id(await tx<{ id: string }[]>`
    insert into app_user (email, status, auth_provider, role, display_name) values (${VGV}, 'ACTIVE', 'google', 'OPERADOR', 'Victoria González') returning id`)
  await tx`insert into user_credential (user_id, provider, subject) values (${usuario}, 'google', ${`sub-${VGV}`})`
  await tx`
    insert into communication.mailbox (user_id, email_address, refresh_token, label_id, history_id, status, last_sync_at, scopes)
    values (${usuario}, ${VGV}, ${cifrar('rt', CLAVE)}, 'Label_1', '1', 'ACTIVE', now(), ${[PERMISO_DE_GMAIL]}::text[])`

  const ana = id(await tx<{ id: string }[]>`insert into party (kind) values ('PERSON') returning id`)
  await tx`insert into person_profile (party_id, first_name, last_name, birth_date) values (${ana}, 'Ana', 'Sintética', '1990-12-23')`
  await tx`insert into contact_point (party_id, channel, value, normalized_value) values (${ana}, 'EMAIL', 'ana@sintetico.test', 'ana@sintetico.test')`
  const bodega = id(await tx<{ id: string }[]>`insert into party (kind) values ('ORGANIZATION') returning id`)
  await tx`insert into organization_profile (party_id, legal_name) values (${bodega}, 'Bodega Sintética SA')`

  const org = id(await tx<{ id: string }[]>`insert into party (kind) values ('ORGANIZATION') returning id`)
  await tx`insert into organization_profile (party_id, legal_name) values (${org}, 'Aseguradora Sintética SA')`
  const aseguradora = id(await tx<{ id: string }[]>`insert into insurer (organization_party_id, canonical_name) values (${org}, 'Sintética') returning id`)
  const poliza = async (
    numero: string,
    tomador: string,
    riesgo: string,
    desde: string,
    hasta: string,
    premio: number,
    { estado = 'ACTIVE', renueva = null as string | null } = {},
  ): Promise<string> => {
    const p = id(await tx<{ id: string }[]>`
      insert into policy (insurer_id, policy_number, renewed_from_policy_id) values (${aseguradora}, ${numero}, ${renueva}) returning id`)
    await tx`
      insert into policy_version (policy_id, version_number, effective_from, holder_party_id, product_reference, term_start_date, term_end_date,
        renewal_mode, premium, currency, status)
      values (${p}, 1, ${desde}, ${tomador}, ${riesgo}, ${desde}, ${hasta}, 'MANUAL', ${premio}, 'ARS', ${estado})`
    return p
  }
  const polizaDeAna = await poliza('MK-1', ana, 'Automotor', dia(-6), dia(180), 50000)
  const vieja = await poliza('MK-2', bodega, 'Incendio', dia(-385), dia(-20), 100000, { estado: 'RENEWED' })
  const polizaDeBodega = await poliza('MK-3', bodega, 'Incendio', dia(-20), dia(345), 160000, { renueva: vieja })
  const anulada = await poliza('MK-4', bodega, 'Robo', dia(-200), dia(165), 1000, { estado: 'CANCELLED' })
  await tx`
    insert into audit_event (actor_user_id, origin, action, object_type, object_id, outcome)
    values (${usuario}, 'app', 'policy.cancel', 'policy', ${anulada}, 'ok')`
  // La bodega es cliente de antes: su primera póliza se cargó hace un año.
  await tx`update policy set created_at = now() - interval '1 year' where id in (${vieja}, ${polizaDeBodega}, ${anulada})`
  return { ana, bodega, polizaDeAna, polizaDeBodega, anulada }
}

describe('vista Marketing', () => {
  it('arma momentos, en riesgo, oportunidades y resultados con la cartera que ve la persona', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const hoy = new Date().toISOString().slice(0, 10)
      // Ana cumple mañana, sea cuando sea que corra el test.
      const manana = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)
      await tx`update person_profile set birth_date = ${`1990-${manana.slice(5)}`}::date where party_id = ${m.ana}`

      const vista = await marketingCon(tx, quien, hoy)
      assert.equal(vista.umbral, 40)
      assert.deepEqual(vista.cumpleanos.map((c) => [c.partyId, c.polizaId]), [[m.ana, m.polizaDeAna]])
      assert.deepEqual(vista.bienvenidas.map((b) => b.partyId), [m.ana], 'Bodega es cliente de antes')
      const senales = vista.enRiesgo.filter((r) => r.partyId === m.bodega).map((r) => r.senal).sort()
      assert.deepEqual(senales, ['AUMENTO', 'PERDIDA'])
      assert.ok(!vista.oportunidades.some((o) => o.partyId === m.bodega), 'a un cliente en riesgo no se le ofrece nada')
      const deAna = vista.oportunidades.find((o) => o.partyId === m.ana)
      assert.equal(deAna?.tipo, 'AUTO_SIN_HOGAR')
      assert.equal(deAna.estado, 'NUEVA')
      assert.equal(vista.resultados.alcance.conMail >= 1, true)
    })
  })

  it('un auto por vencer entra en «Autos para llamar» mientras tiene un siniestro abierto', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const auto = { policyId: m.polizaDeAna, productReference: 'Automotor', state: 'PENDIENTE' as const, termStartDate: dia(-6), termEndDate: dia(180), premium: '50000', currency: 'ARS', successor: null }
      const marcados = async () => [...(await autosParaLlamarCon(tx, quien, [auto]))]
      assert.deepEqual(await marcados(), [])
      const caso = id(await tx<{ id: string }[]>`
        insert into service_case (kind, title, party_id, policy_id, created_by_user_id)
        select 'SINIESTRO', 'Choque', ${m.ana}, ${m.polizaDeAna}, id from app_user where email = ${VGV} returning id`)
      assert.deepEqual(await marcados(), [[m.polizaDeAna, { motivo: 'SINIESTRO' }]])
      await tx`update service_case set status = 'CERRADA', closed_at = now() where id = ${caso}`
      assert.deepEqual(await marcados(), [])
    })
  })

  it('guarda permiso, no contactar, el seguimiento de una oportunidad y el umbral', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      assert.equal(await guardarPermisoCon(tx, quien, m.ana, 'si', 'EMAIL', dia(-1)), 'guardado')
      assert.equal(await guardarPermisoCon(tx, quien, m.ana, 'si', 'PALOMA', dia(-1)), 'invalido')
      assert.equal(await guardarUmbralCon(tx, quien, '70 %'), 'guardado')
      assert.equal(await guardarUmbralCon(tx, quien, '0'), 'invalido')

      const base = { partyId: m.ana, tipo: 'AUTO_SIN_HOGAR', itemId: '', motivo: '', polizaId: '' }
      assert.equal(await seguirOportunidadCon(tx, quien, { ...base, estado: 'OFRECIDA' }), 'guardado')
      assert.equal(await seguirOportunidadCon(tx, quien, { ...base, estado: 'DESCARTADA' }), 'invalido', 'descartar pide el motivo')
      assert.equal(
        await seguirOportunidadCon(tx, quien, { ...base, tipo: 'EMPRESA_SIN_RC', estado: 'OFRECIDA' }),
        'esperar',
        'una oferta por cliente cada 60 días',
      )
      assert.equal(await seguirOportunidadCon(tx, quien, { ...base, estado: 'OFRECIDA' }), 'guardado', 'la misma se puede volver a marcar')
      assert.equal(await seguirOportunidadCon(tx, quien, { ...base, estado: 'GANADA' }), 'invalido', 'ganar pide la póliza')

      const hoy = new Date().toISOString().slice(0, 10)
      let vista = await marketingCon(tx, quien, hoy)
      assert.equal(vista.umbral, 70)
      assert.ok(!vista.enRiesgo.some((r) => r.senal === 'AUMENTO'), 'con 70 %, el 60 % no alcanza')
      const deAna = vista.oportunidades.find((o) => o.partyId === m.ana)
      assert.equal(deAna?.estado, 'OFRECIDA')
      assert.equal(deAna.permiso, true)
      assert.equal(deAna.actualizada?.por, 'Victoria González')
      assert.notEqual(deAna.esperarHasta, null)

      assert.equal(await seguirOportunidadCon(tx, quien, { ...base, estado: 'GANADA', polizaId: m.polizaDeAna }), 'guardado')
      assert.equal(await noContactarCon(tx, quien, m.bodega, true), 'guardado')
      vista = await marketingCon(tx, quien, hoy)
      assert.ok(!vista.oportunidades.some((o) => o.partyId === m.ana), 'la ganada sale de la lista')
      assert.equal(vista.resultados.conversion.find((c) => c.nombre === 'Auto sin hogar')?.de, 1)
    })
  })

  it('la bienvenida sale por mail con su texto y queda registrada; un cumpleaños marcado a mano sale de la lista', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const gmail = new GmailDePrueba(VGV)
      const deps = { sql: tx, clave: CLAVE, tokenDeAcceso: () => Promise.resolve('at'), gmail: () => gmail }
      const mail = await prepararMailDeMomentoCon(deps, quien, m.polizaDeAna, 'BIENVENIDA')
      assert.equal(mail.estado, 'LISTO')
      assert.equal(mail.asunto, 'Te damos la bienvenida a Del Campo Broker')
      assert.match(mail.cuerpo, /^Hola, Ana:/)
      assert.match(mail.cuerpo, /automotor con Sintética \(n\.º MK-1\)/)
      assert.match(mail.cuerpo, /dentro de los 3 días/)
      assert.match(mail.cuerpo, /\+54 9 261 244-3475/)

      const enviado = await enviarMailDeMomentoCon(deps, quien, { polizaId: m.polizaDeAna, para: 'ana@sintetico.test', asunto: mail.asunto, cuerpo: mail.cuerpo }, 'BIENVENIDA')
      assert.equal(enviado.estado, 'ENVIADO')
      const cumple = await prepararMailDeMomentoCon(deps, quien, m.polizaDeAna, 'CUMPLEANOS')
      assert.equal(cumple.estado, 'LISTO')
      assert.equal(cumple.asunto, '¡Feliz cumpleaños, Ana!')
      assert.deepEqual(cumple.envios, [], 'la bienvenida no cuenta como saludo de cumpleaños')

      const manana = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)
      await tx`update person_profile set birth_date = ${`1990-${manana.slice(5)}`}::date where party_id = ${m.ana}`
      assert.equal(await marcarMomentoCon(tx, quien, m.polizaDeAna, 'CUMPLEANOS'), 'guardado')

      const hoy = new Date().toISOString().slice(0, 10)
      const vista = await marketingCon(tx, quien, hoy)
      assert.deepEqual(vista.bienvenidas, [])
      assert.deepEqual(vista.cumpleanos, [])

      // Cliente desde hace 3 años, mañana.
      await tx`update policy_version set term_start_date = ${`${String(Number(manana.slice(0, 4)) - 3)}-${manana.slice(5)}`}::date where policy_id = ${m.polizaDeAna}`
      const conAniversario = await marketingCon(tx, quien, hoy)
      assert.deepEqual(conAniversario.aniversarios.map((a) => [a.partyId, a.anios, a.polizaId]), [[m.ana, 3, m.polizaDeAna]])
      const aniversario = await prepararMailDeMomentoCon(deps, quien, m.polizaDeAna, 'ANIVERSARIO')
      assert.equal(aniversario.estado, 'LISTO')
      assert.equal(aniversario.asunto, '¡3 años con Del Campo Broker!')
      assert.equal(await marcarMomentoCon(tx, quien, m.polizaDeAna, 'ANIVERSARIO'), 'guardado')
      assert.deepEqual((await marketingCon(tx, quien, hoy)).aniversarios, [])

      const filas = await tx<{ reason: string; channel: string }[]>`
        select reason, channel from communication.policy_delivery where policy_id = ${m.polizaDeAna} order by sent_at`
      assert.deepEqual(filas.map((f) => [f.reason, f.channel]), [['BIENVENIDA', 'EMAIL'], ['CUMPLEANOS', 'OTRO'], ['ANIVERSARIO', 'OTRO']])
    })
  })
})

