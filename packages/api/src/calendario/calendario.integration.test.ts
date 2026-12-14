// Calendario interno contra Postgres real, con datos sintéticos: lo ve y lo edita todo el
// equipo, nunca un cliente del portal; los invitados lo ven en Inicio. Cada caso corre en
// una transacción revertida. Requiere DATABASE_URL.

import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'

import type { TeamEventInput } from '@del-campo/db'
import { createTeamEvent, deleteTeamEvent, getTeamEvent, listMyUpcomingTeamEvents, listTeamEvents, updateTeamEvent } from '@del-campo/db'
import postgres from 'postgres'

import { conDatos } from '../acceso/datos.ts'
import type { Principal } from '../session/admission.ts'

const databaseUrl = process.env.DATABASE_URL
if (databaseUrl === undefined || databaseUrl === '') {
  throw new Error('DATABASE_URL no está configurada: el calendario requiere PostgreSQL real.')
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

const VGV = 'vgv@delcamposeguros.com'
const MJC = 'mjc@delcamposeguros.com'
const CLIENTE = 'cliente@bodega.test'
const principal = (email: string): Principal => ({ sub: `sub-${email}`, email, displayName: null })

const integrante = async (tx: postgres.TransactionSql, email: string, rol: string, nombre: string): Promise<string> => {
  const [fila] = await tx<{ id: string }[]>`
    insert into app_user (email, status, auth_provider, role, display_name) values (${email}, 'ACTIVE', 'google', ${rol}, ${nombre}) returning id`
  if (fila === undefined) throw new Error('sin fila')
  await tx`insert into user_credential (user_id, provider, subject) values (${fila.id}, 'google', ${`sub-${email}`})`
  return fila.id
}

const VACACIONES = (invitados: string[]): TeamEventInput => ({
  kind: 'VACACIONES',
  title: 'Vacaciones de Victoria',
  startsOn: '2026-12-28',
  endsOn: '2027-01-08',
  startsAt: null,
  endsAt: null,
  note: null,
  guestUserIds: invitados,
})

describe('Calendario interno', () => {
  it('lo ve todo el equipo, en los días que ocupa, y los invitados lo tienen en Inicio', async () => {
    await descartable(async (tx) => {
      await integrante(tx, VGV, 'OPERADOR', 'Victoria González')
      const mjc = await integrante(tx, MJC, 'ADMINISTRADOR', 'Martín Juárez')
      const id = await conDatos(tx, principal(VGV), (t) => createTeamEvent(t, VACACIONES([mjc, mjc, '00000000-0000-4000-8000-000000000000'])))

      const evento = await conDatos(tx, principal(MJC), (t) => getTeamEvent(t, id))
      assert.ok(evento)
      assert.equal(evento.createdByName, 'Victoria González')
      assert.deepEqual(evento.guests, [{ userId: mjc, name: 'Martín Juárez' }], 'sin repetidos y sólo integrantes del equipo')
      assert.equal(evento.startsAt, null)

      const enero = await conDatos(tx, principal(MJC), (t) => listTeamEvents(t, '2027-01-01', '2027-01-31'))
      assert.deepEqual(enero.map((e) => e.id), [id], 'un evento que empezó en diciembre se ve en enero')
      assert.deepEqual(await conDatos(tx, principal(MJC), (t) => listTeamEvents(t, '2027-02-01', '2027-02-28')), [])

      assert.deepEqual((await conDatos(tx, principal(MJC), (t) => listMyUpcomingTeamEvents(t, '2026-12-13'))).map((e) => e.id), [id])
      assert.deepEqual(await conDatos(tx, principal(VGV), (t) => listMyUpcomingTeamEvents(t, '2026-12-13')), [], 'quien lo crea no está invitado')
      assert.deepEqual(await conDatos(tx, principal(MJC), (t) => listMyUpcomingTeamEvents(t, '2027-01-09')), [], 'ya terminó')
    })
  })

  it('cualquiera del equipo lo edita o lo borra, y queda quién lo cambió', async () => {
    await descartable(async (tx) => {
      await integrante(tx, VGV, 'OPERADOR', 'Victoria González')
      const mjc = await integrante(tx, MJC, 'OPERADOR', 'Martín Juárez')
      const id = await conDatos(tx, principal(VGV), (t) => createTeamEvent(t, VACACIONES([mjc])))

      await conDatos(tx, principal(MJC), (t) =>
        updateTeamEvent(t, id, { ...VACACIONES([]), kind: 'REUNION', title: 'Reunión de cartera', endsOn: '2026-12-28', startsAt: '10:00', endsAt: '11:30' }),
      )
      const editado = await conDatos(tx, principal(VGV), (t) => getTeamEvent(t, id))
      assert.ok(editado)
      assert.equal(editado.kind, 'REUNION')
      assert.equal(editado.startsAt, '10:00')
      assert.equal(editado.endsAt, '11:30')
      assert.equal(editado.updatedByName, 'Martín Juárez')
      assert.deepEqual(editado.guests, [])

      await conDatos(tx, principal(MJC), (t) => deleteTeamEvent(t, id))
      assert.equal(await conDatos(tx, principal(VGV), (t) => getTeamEvent(t, id)), null)
      await assert.rejects(conDatos(tx, principal(VGV), (t) => deleteTeamEvent(t, id)), /evento inexistente/)
    })
  })

  it('rechaza un evento que termina antes de empezar o con una sola hora', async () => {
    await descartable(async (tx) => {
      await integrante(tx, VGV, 'OPERADOR', 'Victoria González')
      const crear = (e: TeamEventInput) => conDatos(tx, principal(VGV), (t) => createTeamEvent(t, e))
      await assert.rejects(crear({ ...VACACIONES([]), endsOn: '2026-12-27' }), /termina antes de empezar/)
      await assert.rejects(crear({ ...VACACIONES([]), startsAt: '11:00', endsAt: '10:00' }), /termina antes de empezar/, 'con varios días, el horario es el de cada día')
      await assert.rejects(crear({ ...VACACIONES([]), startsAt: '11:00' }), /falta la hora/)
      await assert.rejects(crear({ ...VACACIONES([]), title: '  ' }), /nombre/)
    })
  })

  it('un cliente del portal no ve, ni crea, ni edita, ni borra eventos', async () => {
    await descartable(async (tx) => {
      await integrante(tx, VGV, 'OPERADOR', 'Victoria González')
      await integrante(tx, CLIENTE, 'CLIENTE', 'Cliente')
      const id = await conDatos(tx, principal(VGV), (t) => createTeamEvent(t, VACACIONES([])))
      const cliente = principal(CLIENTE)
      assert.deepEqual(await conDatos(tx, cliente, (t) => listTeamEvents(t, '2026-12-01', '2027-01-31')), [])
      assert.equal(await conDatos(tx, cliente, (t) => getTeamEvent(t, id)), null)
      await assert.rejects(conDatos(tx, cliente, (t) => updateTeamEvent(t, id, { ...VACACIONES([]), title: 'Cambiado' })), /evento inexistente/)
      await assert.rejects(conDatos(tx, cliente, (t) => deleteTeamEvent(t, id)), /evento inexistente/)
      assert.equal((await conDatos(tx, principal(VGV), (t) => getTeamEvent(t, id)))?.title, 'Vacaciones de Victoria')
      await tx`savepoint antes_de_crear`
      await assert.rejects(conDatos(tx, cliente, (t) => createTeamEvent(t, VACACIONES([]))), /row-level security/)
      await tx`rollback to savepoint antes_de_crear`
    })
  })

  it('borrar deja en la auditoría quién lo borró; una fecha que no existe no se guarda', async () => {
    await descartable(async (tx) => {
      const vgv = await integrante(tx, VGV, 'OPERADOR', 'Victoria González')
      const id = await conDatos(tx, principal(VGV), (t) => createTeamEvent(t, VACACIONES([])))
      await conDatos(tx, principal(VGV), (t) => deleteTeamEvent(t, id))
      const [auditoria] = await tx<{ actor_user_id: string }[]>`
        select actor_user_id from audit_event where action = 'team_event.delete' and object_id = ${id}`
      assert.equal(auditoria?.actor_user_id, vgv)
      await assert.rejects(conDatos(tx, principal(VGV), (t) => createTeamEvent(t, { ...VACACIONES([]), endsOn: '2027-02-31' })), /fechas inválidas/)
    })
  })
})
