// Agendar en Google Calendar, opcional: una tarea o el plazo que tiene la compañía para
// pronunciarse sobre un siniestro (30 días de recibida la documentación, art. 56 de la Ley
// de Seguros 17.418). Va al calendario de quien toca el botón, con su permiso (D-0092). Si
// ya estaba agendado, se actualiza el mismo evento: Broker OS lo encuentra por una propiedad
// privada, así que volver a tocar el botón nunca duplica. Si cambia el vencimiento de una
// tarea, el evento se corre con ella. Al revés no: si alguien mueve el evento en Calendar,
// queda como lo dejó. Broker OS sólo lo busca por esa propiedad, para mostrar en la ficha si
// ya está agendado, y lo borra si se pide.

import { TIPOS_DE_EVENTO, getServiceCase, getTask, getTeamEvent } from '@del-campo/db'

import { conDatos } from '../acceso/datos.ts'
import type { Calendar, EventoDeCalendar } from '../correo/calendar.ts'
import { descifrar } from '../correo/cifrado.ts'
import { usaCalendar } from '../correo/config.ts'
import { PermisoRevocado } from '../correo/gmail.ts'
import { casillaDe, estadoDe } from '../correo/recientes.ts'
import { pedirReconexion, type Dependencias } from '../correo/sincronizar.ts'
import { esUuid } from '../polizas/edicion.ts'
import type { Principal } from '../session/admission.ts'

export type DependenciasDeAgenda = Pick<Dependencias, 'sql' | 'clave' | 'tokenDeAcceso'> & {
  readonly calendar: (accessToken: string) => Calendar
  /** URL pública de la app, para el link de vuelta a la ficha. */
  readonly baseUrl: string
}

/** `EVENTO`: un evento del calendario interno; va con sus propias fechas, no con las del pedido. */
export type QueSeAgenda = 'TAREA' | 'PLAZO_DE_SINIESTRO' | 'EVENTO'

/** Cuándo avisa Calendar, en días antes. */
export const AVISOS_DE_AGENDA = [1, 3, 7] as const
export type AvisoDeAgenda = (typeof AVISOS_DE_AGENDA)[number] | null

export const ETIQUETAS_DE_AVISO: Readonly<Record<string, string>> = {
  '': 'Sin aviso',
  '1': 'Un día antes',
  '3': 'Tres días antes',
  '7': 'Una semana antes',
}

/** Los días que tiene la compañía para pronunciarse desde que recibió la documentación. */
export const DIAS_PARA_PRONUNCIARSE = 30

export interface PedidoDeAgenda {
  readonly que: QueSeAgenda
  readonly id: string
  /** `YYYY-MM-DD`. */
  readonly fecha: string
  /** `HH:MM`; `null`: todo el día. */
  readonly hora: string | null
  readonly aviso: AvisoDeAgenda
}

/** Por qué no se pudo. `RECONECTAR`: falta el permiso de Calendar o Google lo cortó. */
export type FalloDeAgenda = 'SIN_CONFIGURAR' | 'SIN_CONECTAR' | 'RECONECTAR' | 'INEXISTENTE' | 'INVALIDO' | 'ERROR'

export type ResultadoDeAgenda = { readonly estado: 'AGENDADO' | 'ACTUALIZADO'; readonly enlace: string } | { readonly estado: FalloDeAgenda }

const FECHA = /^\d{4}-\d{2}-\d{2}$/
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/

/** Los minutos antes del comienzo. Con hora: tantos días antes, a la misma hora. Todo el día: a las 9 de ese día. */
export const minutosDeAviso = (aviso: AvisoDeAgenda, conHora: boolean): number | null =>
  aviso === null ? null : aviso * 24 * 60 - (conHora ? 0 : 9 * 60)

