// Lo que cambió en clientes, pólizas y tareas desde una posición (0085_registro_de_cambios.sql).
// La posición es de quien lee: acá no se guarda quién leyó ni hasta dónde.

import type postgres from 'postgres'

type QueryExecutor = postgres.Sql | postgres.TransactionSql

/** Una anotación del registro. Los números van como texto: no entran en un `number`. */
export interface ChangePosition {
  readonly xid: string
  readonly id: string
  /** Cuándo se anotó, en microsegundos: distingue la misma posición de otra base. */
  readonly at: string
}

export type ChangedRecordType = 'cliente' | 'poliza' | 'tarea'

export interface ChangeEntry {
  readonly position: ChangePosition
  readonly recordType: ChangedRecordType | 'registro'
  readonly recordId: string
  readonly aspect: string
  readonly operation: 'ALTA' | 'CAMBIO' | 'BAJA'
  readonly occurredAt: string
}

/** Cambios ya confirmados que todavía no se entregan: sigue abierta una transacción más vieja. */
export interface DelayedChanges {
  /** Cuántas fichas, no cuántas anotaciones. */
  readonly records: number
  /** Cuándo se anotó el más viejo. */
  readonly since: string
  /** Las primeras, hasta el tope pedido. */
  readonly sample: readonly { readonly recordType: ChangedRecordType; readonly recordId: string }[]
}

export interface ChangePage {
  readonly entries: readonly ChangeEntry[]
  readonly hasMore: boolean
  readonly delayed: DelayedChanges | null
  /** La hora de la base justo antes de leer: lo confirmado hasta acá está en `entries`, en otra página o en `delayed`. */
  readonly readAt: string
}

const posicion = (sql: QueryExecutor) => sql`xid::text as xid, id::text as id, (extract(epoch from occurred_at) * 1000000)::bigint::text as at`
/** Antes de la transacción más vieja que sigue abierta: de ahí para atrás ya no puede aparecer nada. */
const frontera = (sql: QueryExecutor) => sql`(select pg_snapshot_xmin(pg_current_snapshot()))`

/**
 * Si el registro tiene datos y es de esta base. Una anotación de una transacción que todavía no se asignó acá vino
 * en un volcado de otro servidor: el orden no sirve hasta reiniciar el registro.
 */
export const isLogFromHere = async (sql: QueryExecutor): Promise<boolean> => {
  const [fila] = await sql<{ propio: boolean }[]>`
    select coalesce((select xid from record_change order by xid desc, id desc limit 1) < pg_snapshot_xmax(pg_current_snapshot()), false) as propio`
  return fila?.propio === true
}

/** Si la posición es una anotación de este registro. */
export const isKnownPosition = async (sql: QueryExecutor, p: ChangePosition): Promise<boolean> => {
  const filas = await sql`
    select 1 from record_change
    where xid = ${p.xid}::text::xid8 and id = ${p.id}::bigint and (extract(epoch from occurred_at) * 1000000)::bigint = ${p.at}::bigint`
  return filas.length > 0
}

/** La última posición entregable, para empezar a seguir desde ahora. `null` si todavía no hay ninguna. */
export const lastPosition = async (sql: QueryExecutor): Promise<ChangePosition | null> => {
  const [fila] = await sql<ChangePosition[]>`
    select ${posicion(sql)} from record_change where xid < ${frontera(sql)} order by record_change.xid desc, record_change.id desc limit 1`
  return fila ?? null
}

/** La posición anterior a todo lo anotado desde esa hora. `null` si el registro empezó después. */
export const positionBefore = async (sql: QueryExecutor, since: string): Promise<ChangePosition | null> => {
  const [fila] = await sql<{ cubre: boolean }[]>`
    select coalesce(min(occurred_at) <= ${since}::timestamptz, false) as cubre from record_change where record_type = 'registro'`
  if (fila?.cubre !== true) return null
  const [anterior] = await sql<ChangePosition[]>`
    select ${posicion(sql)} from record_change
    where record_change.xid < ${frontera(sql)} and (record_change.xid, record_change.id) < (
      select r.xid, r.id from record_change r where r.occurred_at >= ${since}::timestamptz order by r.xid, r.id limit 1)
    order by record_change.xid desc, record_change.id desc limit 1`
  return anterior ?? (await lastPosition(sql))
}

/** Hasta `limit` anotaciones después de la posición, y lo que quedó demorado. Una sola consulta: todo sale de la misma foto. */
export const listChanges = async (sql: QueryExecutor, after: ChangePosition, limit: number, sampleLimit: number): Promise<ChangePage> => {
  type Fila = ChangePosition & Omit<ChangeEntry, 'position'>
  const [fila] = await sql<{ entries: Fila[]; delayed: { records: number; since: string | null; sample: DelayedChanges['sample'] | null }; readAt: Date }[]>`
    with pagina as (
      select * from record_change
      where (xid, id) > (${after.xid}::text::xid8, ${after.id}::bigint) and xid < ${frontera(sql)}
      order by xid, id limit ${limit + 1}
    ), demoradas as (
      select record_type, record_id, min(occurred_at) as desde
      from record_change where xid >= ${frontera(sql)} group by record_type, record_id
    )
    select
      (select coalesce(json_agg(json_build_object(
          'xid', xid::text, 'id', id::text, 'at', (extract(epoch from occurred_at) * 1000000)::bigint::text,
          'recordType', record_type, 'recordId', record_id, 'aspect', aspect, 'operation', operation,
          'occurredAt', occurred_at) order by xid, id), '[]'::json) from pagina) as entries,
      (select json_build_object('records', count(*), 'since', min(desde),
          'sample', (select json_agg(json_build_object('recordType', m.record_type, 'recordId', m.record_id) order by m.desde, m.record_id)
            from (select * from demoradas order by desde, record_id limit ${sampleLimit}) m)) from demoradas) as delayed,
      statement_timestamp() as "readAt"`
  if (fila === undefined) throw new Error('el registro de cambios no respondió')
  const entries = fila.entries.slice(0, limit).map(({ xid, id, at, ...resto }) => ({
    ...resto,
    occurredAt: new Date(resto.occurredAt).toISOString(),
    position: { xid, id, at },
  }))
  const { records, since, sample } = fila.delayed
  return {
    entries,
    hasMore: fila.entries.length > limit,
    delayed: since === null ? null : { records, since: new Date(since).toISOString(), sample: sample ?? [] },
    readAt: fila.readAt.toISOString(),
  }
}
