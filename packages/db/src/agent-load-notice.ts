// Los avisos de las cargas de Dot (0070_avisos_de_cargas.sql): se leen de `agent_operation`,
// donde cada carga exitosa es una sola fila CREATED. Un reintento queda como EXISTING, un
// conflicto como CONFLICT, una carga fallida no deja fila y un comentario es otra herramienta.
// Las cargas hechas a mano en la app no pasan por ahí.

import type postgres from 'postgres'

import type { AgentExecutionMode } from './agent-operation.ts'

type QueryExecutor = postgres.Sql | postgres.TransactionSql

export type LoadTool = 'crear_poliza' | 'renovar_poliza' | 'registrar_refacturacion' | 'registrar_endoso'

export interface AgentLoadNotice {
  readonly id: string
  readonly tool: LoadTool
  readonly loadedAt: Date
  readonly agentName: string
  /** El integrante del equipo con cuya cuenta entró el agente. */
  readonly userName: string | null
  readonly executionMode: AgentExecutionMode
  readonly policyId: string
  readonly policyNumber: string
  readonly insurer: string
  readonly holderName: string | null
  /** Cuándo la marcó como leída quien mira, o `null` si está pendiente. */
  readonly readAt: Date | null
}

// El nombre lo declara el agente: puede venir con algo detrás («Dot (ChatGPT)»). Si la póliza
// se borró, la carga queda sin vínculo y no hay nada para revisar.
const cargasDeDot = (sql: QueryExecutor) => sql`
  o.outcome = 'CREATED'
  and o.tool in ('crear_poliza', 'renovar_poliza', 'registrar_refacturacion', 'registrar_endoso')
  and o.agent_name ~* '^\\s*dot\\M'
  and o.policy_id is not null`

/** Las pendientes, todas, y las últimas `readLimit` leídas por quien mira; la más reciente primero. */
export const listAgentLoadNotices = async (sql: QueryExecutor, readLimit: number): Promise<AgentLoadNotice[]> =>
  sql<AgentLoadNotice[]>`
    with avisos as (
      select o.*, r.read_at,
        row_number() over (partition by r.read_at is null order by o.created_at desc) as orden
      from agent_operation o
      left join agent_operation_read r on r.operation_id = o.id and r.user_id = authz.usuario()
      where ${cargasDeDot(sql)}
    )
    select a.id, a.tool, a.created_at as "loadedAt", btrim(a.agent_name) as "agentName",
      authz.nombre_integrante(a.user_id) as "userName", a.execution_mode as "executionMode",
      a.policy_id as "policyId", p.policy_number as "policyNumber", i.canonical_name as insurer,
      v.nombre as "holderName", a.read_at as "readAt"
    from avisos a
    join policy p on p.id = a.policy_id
    join insurer i on i.id = p.insurer_id
    left join lateral (
      select t.display_name_cache as nombre
      from policy_version pv
      join party t on t.id = pv.holder_party_id
      where pv.policy_id = p.id
      order by (pv.effective_to is null) desc, pv.version_number desc
      limit 1
    ) v on true
    where a.read_at is null or a.orden <= ${readLimit}
    order by a.created_at desc`

export const countUnreadAgentLoads = async (sql: QueryExecutor): Promise<number> => {
  const [fila] = await sql<{ n: number }[]>`
    select count(*)::int as n from agent_operation o
    where ${cargasDeDot(sql)}
      and not exists (select 1 from agent_operation_read r where r.operation_id = o.id and r.user_id = authz.usuario())`
  return fila?.n ?? 0
}

/** Marcarla dos veces conserva la primera lectura. */
export const markAgentLoadRead = async (sql: QueryExecutor, operationId: string): Promise<void> => {
  await sql`
    insert into agent_operation_read (operation_id, user_id)
    select o.id, authz.usuario() from agent_operation o where o.id = ${operationId}
    on conflict do nothing`
}
