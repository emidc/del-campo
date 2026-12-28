// Lo poco que Broker OS hace en Google Calendar: poner en el calendario de quien toca el
// botón una tarea o el plazo de un siniestro, actualizarlo si ya estaba y borrarlo. Con el permiso de
// esa persona (D-0092), sobre su calendario principal. Contra `fetch` inyectable, para
// probarlo sin red.

import { ErrorDeGoogle, PermisoRevocado, type Fetch } from './gmail.ts'

const API = 'https://www.googleapis.com/calendar/v3/calendars/primary/events'

/** La propiedad privada que guarda qué es el evento en Broker OS, p. ej. `tarea:<id>`. */
export const CLAVE_DE_BROKER_OS = 'brokerOs'

export interface EventoDeCalendar {
  readonly titulo: string
  readonly descripcion: string
  /** `YYYY-MM-DD`. */
  readonly fecha: string
  /** `HH:MM` en hora de Mendoza; `null`: todo el día. */
  readonly hora: string | null
  /**
   * Cuándo termina, si no es lo habitual (un día entero, o media hora con hora): el último
   * día y la hora de fin. Con hora y varios días, se repite el mismo horario cada día.
   */
  readonly hasta?: { readonly fecha: string; readonly hora: string | null } | null
  /** Minutos antes del comienzo; `null`: sin aviso. */
  readonly avisoMinutos: number | null
  /** El link de vuelta a la ficha de Broker OS. */
  readonly enlace: string
  /** Qué es en Broker OS: con esto se encuentra el evento para actualizarlo. */
  readonly clave: string
}

/** Un evento que ya está en el calendario. */
export interface EventoAgendado {
  readonly id: string
  /** Su link en Calendar. */
  readonly enlace: string
  /** El día en que empieza, `YYYY-MM-DD`; `null` si Google no lo informó. */
  readonly fecha: string | null
  /** `HH:MM` en hora de Mendoza; `null`: todo el día. */
  readonly hora: string | null
}

export interface Calendar {
  /** El evento que ya tiene esa clave en el calendario, o `null`. */
  buscar(clave: string): Promise<EventoAgendado | null>
  /** Crea el evento y devuelve su link en Calendar. */
  crear(evento: EventoDeCalendar): Promise<string>
  /** Reemplaza el evento entero (de todo el día a con hora, también) y devuelve su link en Calendar. */
  actualizar(id: string, evento: EventoDeCalendar): Promise<string>
  /** Corre el evento a otro día. La hora, lo que dura, el aviso y lo que se le haya escrito quedan igual. */
  mover(id: string, fecha: string): Promise<void>
  /** Borra el evento. Si ya no estaba, no falla. */
  borrar(id: string): Promise<void>
}

export const ZONA = 'America/Argentina/Mendoza'
/** Lo que dura un evento con hora. */
const DURACION_MINUTOS = 30

