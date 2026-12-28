// Agendar una tarea o el plazo de un siniestro en Google Calendar, contra Postgres real con
// datos sintéticos y un Calendar de mentira. Cada caso corre en una transacción revertida.
// Requiere DATABASE_URL.

import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import type { Calendar, EventoAgendado, EventoDeCalendar } from '../correo/calendar.ts'
import { cifrar } from '../correo/cifrado.ts'
import { PERMISO_DE_CALENDAR, PERMISO_DE_DRIVE, PERMISO_DE_GMAIL } from '../correo/config.ts'
import { PermisoRevocado } from '../correo/gmail.ts'
import type { Principal } from '../session/admission.ts'
import { agendarCon, estadoEnCalendarCon, moverEnCalendarCon, quitarDeCalendarCon, type DependenciasDeAgenda } from './agendar.ts'

const databaseUrl = process.env.DATABASE_URL
if (databaseUrl === undefined || databaseUrl === '') {
  throw new Error('DATABASE_URL no está configurada: agendar requiere PostgreSQL real.')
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

/** Bodega es cliente, con una tarea y un siniestro. Victoria tiene Gmail con Calendar; Martín, sin Calendar. */
const sembrar = async (tx: postgres.TransactionSql) => {
  const bodega = id(await tx<{ id: string }[]>`insert into party (kind) values ('ORGANIZATION') returning id`)
  await tx`insert into organization_profile (party_id, legal_name) values (${bodega}, 'BODEGA SINTÉTICA SA')`
  const vgv = await integrante(tx, VGV)
  const mjc = await integrante(tx, MJC)
  const casilla = (usuario: string, email: string, scopes: string[]) => tx`
    insert into communication.mailbox (user_id, email_address, refresh_token, label_id, history_id, status, last_sync_at, scopes)
    values (${usuario}, ${email}, ${cifrar(`rt-${email}`, CLAVE)}, 'Label_7', '1000', 'ACTIVE', now(), ${scopes}::text[])`
  await casilla(vgv, VGV, [PERMISO_DE_GMAIL, PERMISO_DE_DRIVE, PERMISO_DE_CALENDAR])
  await casilla(mjc, MJC, [PERMISO_DE_GMAIL, PERMISO_DE_DRIVE])
  const tarea = id(await tx<{ id: string }[]>`
    insert into task (title, party_id, created_by_user_id, due_date) values ('Pedir certificado', ${bodega}, ${vgv}, '2026-12-20') returning id`)
  const siniestro = id(await tx<{ id: string }[]>`
    insert into service_case (kind, title, party_id, created_by_user_id) values ('SINIESTRO', 'Granizo en la nave', ${bodega}, ${vgv}) returning id`)
  const evento = id(await tx<{ id: string }[]>`
    insert into team_event (kind, title, starts_on, ends_on, starts_at, ends_at, created_by_user_id, updated_by_user_id)
    values ('REUNION', 'Reunión de cartera', '2026-12-21', '2026-12-21', '10:00', '11:30', ${vgv}, ${vgv}) returning id`)
  await tx`insert into team_event_guest (event_id, user_id) values (${evento}, ${mjc})`
  return { tarea, siniestro, evento }
}

/** Un Calendar de mentira: guarda los eventos por clave, como la propiedad privada. */
class CalendarDePrueba implements Calendar {
  readonly eventos = new Map<string, EventoDeCalendar>()
  falla: Error | null = null

  buscar(clave: string): Promise<EventoAgendado | null> {
    if (this.falla !== null) return Promise.reject(this.falla)
    return Promise.resolve(this.eventos.has(clave) ? { id: `ev-${clave}`, enlace: `https://calendar.google.com/ev-${clave}`, fecha: this.eventos.get(clave)?.fecha ?? null, hora: this.eventos.get(clave)?.hora ?? null } : null)
  }

  mover(idDelEvento: string, fecha: string): Promise<void> {
    const clave = idDelEvento.replace(/^ev-/, '')
    const evento = this.eventos.get(clave)
    if (evento !== undefined) this.eventos.set(clave, { ...evento, fecha })
    return Promise.resolve()
  }

  borrar(idDelEvento: string): Promise<void> {
    this.eventos.delete(idDelEvento.replace(/^ev-/, ''))
    return Promise.resolve()
  }

  crear(evento: EventoDeCalendar): Promise<string> {
    this.eventos.set(evento.clave, evento)
    return Promise.resolve(`https://calendar.google.com/ev-${evento.clave}`)
  }

  actualizar(idDelEvento: string, evento: EventoDeCalendar): Promise<string> {
    this.eventos.set(evento.clave, evento)
    return Promise.resolve(`https://calendar.google.com/${idDelEvento}`)
  }
}

const dependencias = (tx: postgres.TransactionSql, calendar: CalendarDePrueba): DependenciasDeAgenda => ({
  sql: tx,
  clave: CLAVE,
  tokenDeAcceso: () => Promise.resolve('at'),
  calendar: () => calendar,
  baseUrl: 'https://broker.example.test/',
})

describe('Agendar en Google Calendar', () => {
  it('agenda la tarea en el calendario de quien toca el botón y, si se vuelve a agendar, actualiza el mismo evento', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const calendar = new CalendarDePrueba()
      const deps = dependencias(tx, calendar)

      const primero = await agendarCon(deps, principal(VGV), { que: 'TAREA', id: m.tarea, fecha: '2026-12-20', hora: null, aviso: 1 })
      assert.equal(primero.estado, 'AGENDADO')
      const evento = calendar.eventos.get(`tarea:${m.tarea}`)
      assert.ok(evento)
      assert.equal(evento.titulo, 'Pedir certificado')
      assert.equal(evento.descripcion, 'Cliente: BODEGA SINTÉTICA SA')
      assert.equal(evento.enlace, `https://broker.example.test/tareas/${m.tarea}`)
      assert.equal(evento.avisoMinutos, 900)

      const segundo = await agendarCon(deps, principal(VGV), { que: 'TAREA', id: m.tarea, fecha: '2026-12-22', hora: '10:30', aviso: null })
      assert.equal(segundo.estado, 'ACTUALIZADO')
      assert.equal(calendar.eventos.size, 1)
      assert.equal(calendar.eventos.get(`tarea:${m.tarea}`)?.hora, '10:30')
    })
  })

  it('si cambia el vencimiento, corre el evento que estaba en ese día y deja el que se agendó para otro', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const calendar = new CalendarDePrueba()
      const deps = dependencias(tx, calendar)
      const dia = () => calendar.eventos.get(`tarea:${m.tarea}`)

      assert.equal(await moverEnCalendarCon(deps, principal(VGV), m.tarea, '2026-12-20', '2026-12-23'), false, 'sin agendar no hay qué mover')
      await agendarCon(deps, principal(VGV), { que: 'TAREA', id: m.tarea, fecha: '2026-12-20', hora: '10:30', aviso: 1 })
      assert.equal(await moverEnCalendarCon(deps, principal(VGV), m.tarea, '2026-12-20', '2026-12-23'), true)
      assert.deepEqual([dia()?.fecha, dia()?.hora], ['2026-12-23', '10:30'])
      assert.equal(await moverEnCalendarCon(deps, principal(VGV), m.tarea, '2026-12-20', '2026-12-28'), false, 'está en otro día')
      assert.equal(dia()?.fecha, '2026-12-23')
      calendar.falla = new Error('Google caído')
      assert.equal(await moverEnCalendarCon(deps, principal(VGV), m.tarea, '2026-12-23', '2026-12-28'), false)
    })
  })

  it('agenda el plazo de la compañía de un siniestro, y no de una gestión que no lo es', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const calendar = new CalendarDePrueba()
      const r = await agendarCon(dependencias(tx, calendar), principal(VGV), { que: 'PLAZO_DE_SINIESTRO', id: m.siniestro, fecha: '2027-01-12', hora: null, aviso: 3 })
      assert.equal(r.estado, 'AGENDADO')
      const evento = calendar.eventos.get(`siniestro:${m.siniestro}`)
      assert.ok(evento)
      assert.equal(evento.titulo, 'Plazo de la compañía: Granizo en la nave')
      assert.match(evento.descripcion, /art\. 56/)
      assert.deepEqual(
        await agendarCon(dependencias(tx, calendar), principal(VGV), { que: 'PLAZO_DE_SINIESTRO', id: m.tarea, fecha: '2027-01-12', hora: null, aviso: 3 }),
        { estado: 'INEXISTENTE' },
      )
    })
  })

  it('sin el permiso de Calendar pide reconectar; sin Gmail, conectarlo; con datos inválidos, no llama a Google', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const calendar = new CalendarDePrueba()
      const deps = dependencias(tx, calendar)
      const pedido = { que: 'TAREA', id: m.tarea, fecha: '2026-12-20', hora: null, aviso: 1 } as const
      assert.deepEqual(await agendarCon(deps, principal(MJC), pedido), { estado: 'RECONECTAR' })
      await tx`delete from communication.mailbox where email_address = ${MJC}`
      assert.deepEqual(await agendarCon(deps, principal(MJC), pedido), { estado: 'SIN_CONECTAR' })
      assert.deepEqual(await agendarCon(deps, principal(VGV), { ...pedido, fecha: '20/12/2026' }), { estado: 'INVALIDO' })
      assert.deepEqual(await agendarCon(deps, principal(VGV), { ...pedido, hora: '25:00' }), { estado: 'INVALIDO' })
      assert.deepEqual(await agendarCon(deps, principal(VGV), { ...pedido, id: 'no-es-un-id' }), { estado: 'INVALIDO' })
      assert.equal(calendar.eventos.size, 0)
    })
  })

  it('si Google cortó el permiso, la casilla queda para reconectar', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const calendar = new CalendarDePrueba()
      calendar.falla = new PermisoRevocado()
      assert.deepEqual(
        await agendarCon(dependencias(tx, calendar), principal(VGV), { que: 'TAREA', id: m.tarea, fecha: '2026-12-20', hora: null, aviso: 1 }),
        { estado: 'RECONECTAR' },
      )
      const [casilla] = await tx<{ status: string }[]>`select status from communication.mailbox where email_address = ${VGV}`
      assert.equal(casilla?.status, 'RECONNECT')
    })
  })

  it('dice si la tarea ya está agendada y la borra del calendario', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const calendar = new CalendarDePrueba()
      const deps = dependencias(tx, calendar)
      assert.deepEqual(await estadoEnCalendarCon(deps, principal(VGV), 'TAREA', m.tarea), { estado: 'SIN_AGENDAR' })
      await agendarCon(deps, principal(VGV), { que: 'TAREA', id: m.tarea, fecha: '2026-12-20', hora: null, aviso: null })
      assert.deepEqual(await estadoEnCalendarCon(deps, principal(VGV), 'TAREA', m.tarea), {
        estado: 'AGENDADO',
        enlace: `https://calendar.google.com/ev-tarea:${m.tarea}`,
        fecha: '2026-12-20',
        hora: null,
      })
      // Sin permiso de Calendar no se sabe: se ofrece agendar.
      assert.deepEqual(await estadoEnCalendarCon(deps, principal(MJC), 'TAREA', m.tarea), { estado: 'SIN_AGENDAR' })

      assert.deepEqual(await quitarDeCalendarCon(deps, principal(VGV), 'TAREA', m.tarea), { estado: 'BORRADO' })
      assert.equal(calendar.eventos.size, 0)
      assert.deepEqual(await estadoEnCalendarCon(deps, principal(VGV), 'TAREA', m.tarea), { estado: 'SIN_AGENDAR' })
      // Borrar lo que ya no está no falla.
      assert.deepEqual(await quitarDeCalendarCon(deps, principal(VGV), 'TAREA', m.tarea), { estado: 'BORRADO' })
      assert.deepEqual(await quitarDeCalendarCon(deps, principal(MJC), 'TAREA', m.tarea), { estado: 'RECONECTAR' })
    })
  })

  it('agenda una tarea sin cliente', async () => {
    await descartable(async (tx) => {
      await sembrar(tx)
      const [vgv] = await tx<{ id: string }[]>`select id from app_user where email = ${VGV}`
      const tarea = id(await tx<{ id: string }[]>`
        insert into task (title, created_by_user_id) values ('Renovar matrícula', ${vgv?.id ?? ''}) returning id`)
      const calendar = new CalendarDePrueba()
      const r = await agendarCon(dependencias(tx, calendar), principal(VGV), { que: 'TAREA', id: tarea, fecha: '2026-12-20', hora: null, aviso: null })
      assert.equal(r.estado, 'AGENDADO')
      assert.equal(calendar.eventos.get(`tarea:${tarea}`)?.descripcion, '')
    })
  })

  it('agrega un evento del calendario interno con sus propias fechas y horas, no las del pedido', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const calendar = new CalendarDePrueba()
      const r = await agendarCon(dependencias(tx, calendar), principal(VGV), { que: 'EVENTO', id: m.evento, fecha: '2030-01-01', hora: null, aviso: 1 })
      assert.equal(r.estado, 'AGENDADO')
      const evento = calendar.eventos.get(`evento:${m.evento}`)
      assert.ok(evento)
      assert.equal(evento.titulo, 'Reunión de cartera')
      assert.equal(evento.fecha, '2026-12-21')
      assert.equal(evento.hora, '10:00')
      assert.deepEqual(evento.hasta, { fecha: '2026-12-21', hora: '11:30' })
      assert.equal(evento.avisoMinutos, 1440)
      assert.equal(evento.enlace, `https://broker.example.test/calendario/${m.evento}`)
      assert.match(evento.descripcion, /^Reunión del calendario de Broker OS/)
      assert.match(evento.descripcion, /Invitados: /)
    })
  })
})
