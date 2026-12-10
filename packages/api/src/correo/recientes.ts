// «Mis correos recientes» (T-0073): la otra vía para marcar, además de la etiqueta en Gmail.
// Cada persona ve sus últimos correos, leídos de su Gmail en el momento, con los de clientes
// conocidos destacados, y guarda los que importan. La lista no se guarda en ningún lado y
// sólo la ve su dueño: se arma con su propia casilla, a partir de su sesión.
//
// Guardar desde acá es lo mismo que marcar con la etiqueta: se copia el hilo entero, las
// respuestas que lleguen después se suman solas y el hilo queda con la etiqueta en Gmail.
// Una casilla conectada antes del permiso para etiquetar guarda igual, sin la etiqueta.

import type { Conexion } from '../comunicacion/persistence/database.ts'
import type { Principal } from '../session/admission.ts'
import { descifrar } from './cifrado.ts'
import { puedeEtiquetar } from './config.ts'
import { usuarioDe } from './conexion.ts'
import { PermisoRevocado, type Gmail } from './gmail.ts'
import { entidades, leerCorreo, seGuarda, titulo } from './mime.ts'
import {
  clientesPorDireccion,
  guardarHilo,
  participantes,
  pedirReconexion,
  type Casilla,
  type Dependencias,
} from './sincronizar.ts'

/** Cuántos hilos muestra la lista. */
export const RECIENTES = 20
/** Hasta cuántos caracteres de búsqueda se pasan a Gmail. */
export const BUSQUEDA_MAXIMA = 200
/** Cuántos hilos se piden a Gmail a la vez: el límite de Google es por segundo y por casilla. */
const EN_PARALELO = 5

/** Lo que nunca es un correo para guardar: chats de Google y borradores. */
const FUERA = '-in:chats -in:drafts'
/** Sin búsqueda, tampoco las pestañas de promociones y redes sociales. */
const SIN_RUIDO = '-category:promotions -category:social'

/** La búsqueda de Gmail para la lista: la de la persona, o los últimos sin ruido. */
export const consultaDeRecientes = (busqueda: string): string => {
  const texto = busqueda.trim().slice(0, BUSQUEDA_MAXIMA)
  return texto === '' ? `${FUERA} ${SIN_RUIDO}` : `(${texto}) ${FUERA}`
}

export interface CorreoReciente {
  readonly gmailThreadId: string
  readonly asunto: string
  /** Quién envió el último correo del hilo. */
  readonly de: { readonly direccion: string; readonly nombre: string | null }
  readonly fecha: Date
  readonly fragmento: string
  readonly correos: number
  /** El cliente al que llevan las direcciones de afuera del equipo, si llevan a uno solo. */
  readonly cliente: { readonly id: string; readonly nombre: string } | null
  /** El hilo en Broker OS, si ya está guardado (por esta casilla o por otra). */
  readonly guardado: string | null
  /** El equipo lo quitó de Broker OS: no se vuelve a guardar. */
  readonly quitado: boolean
}

export type Recientes =
  | { readonly estado: 'SIN_CONFIGURAR' | 'SIN_CONECTAR' | 'RECONECTAR' | 'ERROR' }
  | {
      readonly estado: 'OK'
      readonly email: string
      /** Falso si conectó antes del permiso para etiquetar: guarda igual, pero sin la etiqueta. */
      readonly puedeEtiquetar: boolean
      readonly correos: readonly CorreoReciente[]
    }

export type ResultadoDeGuardar =
  | {
      readonly estado: 'GUARDADO'
      readonly hiloId: string
      /** Si quedó con la etiqueta en Gmail: falso si la casilla tiene que reconectar o Gmail falló. */
      readonly etiquetado: boolean
    }
  | { readonly estado: 'SIN_CONFIGURAR' | 'SIN_CONECTAR' | 'RECONECTAR' | 'QUITADO' | 'VACIO' | 'ERROR' }

export type FilaDeCasilla = Omit<Casilla, 'refreshToken'> & {
  readonly status: string
  readonly refreshToken: Uint8Array | null
  readonly scopes: readonly string[]
}

/** La casilla de quien está en sesión, si es del equipo. Con la conexión dueña: lleva el permiso. */
export const casillaDe = async (sql: Conexion, principal: Principal): Promise<FilaDeCasilla | null> => {
  const userId = await usuarioDe(sql, principal)
  return userId === null ? null : casillaDeUsuario(sql, userId)
}

