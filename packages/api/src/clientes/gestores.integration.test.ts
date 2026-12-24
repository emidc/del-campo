// Gestores de cada compañía: por `conDatos`, como `broker_app`, con RLS decidiendo. Contra
// Postgres real, con datos sintéticos y cada caso en una transacción revertida. Requiere
// DATABASE_URL con 0067 aplicada.

import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import { AccesoDenegado } from '../acceso/datos.ts'
import type { Principal } from '../session/admission.ts'
import { eliminarGestorCon, gestoresDeCompaniaCon, gestoresDelSiniestroCon, guardarGestorCon } from './gestores.ts'

const databaseUrl = process.env.DATABASE_URL
if (databaseUrl === undefined || databaseUrl === '') {
  throw new Error('DATABASE_URL no está configurada: los gestores de las compañías requieren PostgreSQL real.')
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

const quien: Principal = { sub: 'sub-gestores', email: 'pilar@delcamposeguros.com', displayName: null }

const id = (filas: readonly { id: string }[]): string => {
  const fila = filas[0]
  if (fila === undefined) throw new Error('sin fila')
  return fila.id
}

/** Dos compañías con su aseguradora, una asegurada con su mail, y quien mira, del equipo con su Gmail. */
const sembrar = async (tx: postgres.TransactionSql, estado = 'ACTIVE') => {
  const usuario = id(await tx<{ id: string }[]>`
    insert into app_user (email, status, auth_provider, role, display_name)
    values ('pilar@delcamposeguros.com', ${estado}, 'google', 'OPERADOR', 'Pilar Sintética') returning id`)
  await tx`insert into user_credential (user_id, provider, subject) values (${usuario}, 'google', 'sub-gestores')`
  const casilla = id(await tx<{ id: string }[]>`
    insert into communication.mailbox (user_id, email_address, status) values (${usuario}, 'pilar@delcamposeguros.com', 'DISCONNECTED') returning id`)

  const compania = async (nombre: string) => {
    const parte = id(await tx<{ id: string }[]>`insert into party (kind, display_name_cache) values ('ORGANIZATION', ${nombre}) returning id`)
    const aseguradora = id(await tx<{ id: string }[]>`insert into insurer (organization_party_id, canonical_name) values (${parte}, ${nombre}) returning id`)
    return { parte, aseguradora }
  }
  const a = await compania('Aseguradora Sintética')
  const b = await compania('Otra Aseguradora')

  const ana = id(await tx<{ id: string }[]>`insert into party (kind) values ('PERSON') returning id`)
  await tx`insert into contact_point (party_id, channel, value, normalized_value, is_primary) values (${ana}, 'EMAIL', 'ana@test.com', 'ana@test.com', true)`

  let n = 0
  const siniestro = async (aseguradora: string, correos: readonly { de: string; nombre?: string; para: string[]; cc?: string[] }[]) => {
    const caso = id(await tx<{ id: string }[]>`
      insert into service_case (kind, title, party_id, created_by_user_id, status)
      values ('SINIESTRO', 'Choque', ${ana}, ${usuario}, 'EN_CURSO') returning id`)
    await tx`update claim set insurer_id = ${aseguradora} where service_case_id = ${caso}`
    if (correos.length === 0) return caso
    const hilo = id(await tx<{ id: string }[]>`
      insert into communication.email_thread (subject, party_id, linked_at, last_message_at, service_case_id)
      values ('Siniestro', ${ana}, now(), now(), ${caso}) returning id`)
    for (const c of correos) {
      n += 1
      await tx`
        insert into communication.email_message (email_thread_id, rfc_message_id, from_address, from_name, to_addresses, cc_addresses, sent_at, mailbox_id, gmail_message_id)
        values (${hilo}, ${`<m${String(n)}@test>`}, ${c.de}, ${c.nombre ?? null}, ${c.para}::text[], ${c.cc ?? []}::text[], ${new Date(Date.UTC(2026, 11, n))}, ${casilla}, ${`g${String(n)}`})`
    }
    return caso
  }

  const caso1 = await siniestro(a.aseguradora, [
    { de: 'pilar@delcamposeguros.com', para: ['Laura.G@aseguradora.test', 'ana@test.com'], cc: ['estudio@liquida.test', 'amigo@gmail.com'] },
    { de: 'laura.g@aseguradora.test', nombre: 'Laura Gestora', para: ['pilar@delcamposeguros.com'] },
  ])
  const caso2 = await siniestro(a.aseguradora, [{ de: 'pilar@delcamposeguros.com', para: ['siniestros@aseguradora.test'] }])
  const caso3 = await siniestro(b.aseguradora, [{ de: 'pilar@delcamposeguros.com', para: ['estudio@liquida.test'] }])
  await tx`insert into service_case_contact (service_case_id, role, name, contact) values (${caso1}, 'GESTOR', 'Laura Gestora', '261 555-1234')`
  await tx`insert into service_case_contact (service_case_id, role, name) values (${caso2}, 'GESTOR', 'Pablo Ruiz')`
  await tx`insert into service_case_contact (service_case_id, role, name, contact) values (${caso2}, 'LIQUIDADOR', 'Lucas', 'lucas@aseguradora.test')`
  const sinCompania = await siniestro(a.aseguradora, [])
  await tx`update claim set insurer_id = null where service_case_id = ${sinCompania}`
  return { a, b, usuario, caso1, caso3, sinCompania }
}

describe('gestores de las compañías', () => {
  it('sugiere a los gestores de los interlocutores y de los correos de sus siniestros', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const { gestores, sugeridos } = await gestoresDeCompaniaCon(tx, quien, m.a.parte)
      assert.equal(gestores.length, 0)
      assert.deepEqual(
        sugeridos.map((s) => [s.name, s.phone, s.email, s.claims]),
        [
          ['Laura Gestora', '261 555-1234', 'laura.g@aseguradora.test', 1],
          ['Siniestros', null, 'siniestros@aseguradora.test', 1],
          ['Pablo Ruiz', null, null, 1],
        ],
        'ni el equipo, ni la asegurada, ni el liquidador, ni una casilla gratuita',
      )
      assert.equal((await gestoresDeCompaniaCon(tx, quien, m.b.parte)).sugeridos.length, 0)
    })
  })

  it('el equipo suma, edita y elimina; un sugerido sumado ya no se sugiere', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const datos = { nombre: ' Laura   Gestora ', telefono: '261 555-1234', mail: 'Laura.G@aseguradora.test' }
      assert.equal(await guardarGestorCon(tx, quien, m.a.parte, '', datos), 'guardado')
      assert.equal(await guardarGestorCon(tx, quien, m.a.parte, '', { ...datos, nombre: 'Otra' }), 'repetido')
      assert.equal(await guardarGestorCon(tx, quien, m.a.parte, '', { ...datos, mail: 'mal' }), 'mail')

      const { gestores, sugeridos } = await gestoresDeCompaniaCon(tx, quien, m.a.parte)
      assert.deepEqual(
        gestores.map((g) => [g.name, g.phone, g.email]),
        [['Laura Gestora', '261 555-1234', 'laura.g@aseguradora.test']],
      )
      assert.ok(!sugeridos.some((s) => s.name === 'Laura Gestora'))
      const laura = gestores[0]
      assert.ok(laura !== undefined)

      const delSiniestro = await gestoresDelSiniestroCon(tx, quien, m.caso1)
      assert.deepEqual(delSiniestro.company, { partyId: m.a.parte, name: 'Aseguradora Sintética' })
      assert.deepEqual([...delSiniestro.handlers], [...gestores], 'se eligen desde el siniestro')
      assert.equal((await gestoresDelSiniestroCon(tx, quien, m.caso3)).handlers.length, 0)
      assert.deepEqual(await gestoresDelSiniestroCon(tx, quien, m.sinCompania), { company: null, handlers: [] })

      assert.equal(await guardarGestorCon(tx, quien, m.b.parte, laura.id, { ...datos, nombre: 'X' }), 'inexistente', 'no se edita desde otra compañía')
      assert.equal(await guardarGestorCon(tx, quien, m.a.parte, laura.id, { ...datos, telefono: '' }), 'guardado')
      assert.equal((await gestoresDeCompaniaCon(tx, quien, m.a.parte)).gestores[0]?.phone, null)

      assert.equal(await eliminarGestorCon(tx, quien, m.b.parte, laura.id), 'inexistente')
      assert.equal(await eliminarGestorCon(tx, quien, m.a.parte, laura.id), 'guardado')
      assert.equal((await gestoresDeCompaniaCon(tx, quien, m.a.parte)).gestores.length, 0)
      const auditoria = await tx`select 1 from audit_event where action = 'insurer_handler.delete' and object_id = ${laura.id}`
      assert.equal(auditoria.length, 1)
    })
  })

  it('sólo a una compañía se le suman gestores', async () => {
    await descartable(async (tx) => {
      await sembrar(tx)
      const empresa = id(await tx<{ id: string }[]>`insert into party (kind) values ('ORGANIZATION') returning id`)
      assert.equal(await guardarGestorCon(tx, quien, empresa, '', { nombre: 'Ana', telefono: '', mail: '' }), 'inexistente')
    })
  })

  it('una cuenta dada de baja no ve ni carga gestores', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx, 'INACTIVE')
      await assert.rejects(gestoresDeCompaniaCon(tx, quien, m.a.parte), AccesoDenegado)
      await assert.rejects(guardarGestorCon(tx, quien, m.a.parte, '', { nombre: 'Ana', telefono: '', mail: '' }), AccesoDenegado)
    })
  })
})