const diaSiguiente = (fecha: string): string => {
  const d = new Date(`${fecha}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

const sumarMinutos = (fecha: string, hora: string, minutos: number): string => {
  const d = new Date(`${fecha}T${hora}:00Z`)
  d.setUTCMinutes(d.getUTCMinutes() + minutos)
  return d.toISOString().slice(0, 19)
}

interface MomentoDeGoogle {
  readonly date?: string
  readonly dateTime?: string
  readonly timeZone?: string
}

const EN_MENDOZA = new Intl.DateTimeFormat('sv-SE', { timeZone: ZONA, dateStyle: 'short', timeStyle: 'short' })

/** El día y la hora de Mendoza de un comienzo o un fin de Google. */
const cuandoEs = (m: MomentoDeGoogle | undefined): { readonly fecha: string | null; readonly hora: string | null } => {
  if (m?.date !== undefined) return { fecha: m.date, hora: null }
  if (m?.dateTime === undefined) return { fecha: null, hora: null }
  const [fecha = null, hora = null] = EN_MENDOZA.format(new Date(m.dateTime)).split(' ')
  return { fecha, hora }
}

const correrDias = (m: MomentoDeGoogle, dias: number): MomentoDeGoogle => {
  const correr = (dia: string): string => {
    const d = new Date(`${dia}T00:00:00Z`)
    d.setUTCDate(d.getUTCDate() + dias)
    return d.toISOString().slice(0, 10)
  }
  return m.dateTime === undefined ? { ...m, date: correr(m.date ?? '') } : { ...m, dateTime: correr(m.dateTime.slice(0, 10)) + m.dateTime.slice(10) }
}

/** El cuerpo que se le manda a Calendar. Exportado para probarlo. */
export const cuerpoDeEvento = (evento: EventoDeCalendar): Record<string, unknown> => ({
  summary: evento.titulo,
  description: `${evento.descripcion}\n\nEn Broker OS: ${evento.enlace}`,
  ...(evento.hora === null
    ? { start: { date: evento.fecha }, end: { date: diaSiguiente(evento.hasta?.fecha ?? evento.fecha) } }
    : {
        start: { dateTime: `${evento.fecha}T${evento.hora}:00`, timeZone: ZONA },
        end: {
          dateTime: evento.hasta?.hora == null ? sumarMinutos(evento.fecha, evento.hora, DURACION_MINUTOS) : `${evento.fecha}T${evento.hasta.hora}:00`,
          timeZone: ZONA,
        },
        // Con hora y varios días, el mismo horario cada día hasta el último.
        ...(evento.hasta == null || evento.hasta.fecha <= evento.fecha
          ? {}
          : // UNTIL va en UTC: las 23:59:59 de Mendoza del último día.
          { recurrence: [`RRULE:FREQ=DAILY;UNTIL=${diaSiguiente(evento.hasta.fecha).replaceAll('-', '')}T025959Z`] }),
      }),
  // Un evento de todo el día no ocupa la agenda: los demás te siguen viendo libre.
  transparency: evento.hora === null ? 'transparent' : 'opaque',
  reminders: { useDefault: false, overrides: evento.avisoMinutos === null ? [] : [{ method: 'popup', minutes: evento.avisoMinutos }] },
  source: { title: 'Broker OS', url: evento.enlace },
  extendedProperties: { private: { [CLAVE_DE_BROKER_OS]: evento.clave } },
})

export const calendarCon = (accessToken: string, fetcher: Fetch = fetch): Calendar => {
  const pedir = async (operacion: string, url: string, init?: RequestInit): Promise<Response> => {
    const respuesta = await fetcher(url, {
      ...init,
      headers: { authorization: `Bearer ${accessToken}`, ...(init?.body === undefined ? {} : { 'content-type': 'application/json' }) },
    })
    if (respuesta.status === 401) throw new PermisoRevocado()
    if (!respuesta.ok) throw new ErrorDeGoogle(operacion, respuesta.status)
    return respuesta
  }
  const LINK_POR_DEFECTO = 'https://calendar.google.com/'
  const link = async (respuesta: Response): Promise<string> => ((await respuesta.json()) as { htmlLink?: string }).htmlLink ?? LINK_POR_DEFECTO

  return {
    buscar: async (clave) => {
      const q = new URLSearchParams({
        privateExtendedProperty: `${CLAVE_DE_BROKER_OS}=${clave}`,
        showDeleted: 'false',
        maxResults: '1',
        fields: 'items(id,htmlLink,start)',
      })
      const r = (await (await pedir('buscar en Calendar', `${API}?${q.toString()}`)).json()) as { items?: { id?: string; htmlLink?: string; start?: MomentoDeGoogle }[] }
      const item = r.items?.[0]
      return item?.id === undefined ? null : { id: item.id, enlace: item.htmlLink ?? LINK_POR_DEFECTO, ...cuandoEs(item.start) }
    },
    crear: async (evento) => link(await pedir('crear en Calendar', `${API}?fields=htmlLink`, { method: 'POST', body: JSON.stringify(cuerpoDeEvento(evento)) })),
    actualizar: async (id, evento) =>
      link(
        await pedir('actualizar en Calendar', `${API}/${encodeURIComponent(id)}?fields=htmlLink`, {
          method: 'PUT',
          body: JSON.stringify(cuerpoDeEvento(evento)),
        }),
      ),
    mover: async (id, fecha) => {
      const url = `${API}/${encodeURIComponent(id)}`
      const { start, end } = (await (await pedir('leer de Calendar', `${url}?fields=start,end`)).json()) as { start?: MomentoDeGoogle; end?: MomentoDeGoogle }
      const desde = cuandoEs(start).fecha
      if (start === undefined || end === undefined || desde === null || desde === fecha) return
      const dias = Math.round((Date.parse(fecha) - Date.parse(desde)) / 86_400_000)
      await pedir('mover en Calendar', `${url}?fields=id`, { method: 'PATCH', body: JSON.stringify({ start: correrDias(start, dias), end: correrDias(end, dias) }) })
    },
    borrar: async (id) => {
      const respuesta = await fetcher(`${API}/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { authorization: `Bearer ${accessToken}` } })
      if (respuesta.status === 401) throw new PermisoRevocado()
      // 404 y 410: ya no estaba; para quien lo pidió, el resultado es el mismo.
      if (!respuesta.ok && respuesta.status !== 404 && respuesta.status !== 410) throw new ErrorDeGoogle('borrar en Calendar', respuesta.status)
    },
  }
}