/** La casilla de un integrante ya identificado, con la conexión dueña. */
export const casillaDeUsuario = async (sql: Conexion, userId: string): Promise<FilaDeCasilla | null> => {
  const [fila] = await sql<FilaDeCasilla[]>`
    select id, user_id as "userId", email_address as "emailAddress", refresh_token as "refreshToken",
           label_id as "labelId", history_id as "historyId", last_sync_at as "lastSyncAt", status, scopes
    from communication.mailbox where user_id = ${userId}`
  return fila ?? null
}

const enTandas = async <T, R>(items: readonly T[], tamano: number, f: (item: T) => Promise<R>): Promise<R[]> => {
  const resultados: R[] = []
  for (let i = 0; i < items.length; i += tamano) {
    resultados.push(...(await Promise.all(items.slice(i, i + tamano).map(f))))
  }
  return resultados
}

/** Cuál de los hilos ya está en Broker OS: por esta casilla, o por el Message-ID de un correo. */
const yaGuardados = async (
  sql: Conexion,
  casilla: string,
  hilos: readonly { readonly id: string; readonly messageIds: readonly string[] }[],
): Promise<Map<string, { readonly hilo: string | null; readonly quitado: boolean }>> => {
  const propios = await sql<{ gmail: string; hilo: string; quitado: boolean }[]>`
    select s.gmail_thread_id as gmail, t.id as hilo, t.removed_at is not null as quitado
    from communication.email_thread_source s
    join communication.email_thread t on t.id = s.email_thread_id
    where s.mailbox_id = ${casilla} and s.gmail_thread_id = any(${hilos.map((h) => h.id)}::text[])`
  const porMensaje = await sql<{ messageId: string; hilo: string }[]>`
    select m.rfc_message_id as "messageId", m.email_thread_id as hilo
    from communication.email_message m
    join communication.email_thread t on t.id = m.email_thread_id
    where t.removed_at is null and m.rfc_message_id = any(${hilos.flatMap((h) => h.messageIds)}::text[])`
  const hiloDe = new Map(porMensaje.map((f) => [f.messageId, f.hilo]))
  return new Map(
    hilos.map((h) => {
      const propio = propios.find((f) => f.gmail === h.id)
      const otro = h.messageIds.map((m) => hiloDe.get(m)).find((x) => x !== undefined) ?? null
      return [h.id, { hilo: propio?.quitado === false ? propio.hilo : otro, quitado: propio?.quitado === true && otro === null }]
    }),
  )
}

const nombres = async (sql: Conexion, ids: readonly string[]): Promise<Map<string, string>> =>
  new Map(
    (
      await sql<{ id: string; nombre: string | null }[]>`
        select pa.id,
               coalesce(nullif(concat_ws(' ', pp.first_name, pp.last_name), ''), op.trade_name, op.legal_name, pa.display_name_cache)
                 as nombre
        from public.party pa
        left join public.person_profile pp on pp.party_id = pa.id
        left join public.organization_profile op on op.party_id = pa.id
        where pa.id = any(${[...ids]}::uuid[])`
    ).map((f) => [f.id, f.nombre ?? 'Cliente']),
  )

const conGmail = async <T>(
  deps: Dependencias,
  casilla: FilaDeCasilla,
  accion: (gmail: Gmail, conPermiso: Casilla) => Promise<T>,
): Promise<T | 'RECONECTAR' | 'ERROR'> => {
  const { refreshToken } = casilla
  if (refreshToken === null) return 'RECONECTAR'
  try {
    return await accion(deps.gmail(await deps.tokenDeAcceso(descifrar(refreshToken, deps.clave))), { ...casilla, refreshToken })
  } catch (error) {
    if (error instanceof PermisoRevocado) {
      await pedirReconexion(deps.sql, casilla.id)
      return 'RECONECTAR'
    }
    // Sólo el tipo y el mensaje propio: nunca contenido de correos.
    console.error(`[correo] recientes: ${error instanceof Error ? `${error.name}: ${error.message}` : 'error'}`)
    return 'ERROR'
  }
}

export const estadoDe = (casilla: FilaDeCasilla | null): 'SIN_CONECTAR' | 'RECONECTAR' | null =>
  casilla === null || casilla.status === 'DISCONNECTED' ? 'SIN_CONECTAR' : casilla.status === 'RECONNECT' ? 'RECONECTAR' : null

