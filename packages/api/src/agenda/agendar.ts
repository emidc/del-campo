// Agendar en Google Calendar, opcional: una tarea o el plazo que tiene la compañía para
// pronunciarse sobre un siniestro (30 días de recibida la documentación, art. 56 de la Ley
// de Seguros 17.418). Va al calendario de quien toca el botón, con su permiso (D-0092). Si
// ya estaba agendado, se actualiza el mismo evento: Broker OS lo encuentra por una propiedad
// privada, así que volver a tocar el botón nunca duplica. Broker OS no lee el calendario ni
// lo sincroniza: si alguien mueve el evento en Calendar, queda como lo dejó.

import { getServiceCase, getTask } from '@del-campo/db'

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

export type QueSeAgenda = 'TAREA' | 'PLAZO_DE_SINIESTRO'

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

export type ResultadoDeAgenda =
  | { readonly estado: 'AGENDADO' | 'ACTUALIZADO'; readonly enlace: string }
  /** `RECONECTAR`: falta el permiso de Calendar o Google lo cortó. */
  | { readonly estado: 'SIN_CONFIGURAR' | 'SIN_CONECTAR' | 'RECONECTAR' | 'INEXISTENTE' | 'INVALIDO' | 'ERROR' }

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

type Contenido = Pick<EventoDeCalendar, 'titulo' | 'descripcion' | 'enlace' | 'clave'>

const contenidoDe = async (deps: DependenciasDeAgenda, principal: Principal, que: QueSeAgenda, id: string): Promise<Contenido | null> =>
  conDatos(deps.sql, principal, async (tx) => {
    const base = deps.baseUrl.replace(/\/+$/, '')
    if (que === 'TAREA') {
      const t = await getTask(tx, id)
      if (t === null) return null
      return {
        titulo: t.title,
        descripcion: [`Cliente: ${t.partyName ?? 'sin nombre'}`, t.policyNumber === null ? null : `Póliza: ${t.policyNumber}`]
          .filter((l) => l !== null)
          .join('\n'),
        enlace: `${base}/tareas/${id}`,
        clave: `tarea:${id}`,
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
      enlace: `${base}/gestiones/${id}`,
      clave: `siniestro:${id}`,
    }
  })

const motivoDe = (error: unknown): string => (error instanceof Error ? `${error.name}: ${error.message}` : 'error')

/** Pone la tarea o el plazo en el calendario de quien está en sesión, o actualiza el evento que ya estaba. */
export const agendarCon = async (deps: DependenciasDeAgenda, principal: Principal, pedido: PedidoDeAgenda): Promise<ResultadoDeAgenda> => {
  if (!esUuid(pedido.id) || !FECHA.test(pedido.fecha) || (pedido.hora !== null && !HORA.test(pedido.hora))) return { estado: 'INVALIDO' }
  if (pedido.aviso !== null && !AVISOS_DE_AGENDA.includes(pedido.aviso)) return { estado: 'INVALIDO' }

  const contenido = await contenidoDe(deps, principal, pedido.que, pedido.id)
  if (contenido === null) return { estado: 'INEXISTENTE' }

  const casilla = await casillaDe(deps.sql, principal)
  const estado = estadoDe(casilla)
  if (casilla === null || estado !== null) return { estado: estado ?? 'SIN_CONECTAR' }
  if (casilla.refreshToken === null || !usaCalendar(casilla.scopes)) return { estado: 'RECONECTAR' }

  const evento: EventoDeCalendar = {
    ...contenido,
    fecha: pedido.fecha,
    hora: pedido.hora,
    avisoMinutos: minutosDeAviso(pedido.aviso, pedido.hora !== null),
  }
  try {
    const calendar = deps.calendar(await deps.tokenDeAcceso(descifrar(casilla.refreshToken, deps.clave)))
    const existente = await calendar.buscar(contenido.clave)
    return existente === null
      ? { estado: 'AGENDADO', enlace: await calendar.crear(evento) }
      : { estado: 'ACTUALIZADO', enlace: await calendar.actualizar(existente, evento) }
  } catch (error) {
    if (error instanceof PermisoRevocado) {
      await pedirReconexion(deps.sql, casilla.id)
      return { estado: 'RECONECTAR' }
    }
    console.error(`[agenda] no se agendó: ${motivoDe(error)}`)
    return { estado: 'ERROR' }
  }
}
