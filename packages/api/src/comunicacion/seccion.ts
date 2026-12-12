// La sección Comunicación de Broker OS (T-0066): lo que leen y hacen las páginas. Como
// toda consulta, corre por `conDatos`: como `broker_app`, a nombre de quien mira, con RLS
// decidiendo. Todo el equipo ve todas las conversaciones (decisión de Emiliano, 15/11/2026).

import { addContactPoint, createProspect, getOwnProfile, listTeamMembers, type NewProspect, type TeamMemberProfile } from '@del-campo/db'

import { conDatos } from '../acceso/datos.ts'
import { sql } from '../db.ts'
import { saludoDe } from '../envios/plantillas.ts'
import type { Principal } from '../session/admission.ts'
import {
  conversationMessages,
  conversationSummaries,
  deliveryHealth,
  type ConversationMessages,
  type ConversationSummary,
  type DeliveryHealth,
} from './application/conversations.ts'
import { sendReply, sendTemplate, type Phase, type ReplyResult } from './application/reply.ts'
import { cloudApiConfigProblem, cloudApiSender, cloudApiTemplateSender, type TemplateSender, type TextSender } from './integration/cloud-api.ts'
import { listConversationParties } from './persistence/clientes.ts'
import { destinatarioDelAviso } from './domain/avisos.ts'
import { limpiarVariable, partesDe, type Parte } from './domain/plantillas.ts'
import { conversationParticipant } from './persistence/conversations.ts'
import type { Conexion } from './persistence/database.ts'

export type { ConversationMessages, DeliveryHealth, ReplyResult }
export type { ThreadItem } from './application/conversations.ts'
export { MAX_REPLY_LENGTH } from './domain/reply.ts'

export interface ClienteDeConversacion {
  readonly partyId: string
  readonly name: string
  /** Si todavía es prospecto. */
  readonly prospect: boolean
}

export interface ConversacionResumen extends ConversationSummary {
  /** Los clientes cuyo teléfono coincide con el del participante. Vacío: sin identificar. */
  readonly clientes: ClienteDeConversacion[]
  /** A quién le llega el aviso de sus mensajes (T-0072). `null`: a nadie del equipo. */
  readonly avisaA: TeamMemberProfile | null
}

export interface Conversaciones {
  readonly conversaciones: ConversacionResumen[]
  readonly entregas: DeliveryHealth
}

export interface EnvioConfigurado {
  readonly send: TextSender
  readonly sendTemplate: TemplateSender
  readonly phoneNumberId: string
}