/** La fecha que se sugiere para el plazo: 30 días después de cerrar Documentación, o de hoy. */
export const plazoSugerido = (documentacionCompleta: string | null, hoy: string): string => {
  const d = new Date(`${(documentacionCompleta ?? hoy).slice(0, 10)}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + DIAS_PARA_PRONUNCIARSE)
  return d.toISOString().slice(0, 10)
}

/** Las etapas en las que se espera que la compañía se pronuncie: después de Documentación y antes del pago. */
export const esperaPronunciamiento = (etapa: string | null): boolean => etapa === 'INSPECCION' || etapa === 'LIQUIDACION'

type Contenido = Pick<EventoDeCalendar, 'titulo' | 'descripcion' | 'enlace' | 'clave'> & {
  /** Las fechas propias de lo que se agenda (un evento del calendario interno); si no, valen las del pedido. */
  readonly cuando?: Pick<EventoDeCalendar, 'fecha' | 'hora' | 'hasta'>
}

const contenidoDe = async (deps: DependenciasDeAgenda, principal: Principal, que: QueSeAgenda, id: string): Promise<Contenido | null> =>
  conDatos(deps.sql, principal, async (tx) => {
    const base = deps.baseUrl.replace(/\/+$/, '')
    if (que === 'TAREA') {
      const t = await getTask(tx, id)
      if (t === null) return null
      return {
        titulo: t.title,
        descripcion: [t.partyId === null ? null : `Cliente: ${t.partyName ?? 'sin nombre'}`, t.policyNumber === null ? null : `Póliza: ${t.policyNumber}`]
          .filter((l) => l !== null)
          .join('\n'),
        enlace: `${base}/tareas/${id}`,
        clave: `tarea:${id}`,
      }
    }
    if (que === 'EVENTO') {
      const e = await getTeamEvent(tx, id)
      if (e === null) return null
      return {
        titulo: e.title,
        descripcion: [
          `${TIPOS_DE_EVENTO[e.kind]} del calendario de Broker OS, creado por ${e.createdByName}.`,
          e.guests.length === 0 ? null : `Invitados: ${e.guests.map((g) => g.name).join(', ')}`,
          e.note,
        ]
          .filter((l) => l !== null)
          .join('\n'),
        enlace: `${base}/calendario/${id}`,
        clave: `evento:${id}`,
        cuando: { fecha: e.startsOn, hora: e.startsAt, hasta: { fecha: e.endsOn, hora: e.endsAt } },
      }
    }
    const g = await getServiceCase(tx, id)
    if (g?.claimStage == null) return null
    return {
      titulo: `Plazo de la compañía: ${g.title}`,
      descripcion: [
        `Vence el plazo de ${String(DIAS_PARA_PRONUNCIARSE)} días que tiene la compañía para pronunciarse sobre el siniestro (art. 56, Ley 17.418).`,
        `Cliente: ${g.partyName ?? 'sin nombre'}`,
        g.policyNumber === null ? null : `Póliza: ${g.policyNumber}`,
      ]
        .filter((l) => l !== null)
        .join('\n'),
      enlace: `${base}/siniestros/${id}`,
      clave: `siniestro:${id}`,
    }
  })

const motivoDe = (error: unknown): string => (error instanceof Error ? `${error.name}: ${error.message}` : 'error')

/** El Calendar de quien está en sesión y lo que se agenda, o por qué no se puede. */
const prepararCon = async (
  deps: DependenciasDeAgenda,
  principal: Principal,
  que: QueSeAgenda,
  id: string,
): Promise<{ readonly fallo: FalloDeAgenda } | { readonly fallo: null; readonly contenido: Contenido; readonly casilla: string; readonly calendar: () => Promise<Calendar> }> => {
  if (!esUuid(id)) return { fallo: 'INVALIDO' }
  const contenido = await contenidoDe(deps, principal, que, id)
  if (contenido === null) return { fallo: 'INEXISTENTE' }
  const casilla = await casillaDe(deps.sql, principal)
  const estado = estadoDe(casilla)
  if (casilla === null || estado !== null) return { fallo: estado ?? 'SIN_CONECTAR' }
  const refresh = casilla.refreshToken
  if (refresh === null || !usaCalendar(casilla.scopes)) return { fallo: 'RECONECTAR' }
  return { fallo: null, contenido, casilla: casilla.id, calendar: async () => deps.calendar(await deps.tokenDeAcceso(descifrar(refresh, deps.clave))) }
}

/** Corre la llamada a Google; un permiso revocado pide reconectar y cualquier otro error queda en el log. */
const conGoogle = async <T>(deps: DependenciasDeAgenda, casilla: string, que: string, llamada: () => Promise<T>): Promise<T | 'RECONECTAR' | 'ERROR'> => {
  try {
    return await llamada()
  } catch (error) {
    if (error instanceof PermisoRevocado) {
      await pedirReconexion(deps.sql, casilla)
      return 'RECONECTAR'
    }
    console.error(`[agenda] no se ${que}: ${motivoDe(error)}`)
    return 'ERROR'
  }
}

/** Pone la tarea o el plazo en el calendario de quien está en sesión, o actualiza el evento que ya estaba. */
export const agendarCon = async (deps: DependenciasDeAgenda, principal: Principal, pedido: PedidoDeAgenda): Promise<ResultadoDeAgenda> => {
  if (!FECHA.test(pedido.fecha) || (pedido.hora !== null && !HORA.test(pedido.hora))) return { estado: 'INVALIDO' }
  if (pedido.aviso !== null && !AVISOS_DE_AGENDA.includes(pedido.aviso)) return { estado: 'INVALIDO' }

  const listo = await prepararCon(deps, principal, pedido.que, pedido.id)
  if (listo.fallo !== null) return { estado: listo.fallo }

  const { cuando, ...contenido } = listo.contenido
  const fechas = cuando ?? { fecha: pedido.fecha, hora: pedido.hora, hasta: null }
  const evento: EventoDeCalendar = { ...contenido, ...fechas, avisoMinutos: minutosDeAviso(pedido.aviso, fechas.hora !== null) }
  const r = await conGoogle(deps, listo.casilla, 'agendó', async (): Promise<ResultadoDeAgenda> => {
    const calendar = await listo.calendar()
    const existente = await calendar.buscar(listo.contenido.clave)
    return existente === null
      ? { estado: 'AGENDADO', enlace: await calendar.crear(evento) }
      : { estado: 'ACTUALIZADO', enlace: await calendar.actualizar(existente.id, evento) }
  })
  return typeof r === 'string' ? { estado: r } : r
}

export type EstadoEnCalendar =
  /** Está en el calendario de quien consulta. */
  | { readonly estado: 'AGENDADO'; readonly enlace: string; readonly fecha: string | null; readonly hora: string | null }
  /** No está, o no se puede saber (sin Gmail conectado, sin permiso, Google caído): se ofrece agendar. */
  | { readonly estado: 'SIN_AGENDAR' }

/** Si la tarea o el plazo ya está en el calendario de quien consulta. Nunca falla: ante la duda, ofrece agendar. */
export const estadoEnCalendarCon = async (deps: DependenciasDeAgenda, principal: Principal, que: QueSeAgenda, id: string): Promise<EstadoEnCalendar> => {
  const listo = await prepararCon(deps, principal, que, id)
  if (listo.fallo !== null) return { estado: 'SIN_AGENDAR' }
  // Es sólo una lectura: si Google falla no se marca la casilla para reconectar; eso lo hace agendar o borrar.
  try {
    const r = await (await listo.calendar()).buscar(listo.contenido.clave)
    return r === null ? { estado: 'SIN_AGENDAR' } : { estado: 'AGENDADO', enlace: r.enlace, fecha: r.fecha, hora: r.hora }
  } catch (error) {
    console.error(`[agenda] no se consultó: ${motivoDe(error)}`)
    return { estado: 'SIN_AGENDAR' }
  }
}

/**
 * Cambió el vencimiento de una tarea: si estaba agendada para el día en que vencía, el evento
 * se corre al nuevo. Si se agendó para otro día, a propósito, no se toca. Sólo en el
 * calendario de quien hace el cambio. Nunca falla: el vencimiento ya quedó guardado.
 */
export const moverEnCalendarCon = async (deps: DependenciasDeAgenda, principal: Principal, id: string, antes: string, ahora: string): Promise<boolean> => {
  if (antes === ahora || !FECHA.test(ahora)) return false
  const listo = await prepararCon(deps, principal, 'TAREA', id)
  if (listo.fallo !== null) return false
  const r = await conGoogle(deps, listo.casilla, 'movió', async () => {
    const calendar = await listo.calendar()
    const existente = await calendar.buscar(listo.contenido.clave)
    if (existente?.fecha !== antes) return false
    await calendar.mover(existente.id, ahora)
    return true
  })
  return r === true
}

export type ResultadoDeQuitar = { readonly estado: 'BORRADO' } | { readonly estado: FalloDeAgenda }

/** Borra el evento de la tarea o del plazo del calendario de quien está en sesión. Si no estaba, también es «borrado». */
export const quitarDeCalendarCon = async (deps: DependenciasDeAgenda, principal: Principal, que: QueSeAgenda, id: string): Promise<ResultadoDeQuitar> => {
  const listo = await prepararCon(deps, principal, que, id)
  if (listo.fallo !== null) return { estado: listo.fallo }
  const r = await conGoogle(deps, listo.casilla, 'borró', async () => {
    const calendar = await listo.calendar()
    const existente = await calendar.buscar(listo.contenido.clave)
    if (existente !== null) await calendar.borrar(existente.id)
    return 'BORRADO' as const
  })
  return { estado: r }
}