/** Los últimos hilos de la casilla de quien mira, o los que cumplen `busqueda`. No guarda nada. */
export const correosRecientesCon = async (deps: Dependencias, principal: Principal, busqueda: string): Promise<Recientes> => {
  const casilla = await casillaDe(deps.sql, principal)
  const estado = estadoDe(casilla)
  if (casilla === null || estado !== null) return { estado: estado ?? 'SIN_CONECTAR' }

  const hilos = await conGmail(deps, casilla, async (gmail) => {
    const ids = await gmail.buscarHilos(consultaDeRecientes(busqueda), RECIENTES)
    return enTandas(ids, EN_PARALELO, (id) => gmail.resumenDeHilo(id))
  })
  if (hilos === 'RECONECTAR' || hilos === 'ERROR') return { estado: hilos }

  const leidos = hilos.flatMap((h) => {
    const mensajes = (h.messages ?? []).filter(seGuarda)
    const ultimo = mensajes.at(-1)
    if (ultimo === undefined) return []
    return [{ id: h.id, correos: mensajes.map(leerCorreo), fragmento: entidades(ultimo.snippet ?? '') }]
  })
  const guardados = await yaGuardados(
    deps.sql,
    casilla.id,
    leidos.map((h) => ({ id: h.id, messageIds: h.correos.map((c) => c.rfcMessageId) })),
  )
  const clientes = new Map<string, string | null>()
  for (const h of leidos) {
    const encontrados = await clientesPorDireccion(deps.sql, participantes(h.correos, casilla.emailAddress))
    clientes.set(h.id, encontrados.length === 1 ? (encontrados[0] ?? null) : null)
  }
  const nombreDe = await nombres(deps.sql, [...new Set([...clientes.values()].filter((c) => c !== null))])

  const correos = leidos.map((h): CorreoReciente => {
    const ultimo = h.correos.reduce((a, b) => (b.sentAt > a.sentAt ? b : a))
    const cliente = clientes.get(h.id) ?? null
    const guardado = guardados.get(h.id)
    return {
      gmailThreadId: h.id,
      asunto: titulo(h.correos[0]?.subject ?? ''),
      de: { direccion: ultimo.from.address, nombre: ultimo.from.name },
      fecha: ultimo.sentAt,
      fragmento: h.fragmento,
      correos: h.correos.length,
      cliente: cliente === null ? null : { id: cliente, nombre: nombreDe.get(cliente) ?? 'Cliente' },
      guardado: guardado?.hilo ?? null,
      quitado: guardado?.quitado ?? false,
    }
  })
  return { estado: 'OK', email: casilla.emailAddress, puedeEtiquetar: puedeEtiquetar(casilla.scopes), correos }
}

const ID_DE_GMAIL = /^[A-Za-z0-9_-]{1,64}$/

/**
 * Guarda el hilo `gmailThreadId` de la casilla de quien mira, como si lo hubiera marcado con
 * la etiqueta. Devuelve el hilo en Broker OS para seguir ahí con el cliente y el tema.
 */
export const guardarRecienteCon = async (deps: Dependencias, principal: Principal, gmailThreadId: string): Promise<ResultadoDeGuardar> => {
  if (!ID_DE_GMAIL.test(gmailThreadId)) return { estado: 'ERROR' }
  const casilla = await casillaDe(deps.sql, principal)
  const estado = estadoDe(casilla)
  if (casilla === null || estado !== null) return { estado: estado ?? 'SIN_CONECTAR' }

  const guardado = await conGmail(deps, casilla, async (gmail, conPermiso) => {
    await guardarHilo(deps, conPermiso, await gmail.hilo(gmailThreadId), true)
    if (!puedeEtiquetar(casilla.scopes)) return 'SIN_ETIQUETA' as const
    // La etiqueta es lo mejor posible: si falla, el hilo igual quedó guardado.
    return gmail.etiquetarHilo(gmailThreadId, [casilla.labelId], []).then(
      () => 'ETIQUETADO' as const,
      (error: unknown) => {
        if (error instanceof PermisoRevocado) throw error
        console.error(`[correo] no se puso la etiqueta: ${error instanceof Error ? `${error.name}: ${error.message}` : 'error'}`)
        return 'SIN_ETIQUETA' as const
      },
    )
  })
  if (guardado === 'RECONECTAR' || guardado === 'ERROR') return { estado: guardado }

  const [fuente] = await deps.sql<{ hilo: string; quitado: boolean }[]>`
    select t.id as hilo, t.removed_at is not null as quitado
    from communication.email_thread_source s
    join communication.email_thread t on t.id = s.email_thread_id
    where s.mailbox_id = ${casilla.id} and s.gmail_thread_id = ${gmailThreadId}`
  if (fuente === undefined) return { estado: 'VACIO' }
  return fuente.quitado ? { estado: 'QUITADO' } : { estado: 'GUARDADO', hiloId: fuente.hilo, etiquetado: guardado === 'ETIQUETADO' }
}
