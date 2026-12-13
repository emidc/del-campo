// «Agendar en Google Calendar», opcional, en la ficha de una tarea o de un siniestro y en el
// panel de una tarea. Si ya está en el Calendar de quien mira se consulta en el servidor,
// sin frenar la página: mientras Google responde se ve «Consultando Google Calendar…».

import { estadoEnCalendar } from '@del-campo/api'
import { Suspense } from 'react'

import { consultar, requireAdmitted } from '@/lib/sesion'

import { AgendarEnCalendarCliente, type PropiedadesDeAgenda } from './AgendarEnCalendarCliente'

async function ConEstado(props: PropiedadesDeAgenda) {
  const principal = await requireAdmitted()
  const estado = await consultar(estadoEnCalendar(principal, props.que, props.id))
  return <AgendarEnCalendarCliente {...props} enlace={estado.estado === 'AGENDADO' ? estado.enlace : null} />
}

export function AgendarEnCalendar(props: PropiedadesDeAgenda) {
  return (
    <Suspense
      fallback={
        <p className="agenda meta" aria-live="polite">
          Consultando Google Calendar…
        </p>
      }
    >
      <ConEstado {...props} />
    </Suspense>
  )
}
