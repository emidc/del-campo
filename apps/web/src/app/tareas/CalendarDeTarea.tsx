// La tarea en el Google Calendar de quien mira: guardarla, ver qué día y a qué hora está,
// cambiarla o quitarla. Se consulta en el servidor sin frenar la página.

import { AVISOS_DE_AGENDA, ETIQUETAS_DE_AVISO, estadoEnCalendar } from '@del-campo/api'
import { Suspense } from 'react'

import { consultar, requireAdmitted } from '@/lib/sesion'

import { CalendarDeTareaCliente } from './CalendarDeTareaCliente'

interface Propiedades {
  readonly id: string
  /** La fecha sugerida: el vencimiento o, sin él, hoy. */
  readonly fecha: string
}

const AVISOS = ['', ...AVISOS_DE_AGENDA.map(String)].map((valor) => ({ valor, etiqueta: ETIQUETAS_DE_AVISO[valor] ?? valor }))

async function ConEstado({ id, fecha }: Propiedades) {
  const principal = await requireAdmitted()
  const estado = await consultar(estadoEnCalendar(principal, 'TAREA', id))
  const evento = estado.estado === 'AGENDADO' ? { enlace: estado.enlace, fecha: estado.fecha, hora: estado.hora } : null
  return (
    <CalendarDeTareaCliente
      key={evento === null ? 'sin' : `${evento.fecha ?? ''} ${evento.hora ?? ''}`}
      id={id}
      fecha={fecha}
      evento={evento}
      avisos={AVISOS}
    />
  )
}

export function CalendarDeTarea(props: Propiedades) {
  return (
    <Suspense
      fallback={
        <p className="calendar-tarea calendar-tarea--linea meta" aria-live="polite">
          Consultando Google Calendar…
        </p>
      }
    >
      <ConEstado {...props} />
    </Suspense>
  )
}
