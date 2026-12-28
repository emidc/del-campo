// Las tareas que crea un agente por el MCP (0071_tareas_de_agentes.sql): qué hallazgo las
// motivó y si ya hay una para el mismo.

import type postgres from 'postgres'

import type { TaskStatus } from './task.ts'

type QueryExecutor = postgres.Sql | postgres.TransactionSql

export interface TaskFinding {
  readonly key: string
  readonly policyId: string | null
  readonly partyId: string | null
}

/** La clave de un hallazgo como se guarda: «Vencimiento» y «vencimiento» son la misma. `null` si no sirve. */
export const cleanTaskKey = (raw: string): string | null => {
  const key = raw
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  return key === '' || key.length > 80 ? null : key
}

/** La tarea que un agente ya creó por un hallazgo. Sin `taskId`, alguien la eliminó. */
export interface TaskForFinding {
  readonly taskId: string | null
  readonly status: TaskStatus | null
}

/**
 * La tarea de ese hallazgo en esa póliza o, sin póliza, en ese cliente: la abierta si hay
 * una y, si no, la última. `null` si nunca hubo. Bloquea el hallazgo hasta el final de la
 * transacción: dos pedidos a la vez no crean dos tareas.
 */
export const claimTaskFinding = async (sql: QueryExecutor, { key, policyId, partyId }: TaskFinding): Promise<TaskForFinding | null> => {
  await sql`select pg_advisory_xact_lock(hashtextextended(${`tarea:${policyId ?? partyId ?? ''}:${key}`}, 0))`
  const [row] = await sql<TaskForFinding[]>`
    select t.id as "taskId", t.status
    from agent_operation o
    left join task t on t.id = o.task_id
    where o.task_key = ${key} and o.tool = 'crear_tarea' and o.outcome = 'CREATED'
      and ${policyId === null ? sql`o.policy_id is null and o.party_id is not distinct from ${partyId}::uuid` : sql`o.policy_id = ${policyId}::uuid`}
    order by coalesce(t.status <> 'HECHA', false) desc, o.created_at desc
    limit 1`
  return row ?? null
}

/** Lo que un agente necesita para saber de qué se trata una tarea: el comentario del alta y, si la creó un agente, la clave. */
export interface TaskBackground {
  readonly comment: string | null
  readonly agentName: string | null
  readonly key: string | null
}

export const listTaskBackgrounds = async (sql: QueryExecutor, taskIds: readonly string[]): Promise<ReadonlyMap<string, TaskBackground>> => {
  if (taskIds.length === 0) return new Map()
  const rows = await sql<(TaskBackground & { readonly id: string })[]>`
    select t.id, e.body as comment, o.agent_name as "agentName", o.task_key as key
    from task t
    left join lateral (
      select body from task_event where task_id = t.id and kind = 'ALTA' order by created_at limit 1
    ) e on true
    left join lateral (
      select agent_name, task_key from agent_operation
      where task_id = t.id and tool = 'crear_tarea' and outcome = 'CREATED' order by created_at limit 1
    ) o on true
    where t.id = any(${taskIds}::uuid[])`
  return new Map(rows.map(({ id, ...background }) => [id, background]))
}
