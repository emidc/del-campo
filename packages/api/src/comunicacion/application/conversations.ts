// Lo que la UI lee (T-0025). Ninguna lleva el `wamid`. La lista sólo lleva el final del
// teléfono; el hilo lleva además el `wa_id` completo, que el equipo puede ver a pedido.

import { visibleAttemptState } from '../domain/reply.ts'
import { redactErrorTitle } from '../integration/cloud-api.ts'
import { ignoredSince, stalledBefore } from '../domain/reprocessing.ts'
import { serviceWindow, type ServiceWindow } from '../domain/window.ts'
import { listOpenAttempts } from '../persistence/attempts.ts'
import {
  conversationParticipant,
  lastInboundAt,
  listConversations,
  listUnsupported,
} from '../persistence/conversations.ts'
import type { Conexion } from '../persistence/database.ts'
import { deliveryBacklog, listThread, type DeliveryBacklog } from '../persistence/store.ts'
import type { OutboundStatus } from '../domain/status.ts'

export interface ParticipantLabel {
  readonly profileName: string | null
  readonly waIdLast4: string | null
  /** Solo cuando falta el teléfono. */
  readonly bsuid: string | null
}

export interface ConversationSummary extends ParticipantLabel {
  readonly id: number
  readonly lastMessageAt: Date
  readonly window: ServiceWindow
  /** El último mensaje es del participante: nadie del equipo le contestó todavía. */
  readonly awaitingReply: boolean
}

/**
 * Para que la UI no aparente estar al día. La última entrega recibida dice si el receptor
 * recibe; el atraso dice si lo recibido se procesó. Una entrega recibida y no procesada no
 * aparece en el hilo, así que una hora reciente sola no alcanza (T-0026).
 */
export interface DeliveryHealth {
  readonly lastDeliveryAt: Date | null
  readonly lastProcessedAt: Date | null
  /** Entregas `failed`. */
  readonly failed: number
  /** Entregas `pending` que nadie está procesando. */
  readonly stalled: number
  readonly oldestUnprocessedAt: Date | null
  /**
   * Entregas de las últimas 24 h que traían solo contenido de otro número y no se
   * guardaron. Es lo único que produce un `WHATSAPP_PHONE_NUMBER_ID` equivocado: sin esto,
   * la UI se vería al día sin mensajes nuevos.
   */
  readonly ignored: number
}

const toHealth = (b: DeliveryBacklog): DeliveryHealth => ({
  lastDeliveryAt: b.lastReceivedAt,
  lastProcessedAt: b.lastProcessedAt,
  failed: b.failed,
  stalled: b.stalled,
  oldestUnprocessedAt: b.oldestUnprocessedAt,
  ignored: b.ignored,
})

export const deliveryHealth = async (sql: Conexion, now: Date = new Date()): Promise<DeliveryHealth> =>
  toHealth(await deliveryBacklog(sql, stalledBefore(now), ignoredSince(now)))

export interface ConversationList {
  readonly conversations: ConversationSummary[]
  readonly deliveries: DeliveryHealth
}

/** Las conversaciones, sin el estado de las entregas: es lo que puede leer `broker_app`. */
export const conversationSummaries = async (sql: Conexion, now: Date = new Date()): Promise<ConversationSummary[]> =>
  (await listConversations(sql)).map((r) => ({
    id: r.id,
    profileName: r.profileName,
    waIdLast4: r.waIdLast4,
    bsuid: r.bsuid,
    lastMessageAt: r.lastMessageAt,
    window: serviceWindow(r.lastInboundAt, now),
    awaitingReply: r.lastInboundAt !== null && r.lastInboundAt.getTime() >= r.lastMessageAt.getTime(),
  }))

export const conversationList = async (sql: Conexion, now: Date = new Date()): Promise<ConversationList> => {
  const [conversations, deliveries] = await Promise.all([conversationSummaries(sql, now), deliveryHealth(sql, now)])
  return { conversations, deliveries }
}

