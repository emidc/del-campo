// Calendario interno del equipo (0050_calendario.sql). Lectura y escritura de `team_event`
// y sus invitados. Corren con el Ejecutor que les dan: desde la app, la transacción
// restringida de `conDatos`, donde RLS decide que sólo el equipo los ve y los edita.

import type postgres from 'postgres'

type QueryExecutor = postgres.Sql | postgres.TransactionSql

export const TEAM_EVENT_KINDS = ['REUNION', 'INSPECCION', 'TURNO_MEDICO', 'VACACIONES', 'OTRO'] as const
export type TeamEventKind = (typeof TEAM_EVENT_KINDS)[number]
export const TIPOS_DE_EVENTO: Readonly<Record<TeamEventKind, string>> = {
  REUNION: 'Reunión',
  INSPECCION: 'Inspección',
  TURNO_MEDICO: 'Turno médico',
  VACACIONES: 'Vacaciones',
  OTRO: 'Otro',
}
export const esTipoDeEvento = (valor: string): valor is TeamEventKind => (TEAM_EVENT_KINDS as readonly string[]).includes(valor)

export interface TeamEventGuest {
  readonly userId: string
  readonly name: string
}

export interface TeamEvent {
  readonly id: string
  readonly kind: TeamEventKind
  readonly title: string
  /** `YYYY-MM-DD`. */
  readonly startsOn: string
  readonly endsOn: string
  /** `HH:MM` en hora de Mendoza, el mismo horario cada día; las dos `null`: todo el día. */
  readonly startsAt: string | null
  readonly endsAt: string | null
  readonly note: string | null
  readonly createdByUserId: string
  readonly createdByName: string
  /** Quién lo cambió por última vez. */
  readonly updatedByName: string
  readonly guests: readonly TeamEventGuest[]
}

