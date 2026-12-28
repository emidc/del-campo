// El registro de lo que carga un agente por el MCP (0064_registro_de_agentes.sql). Corre en
// la misma transacción que la carga, donde RLS decide y `authz.usuario()` es quien actúa.

import type postgres from 'postgres'

type QueryExecutor = postgres.Sql | postgres.TransactionSql

/** CREATED: cambió datos. EXISTING: ya estaba, no cambió nada. CONFLICT: no se guardó y hay que revisarlo. */
export type AgentOutcome = 'CREATED' | 'EXISTING' | 'CONFLICT'
export type RequestedRenewalMode = 'MANUAL' | 'AUTOMATIC' | 'SIN_CONFIRMAR'
export type AgentExecutionMode = 'SUPERVISADA' | 'AUTONOMA'

/** Lo que declara el agente. El servidor no lo comprueba. */
export interface AgentDeclaration {
  readonly agentName: string | null
  readonly skillName: string | null
  readonly skillVersion: string | null
  readonly sourceDriveFileId: string | null
  readonly approvedBy: string | null
  readonly executionId: string | null
  readonly executionMode: AgentExecutionMode
}

/** Por dónde entró el agente: OAuth, con la aplicación si se conoce, o el token personal. */
export interface AgentConnection {
  readonly connection: 'OAUTH' | 'TOKEN'
  readonly connectedApp: string | null
}

export interface AgentOperation extends AgentDeclaration, AgentConnection {
  readonly tool: string
  readonly outcome: AgentOutcome
  readonly policyId: string | null
  readonly partyId: string | null
  /** El comentario que dejó en la póliza, si dejó uno. */
  readonly commentId: string | null
  /** La modalidad de renovación que pidió el agente (`null` si no la mandó) y la que quedó guardada. */
  readonly renewalModeRequested: RequestedRenewalMode | null
  readonly renewalModeSaved: 'MANUAL' | 'AUTOMATIC' | null
  /** La tarea que creó o encontró, y la clave del hallazgo (0071). */
  readonly taskId: string | null
  readonly taskKey: string | null
}

export const recordAgentOperation = async (sql: QueryExecutor, op: AgentOperation): Promise<void> => {
  await sql`
    insert into agent_operation (
      user_id, connection, connected_app, tool, outcome, policy_id, party_id, comment_id,
      agent_name, skill_name, skill_version, source_drive_file_id, approved_by, execution_id, execution_mode,
      renewal_mode_requested, renewal_mode_saved, task_id, task_key
    ) values (
      authz.usuario(), ${op.connection}, ${op.connectedApp}, ${op.tool}, ${op.outcome}, ${op.policyId}, ${op.partyId}, ${op.commentId},
      ${op.agentName}, ${op.skillName}, ${op.skillVersion}, ${op.sourceDriveFileId}, ${op.approvedBy}, ${op.executionId}, ${op.executionMode},
      ${op.renewalModeRequested}, ${op.renewalModeSaved}, ${op.taskId}, ${op.taskKey}
    )`
}

/** Lo que creó un agente: cuándo, con qué cuenta y qué declaró. */
export interface AgentOrigin extends AgentDeclaration, AgentConnection {
  readonly loadedAt: Date
  /** El integrante del equipo con cuya cuenta entró el agente. */
  readonly userName: string | null
}

export interface PolicyAgentLoad extends AgentOrigin {
  /** La modalidad de renovación que pidió: `SIN_CONFIRMAR` quedó guardada como MANUAL. `null` si no la mandó. */
  readonly renewalModeRequested: RequestedRenewalMode | null
}

const origen = (sql: QueryExecutor) => sql`
  created_at as "loadedAt", authz.nombre_integrante(user_id) as "userName",
  connection, connected_app as "connectedApp", agent_name as "agentName", skill_name as "skillName",
  skill_version as "skillVersion", source_drive_file_id as "sourceDriveFileId", approved_by as "approvedBy",
  execution_id as "executionId", execution_mode as "executionMode"`

/** La carga con la que un agente creó la póliza, o `null` si no la cargó un agente. */
export const getPolicyAgentLoad = async (sql: QueryExecutor, policyId: string): Promise<PolicyAgentLoad | null> => {
  const [row] = await sql<PolicyAgentLoad[]>`
    select ${origen(sql)}, renewal_mode_requested as "renewalModeRequested"
    from agent_operation
    where policy_id = ${policyId} and outcome = 'CREATED' and tool in ('crear_poliza', 'renovar_poliza')
    order by created_at
    limit 1`
  return row ?? null
}

/** Qué agente creó la tarea, o `null` si la creó una persona. */
export const getTaskAgentOrigin = async (sql: QueryExecutor, taskId: string): Promise<AgentOrigin | null> => {
  const [row] = await sql<AgentOrigin[]>`
    select ${origen(sql)}
    from agent_operation
    where task_id = ${taskId} and outcome = 'CREATED' and tool = 'crear_tarea'
    order by created_at
    limit 1`
  return row ?? null
}

/**
 * El comentario idéntico que la misma persona ya dejó en la póliza por el MCP, o `null`.
 * Bloquea la póliza hasta el final de la transacción: dos pedidos a la vez no lo repiten.
 */
export const findAgentComment = async (sql: QueryExecutor, policyId: string, body: string): Promise<string | null> => {
  await sql`select 1 from policy where id = ${policyId} for update`
  const [row] = await sql<{ id: string }[]>`
    select c.id from policy_comment c
    where c.policy_id = ${policyId} and c.body = ${body} and c.created_by_user_id = authz.usuario()
      and exists (select 1 from agent_operation o where o.comment_id = c.id)
    order by c.created_at
    limit 1`
  return row?.id ?? null
}