export type ThreadItem =
  | {
      readonly kind: 'message'
      readonly id: number
      readonly direction: 'inbound' | 'outbound'
      readonly body: string
      readonly at: Date
      /** Solo en salientes; `null` mientras no llegó ningún estado. */
      readonly status: OutboundStatus | null
      readonly errorCode: number | null
      readonly errorTitle: string | null
      /** Quién del equipo lo mandó desde Broker OS, si se sabe. */
      readonly sentBy: string | null
    }
  | { readonly kind: 'unsupported'; readonly type: string; readonly at: Date }
  | {
      readonly kind: 'attempt'
      readonly id: number
      readonly state: 'sending' | 'unconfirmed'
      /** `null` si la retención ya lo borró. */
      readonly body: string | null
      readonly reason: string | null
      readonly at: Date
    }

export interface ConversationMessages {
  readonly id: number
  readonly label: ParticipantLabel
  /** El teléfono completo de quien escribe, tal como lo manda WhatsApp (sin `+`). */
  readonly waId: string | null
  readonly items: ThreadItem[]
  readonly window: ServiceWindow
  /** Cloud API envía a un `wa_id`: sin teléfono no se puede responder desde acá. */
  readonly canReply: boolean
}

export interface ConversationThread extends ConversationMessages {
  readonly deliveries: DeliveryHealth
}

/**
 * El hilo en el orden de `listThread`, con los marcadores de tipos fuera de alcance y
 * los intentos sin confirmar intercalados por hora. El orden de `sort` es estable: dos
 * mensajes del mismo instante conservan el desempate de `listThread`.
 */
export const conversationMessages = async (
  sql: Conexion,
  id: number,
  now: Date = new Date(),
): Promise<ConversationMessages | null> => {
  const found = await conversationParticipant(sql, id)
  if (found === null) return null
  const { participant } = found
  const [messages, unsupported, attempts, lastInbound] = await Promise.all([
    listThread(sql, participant),
    listUnsupported(sql, participant),
    participant.waId === null ? Promise.resolve([]) : listOpenAttempts(sql, participant.waId),
    lastInboundAt(sql, participant),
  ])

  const items: ThreadItem[] = [
    ...messages.map((m): ThreadItem => ({
      kind: 'message',
      id: m.id,
      direction: m.direction,
      body: m.body,
      at: m.waTimestamp,
      status: m.status,
      errorCode: m.errorCode,
      // El título viene del webhook de estado, tal como lo manda Meta: pasa por la misma
      // redacción que los errores del envío antes de llegar a la UI (nota N7).
      errorTitle: m.errorTitle === null ? null : redactErrorTitle(m.errorTitle),
      sentBy: m.sentBy,
    })),
    ...unsupported.map((u): ThreadItem => ({ kind: 'unsupported', type: u.type, at: u.waTimestamp })),
    ...attempts.map((a): ThreadItem => ({
      kind: 'attempt',
      id: a.id,
      state: visibleAttemptState(a.state, a.createdAt, now),
      body: a.body,
      reason: a.errorTitle,
      at: a.createdAt,
    })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime())

  return {
    id,
    label: {
      profileName: found.profileName,
      waIdLast4: participant.waId === null ? null : participant.waId.slice(-4),
      bsuid: participant.waId === null ? participant.bsuid : null,
    },
    waId: participant.waId,
    items,
    window: serviceWindow(lastInbound, now),
    canReply: participant.waId !== null,
  }
}

/** El hilo con el estado de las entregas, para quien puede leer las entregas crudas. */
export const conversationThread = async (
  sql: Conexion,
  id: number,
  now: Date = new Date(),
): Promise<ConversationThread | null> => {
  const thread = await conversationMessages(sql, id, now)
  return thread === null ? null : { ...thread, deliveries: await deliveryHealth(sql, now) }
}