export interface TeamEventInput {
  readonly kind: TeamEventKind
  readonly title: string
  readonly startsOn: string
  readonly endsOn: string
  readonly startsAt: string | null
  readonly endsAt: string | null
  readonly note: string | null
  /** Los integrantes invitados; quien crea no hace falta que se invite. */
  readonly guestUserIds: readonly string[]
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const FECHA = /^\d{4}-\d{2}-\d{2}$/
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/

/** Una fecha `YYYY-MM-DD` que existe: el 31 de febrero no. */
const esFecha = (s: string): boolean => {
  if (!FECHA.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

/** Por qué no se puede guardar un evento, o `null` si está bien. */
export const problemaDeEvento = (e: TeamEventInput): string | null => {
  if (!esTipoDeEvento(e.kind)) return 'tipo de evento desconocido'
  if (e.title.trim() === '' || e.title.length > 200) return 'el evento necesita un nombre de hasta 200 caracteres'
  if (!esFecha(e.startsOn) || !esFecha(e.endsOn)) return 'fechas inválidas'
  if (e.endsOn < e.startsOn) return 'el evento termina antes de empezar'
  if ((e.startsAt === null) !== (e.endsAt === null)) return 'falta la hora de inicio o la de fin'
  if (e.startsAt !== null && e.endsAt !== null) {
    if (!HORA.test(e.startsAt) || !HORA.test(e.endsAt)) return 'horas inválidas'
    if (e.endsAt <= e.startsAt) return 'el evento termina antes de empezar'
  }
  if (e.note !== null && e.note.length > 2000) return 'la nota es demasiado larga'
  if (!e.guestUserIds.every((id) => UUID.test(id))) return 'invitado desconocido'
  return null
}

interface FilaDeEvento {
  id: string
  kind: TeamEventKind
  title: string
  starts_on: string
  ends_on: string
  starts_at: string | null
  ends_at: string | null
  note: string | null
  created_by_user_id: string
  creador: string | null
  editor: string | null
  invitados: { userId: string; name: string }[]
}

const seleccion = (sql: QueryExecutor) => sql`
  select e.id, e.kind, e.title, e.starts_on::text, e.ends_on::text,
         to_char(e.starts_at, 'HH24:MI') as starts_at, to_char(e.ends_at, 'HH24:MI') as ends_at,
         e.note, e.created_by_user_id, c.nombre as creador, m.nombre as editor,
         coalesce((
           select json_agg(json_build_object('userId', g.user_id, 'name', coalesce(q.nombre, 'integrante dado de baja')) order by q.nombre)
           from team_event_guest g left join authz.equipo_visible() q on q.id = g.user_id
           where g.event_id = e.id
         ), '[]'::json) as invitados
  from team_event e
  left join authz.equipo_visible() c on c.id = e.created_by_user_id
  left join authz.equipo_visible() m on m.id = e.updated_by_user_id
`

const evento = (f: FilaDeEvento): TeamEvent => ({
  id: f.id,
  kind: f.kind,
  title: f.title,
  startsOn: f.starts_on,
  endsOn: f.ends_on,
  startsAt: f.starts_at,
  endsAt: f.ends_at,
  note: f.note,
  createdByUserId: f.created_by_user_id,
  createdByName: f.creador ?? 'integrante dado de baja',
  updatedByName: f.editor ?? 'integrante dado de baja',
  guests: f.invitados,
})

/** Los eventos que tocan algún día entre `desde` y `hasta`, inclusive, en orden. */
export const listTeamEvents = async (sql: QueryExecutor, desde: string, hasta: string): Promise<TeamEvent[]> => {
  if (!FECHA.test(desde) || !FECHA.test(hasta)) return []
  const filas = await sql<FilaDeEvento[]>`
    ${seleccion(sql)}
    where e.starts_on <= ${hasta}::date and e.ends_on >= ${desde}::date
    order by e.starts_on, e.starts_at nulls first, e.title`
  return filas.map(evento)
}

/** Los eventos a los que está invitada quien consulta que no terminaron antes de `desde`, para Inicio. */
export const listMyUpcomingTeamEvents = async (sql: QueryExecutor, desde: string, limite = 20): Promise<TeamEvent[]> => {
  if (!FECHA.test(desde)) return []
  const filas = await sql<FilaDeEvento[]>`
    ${seleccion(sql)}
    where e.ends_on >= ${desde}::date
      and exists (select 1 from team_event_guest g where g.event_id = e.id and g.user_id = authz.usuario())
    order by e.starts_on, e.starts_at nulls first, e.title
    limit ${limite}`
  return filas.map(evento)
}

export const getTeamEvent = async (sql: QueryExecutor, id: string): Promise<TeamEvent | null> => {
  if (!UUID.test(id)) return null
  const [fila] = await sql<FilaDeEvento[]>`${seleccion(sql)} where e.id = ${id}`
  return fila === undefined ? null : evento(fila)
}

/**
 * Deja como invitados exactamente a los integrantes del equipo de la lista; quien no es del
 * equipo se ignora. Al editar, un invitado que ya fue dado de baja sale de la lista.
 */
const invitar = async (sql: QueryExecutor, id: string, invitados: readonly string[]): Promise<void> => {
  await sql`delete from team_event_guest where event_id = ${id}`
  if (invitados.length === 0) return
  await sql`
    insert into team_event_guest (event_id, user_id)
    select ${id}, q.id from authz.equipo_visible() q where q.id = any(${[...new Set(invitados)]}::uuid[])`
}

/** Crea el evento a nombre de quien actúa y devuelve su id. */
export const createTeamEvent = async (sql: QueryExecutor, e: TeamEventInput): Promise<string> => {
  const problema = problemaDeEvento(e)
  if (problema !== null) throw new Error(problema)
  const [fila] = await sql<{ id: string }[]>`
    insert into team_event (kind, title, starts_on, ends_on, starts_at, ends_at, note, created_by_user_id, updated_by_user_id)
    values (${e.kind}, ${e.title.trim()}, ${e.startsOn}, ${e.endsOn}, ${e.startsAt}, ${e.endsAt}, ${e.note}, authz.usuario(), authz.usuario())
    returning id`
  if (fila === undefined) throw new Error('no se creó el evento')
  await invitar(sql, fila.id, e.guestUserIds)
  return fila.id
}

/** Reemplaza todo el evento y deja quién lo cambió. */
export const updateTeamEvent = async (sql: QueryExecutor, id: string, e: TeamEventInput): Promise<void> => {
  if (!UUID.test(id)) throw new Error('evento inexistente')
  const problema = problemaDeEvento(e)
  if (problema !== null) throw new Error(problema)
  const filas = await sql`
    update team_event set kind = ${e.kind}, title = ${e.title.trim()}, starts_on = ${e.startsOn}, ends_on = ${e.endsOn},
      starts_at = ${e.startsAt}, ends_at = ${e.endsAt}, note = ${e.note}, updated_by_user_id = authz.usuario(), updated_at = now()
    where id = ${id}
    returning id`
  if (filas.length === 0) throw new Error('evento inexistente')
  await invitar(sql, id, e.guestUserIds)
}

/** Borra el evento con sus invitados y deja en la auditoría quién lo borró. */
export const deleteTeamEvent = async (sql: QueryExecutor, id: string): Promise<void> => {
  if (!UUID.test(id)) throw new Error('evento inexistente')
  const filas = await sql`delete from team_event where id = ${id} returning id`
  if (filas.length === 0) throw new Error('evento inexistente')
  await sql`
    insert into audit_event (actor_user_id, origin, action, object_type, object_id, outcome)
    values (authz.usuario(), 'app', 'team_event.delete', 'team_event', ${id}, 'ok')`
}