/** El envío configurado, o `null` si falta algo: se ve sin poder responder. */
export const envioConfigurado = (env: Readonly<Record<string, string | undefined>> = process.env): EnvioConfigurado | null => {
  const base = env.WHATSAPP_GRAPH_BASE_URL ?? ''
  const config = {
    accessToken: env.WHATSAPP_ACCESS_TOKEN ?? '',
    phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID ?? '',
    apiVersion: env.WHATSAPP_GRAPH_API_VERSION ?? '',
    ...(base === '' ? {} : { baseUrl: base }),
  }
  if (cloudApiConfigProblem(config) !== null) return null
  return { send: cloudApiSender(config), sendTemplate: cloudApiTemplateSender(config), phoneNumberId: config.phoneNumberId }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type Pares = readonly { conversationId: number; partyId: string; name: string; prospect: boolean; ownerUserId: string | null }[]

const agrupar = (pares: Pares): Map<number, { clientes: ClienteDeConversacion[]; responsables: (string | null)[] }> => {
  const porConversacion = new Map<number, { clientes: ClienteDeConversacion[]; responsables: (string | null)[] }>()
  for (const { conversationId, partyId, name, prospect, ownerUserId } of pares) {
    const previo = porConversacion.get(conversationId) ?? { clientes: [], responsables: [] }
    porConversacion.set(conversationId, {
      clientes: [...previo.clientes, { partyId, name, prospect }],
      responsables: [...previo.responsables, ownerUserId],
    })
  }
  return porConversacion
}

/**
 * Las entregas crudas del webhook no las lee `broker_app`: su estado (cuántas fallaron o
 * están atascadas, sin contenido) se cuenta con la conexión de la app, después de que la
 * base admitió a la persona.
 */
const resumenesCon = async (tx: Conexion, partyId: string | null): Promise<ConversacionResumen[]> => {
  const [resumenes, partes, equipo] = await Promise.all([
    conversationSummaries(tx),
    listConversationParties(tx, partyId),
    listTeamMembers(tx),
  ])
  const clientes = agrupar(partes)
  return resumenes
    .filter((c) => partyId === null || clientes.has(c.id))
    .map((c) => {
      const suyos = clientes.get(c.id) ?? { clientes: [], responsables: [] }
      return { ...c, clientes: suyos.clientes, avisaA: destinatarioDelAviso(suyos.responsables, equipo) }
    })
}

export const conversacionesCon = async (conexion: Conexion, principal: Principal, partyId: string | null = null): Promise<Conversaciones> =>
{
  const lista = await conDatos(conexion, principal, (tx) => resumenesCon(tx, partyId))
  return { conversaciones: lista, entregas: await deliveryHealth(conexion) }
}

/**
 * T-0072 — Los avisos de quien mira: las conversaciones que esperan respuesta y cuyo aviso
 * le llega a esa persona. Es el número que muestra el menú en Comunicación.
 */
export const avisosPendientesCon = (conexion: Conexion, principal: Principal): Promise<number> =>
  conDatos(conexion, principal, async (tx) => {
    const [fila] = await tx<{ id: string | null }[]>`select authz.usuario() as id`
    const yo = fila?.id ?? null
    if (yo === null) return 0
    return (await resumenesCon(tx, null)).filter((c) => c.awaitingReply && c.avisaA?.userId === yo).length
  })

export const avisosPendientes = (principal: Principal): Promise<number> => avisosPendientesCon(sql(), principal)

/** Todas las conversaciones, la más reciente primero. */
export const conversaciones = (principal: Principal): Promise<Conversaciones> => conversacionesCon(sql(), principal)

/** Las conversaciones de un cliente: las de un teléfono que coincide con uno suyo. */
export const conversacionesDeCliente = async (principal: Principal, partyId: string): Promise<ConversacionResumen[]> =>
  UUID.test(partyId) ? (await conversacionesCon(sql(), principal, partyId)).conversaciones : []

export interface Conversacion {
  readonly hilo: ConversationMessages
  readonly entregas: DeliveryHealth
  readonly clientes: ClienteDeConversacion[]
  /** A quién le llega el aviso de sus mensajes (T-0072). */
  readonly avisaA: TeamMemberProfile | null
  /** Si este entorno tiene configurado el envío por Cloud API. */
  readonly envioConfigurado: boolean
  /** La plantilla de seguimiento precargada, para retomar la conversación con la ventana cerrada. */
  readonly seguimiento: Seguimiento
}

export interface Seguimiento {
  /** El texto aprobado, en partes: 1 saludo, 2 quien envía, 3 el motivo. */
  readonly partes: readonly Parte[]
  /** Por el nombre de pila del cliente, o el de su perfil de WhatsApp si no está identificado. */
  readonly saludo: string
  /** El nombre de quien mira; vacío si no lo cargó, y entonces lo escribe. */
  readonly quienEnvia: string
}

/** El nombre y apellido de quien está en sesión, si lo cargó. */
const nombreDeQuienEnvia = async (tx: Conexion): Promise<string> => {
  const perfil = await getOwnProfile(tx)
  return perfil?.hasDisplayName === true ? perfil.name.trim() : ''
}

export const conversacion = async (principal: Principal, id: number): Promise<Conversacion | null> => {
  const conexion = sql()
  const leida = await conDatos(conexion, principal, async (tx) => {
    const hilo = await conversationMessages(tx, id)
    if (hilo === null) return null
    const clientes = (await listConversationParties(tx)).filter((c) => c.conversationId === id)
    const avisaA = destinatarioDelAviso(clientes.map((c) => c.ownerUserId), await listTeamMembers(tx))
    const [cliente] = clientes
    const [pila] = cliente === undefined ? [] : await tx<{ nombre: string | null }[]>`
      select first_name as nombre from person_profile where party_id = ${cliente.partyId}`
    const seguimiento: Seguimiento = {
      partes: partesDe('seguimiento'),
      saludo: cliente === undefined ? saludoDe(hilo.label.profileName, null) : saludoDe(pila?.nombre ?? null, cliente.name),
      quienEnvia: await nombreDeQuienEnvia(tx),
    }
    return { hilo, clientes: clientes.map(({ partyId, name, prospect }) => ({ partyId, name, prospect })), avisaA, seguimiento }
  })
  if (leida === null) return null
  return { ...leida, entregas: await deliveryHealth(conexion), envioConfigurado: envioConfigurado() !== null }
}

export type ResultadoDeVinculo = 'vinculado' | 'inexistente' | 'sin-telefono'

/**
 * T-0068 — Vincula una conversación con un cliente: le carga al cliente el teléfono de
 * quien escribe. El número sale de la base y no pasa por el navegador. Si el cliente ya
 * lo tenía, queda igual.
 */
export const vincularConversacionCon = async (
  conexion: Conexion,
  principal: Principal,
  conversationId: number,
  partyId: string,
): Promise<ResultadoDeVinculo> => {
  if (!UUID.test(partyId)) return 'inexistente'
  return conDatos(conexion, principal, async (tx) => {
    const participante = await conversationParticipant(tx, conversationId)
    const [cliente] = await tx<{ id: string }[]>`select id from party where id = ${partyId}`
    if (participante === null || cliente === undefined) return 'inexistente'
    const { waId } = participante.participant
    if (waId === null) return 'sin-telefono'
    await addContactPoint(tx, partyId, 'PHONE', { value: `+${waId}`, normalized: waId })
    return 'vinculado'
  })
}

export const vincularConversacion = (principal: Principal, conversationId: number, partyId: string): Promise<ResultadoDeVinculo> =>
  vincularConversacionCon(sql(), principal, conversationId, partyId)

export type ResultadoDeProspecto =
  | { readonly kind: 'ok'; readonly partyId: string }
  | { readonly kind: 'inexistente' | 'sin-telefono' }
  | { readonly kind: 'invalid'; readonly message: string }

/** Lo que se carga a mano al crear el prospecto: el teléfono sale de la conversación. */
export type ProspectoDeConversacion = Pick<NewProspect, 'kind' | 'origin' | 'name' | 'lastName'>

/**
 * Crea un prospecto para una conversación sin identificar: con el teléfono de quien
 * escribe, así la conversación queda vinculada a él. El número sale de la base y no pasa
 * por el navegador.
 */
export const crearProspectoDeConversacionCon = async (
  conexion: Conexion,
  principal: Principal,
  conversationId: number,
  datos: ProspectoDeConversacion,
): Promise<ResultadoDeProspecto> =>
  conDatos(conexion, principal, async (tx) => {
    const participante = await conversationParticipant(tx, conversationId)
    if (participante === null) return { kind: 'inexistente' as const }
    const { waId } = participante.participant
    if (waId === null) return { kind: 'sin-telefono' as const }
    return createProspect(tx, { ...datos, identifier: '', phone: `+${waId}`, email: '', driveFolderUrl: '' })
  })

export const crearProspectoDeConversacion = (
  principal: Principal,
  conversationId: number,
  datos: ProspectoDeConversacion,
): Promise<ResultadoDeProspecto> => crearProspectoDeConversacionCon(sql(), principal, conversationId, datos)

export interface Respuesta {
  readonly idempotencyKey: string
  readonly conversationId: number
  readonly body: string
}

export type ResultadoDeRespuesta = ReplyResult | { readonly kind: 'not-configured' }

/**
 * Responde desde el hilo. Cada fase del envío corre en su propio `conDatos`, que termina
 * antes de llamar a la API: una baja durante el envío se respeta, y la red nunca corre
 * dentro de una transacción. El autor queda en el intento.
 */
export const responderCon = async (
  conexion: Conexion,
  principal: Principal,
  envio: EnvioConfigurado | null,
  respuesta: Respuesta,
): Promise<ResultadoDeRespuesta> => {
  if (envio === null) return { kind: 'not-configured' }
  const phase: Phase = (op) => conDatos(conexion, principal, op)
  const author = await phase(async (tx) => {
    const [fila] = await tx<{ id: string | null }[]>`select authz.usuario() as id`
    return fila?.id ?? null
  })
  return sendReply({ sql: conexion, phase, author, send: envio.send, phoneNumberId: envio.phoneNumberId }, respuesta)
}

export const responderConversacion = (principal: Principal, respuesta: Respuesta): Promise<ResultadoDeRespuesta> =>
  responderCon(sql(), principal, envioConfigurado(), respuesta)

export interface PedidoDeSeguimiento {
  readonly idempotencyKey: string
  readonly conversationId: number
  readonly saludo: string
  /** Completa «…la gestión que solicitaste sobre …»: obligatorio, para que Meta la cobre como utilidad. */
  readonly motivo: string
  /** Sólo cuenta si quien envía no tiene su nombre cargado. */
  readonly quienEnvia: string
}

/**
 * Envía la plantilla de seguimiento a la conversación: con la ventana cerrada es la única forma
 * de escribirle, y cuando responde se abre la ventana. Queda en el hilo a nombre de quien la
 * envía, como una respuesta.
 */
export const enviarSeguimientoCon = async (
  conexion: Conexion,
  principal: Principal,
  envio: EnvioConfigurado | null,
  pedido: PedidoDeSeguimiento,
): Promise<ResultadoDeRespuesta> => {
  if (envio === null) return { kind: 'not-configured' }
  const phase: Phase = (op) => conDatos(conexion, principal, op)
  const leido = await phase(async (tx) => {
    const [fila] = await tx<{ id: string | null }[]>`select authz.usuario() as id`
    const participante = await conversationParticipant(tx, pedido.conversationId)
    return { author: fila?.id ?? null, participante, nombre: await nombreDeQuienEnvia(tx) }
  })
  if (leido.participante === null) return { kind: 'not-found' }
  const { waId } = leido.participante.participant
  if (waId === null) return { kind: 'no-phone' }
  const valores = [pedido.saludo, leido.nombre === '' ? pedido.quienEnvia : leido.nombre, pedido.motivo].map(limpiarVariable)
  return sendTemplate(
    { sql: conexion, phase, author: leido.author, sendTemplate: envio.sendTemplate, phoneNumberId: envio.phoneNumberId },
    { idempotencyKey: pedido.idempotencyKey, waId, template: 'seguimiento', values: valores },
  )
}

export const enviarSeguimiento = (principal: Principal, pedido: PedidoDeSeguimiento): Promise<ResultadoDeRespuesta> =>
  enviarSeguimientoCon(sql(), principal, envioConfigurado(), pedido)

/** Lo que se le dice a la persona por cada resultado de un envío. */
export const MENSAJE_DE_RESPUESTA: Readonly<Record<ResultadoDeRespuesta['kind'], string>> = {
  sent: 'Enviado.',
  rejected: 'WhatsApp rechazó el envío. No se envió nada.',
  unconfirmed: 'No se sabe si el mensaje salió. Queda en el hilo como intento sin confirmar: revisá antes de reenviar.',
  'in-progress': 'Este envío ya está en curso.',
  invalid: 'El mensaje no es válido: revisá que no falte ningún dato.',
  'key-reused': 'El texto cambió respecto del intento anterior. Volvé a enviarlo.',
  'not-found': 'La conversación no existe.',
  'no-phone': 'El participante no tiene teléfono: no se puede responder desde acá.',
  'window-closed': 'La ventana de 24 h está cerrada: no se puede enviar texto libre.',
  'not-configured': 'El envío no está configurado en este entorno.',
}

export const esResultadoDeRespuesta = (valor: string): valor is ResultadoDeRespuesta['kind'] => Object.hasOwn(MENSAJE_DE_RESPUESTA, valor)
