import { AVISOS_DE_AGENDA, ETIQUETAS_DE_AVISO, TIPOS_DE_EVENTO, eventoDelEquipo, integrantesDelEquipo, latestBatch } from '@del-campo/api'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { AgendarEnCalendar } from '@/app/_componentes/AgendarEnCalendar'
import { Cabecera } from '@/app/_componentes/Cabecera'
import { EliminarConDialogo } from '@/app/_componentes/Edicion'
import { borrarEvento, editarEvento } from '@/app/calendario/acciones'
import { FormularioDeEvento } from '@/app/calendario/FormularioDeEvento'
import { opcionesDeIntegrantes, opcionesDeTipo } from '@/app/calendario/opciones'
import { fecha } from '@/lib/formato'
import { consultar, requireAdmitted } from '@/lib/sesion'

export const dynamic = 'force-dynamic'

/** «Del 28/12 al 2/1, todo el día» o «15/12, 10:00 a 11:00»; con varios días, ese horario cada día. */
const cuando = (desde: string, hasta: string, horaDesde: string | null, horaHasta: string | null): string => {
  const dias = desde === hasta ? fecha(desde) : `Del ${fecha(desde)} al ${fecha(hasta)}`
  return horaDesde === null || horaHasta === null
    ? `${dias}, todo el día`
    : `${dias}, ${horaDesde} a ${horaHasta}${desde === hasta ? '' : ' cada día'}`
}

/** Un evento del calendario interno: lo ve y lo edita todo el equipo. */
export default async function EventoPage({ params }: { readonly params: Promise<{ readonly id: string }> }) {
  const principal = await requireAdmitted()
  const { id } = await params
  const [lote, evento, equipo] = await consultar(Promise.all([latestBatch(principal), eventoDelEquipo(principal, id), integrantesDelEquipo(principal)]))
  if (evento === null) notFound()
  const mes = evento.startsOn.slice(0, 7)

  return (
    <main className="envoltorio">
      <Cabecera lote={lote} email={principal.email} />
      <nav className="migas" aria-label="Migas de pan">
        <Link href={`/calendario?mes=${mes}`}>Calendario</Link>
        <span aria-hidden="true">›</span>
        <span>{evento.title}</span>
      </nav>
      <header className="encabezado">
        <div>
          <p className="antetitulo">{TIPOS_DE_EVENTO[evento.kind]}</p>
          <h1>{evento.title}</h1>
          <p className="meta">{cuando(evento.startsOn, evento.endsOn, evento.startsAt, evento.endsAt)}</p>
          <p className="meta">
            Lo creó {evento.createdByName}
            {evento.updatedByName === evento.createdByName ? null : ` · lo cambió por última vez ${evento.updatedByName}`}
            {evento.guests.length === 0 ? null : ` · Invitados: ${evento.guests.map((g) => g.name).join(', ')}`}
          </p>
          <AgendarEnCalendar
            que="EVENTO"
            id={evento.id}
            fecha={evento.startsOn}
            fijo
            aviso={evento.startsAt === null ? '1' : ''}
            avisos={['', ...AVISOS_DE_AGENDA.map(String)].map((valor) => ({ valor, etiqueta: ETIQUETAS_DE_AVISO[valor] ?? valor }))}
            boton="Agregar a Google Calendar"
            ayuda="Va a tu Google Calendar, no al de los invitados. Si después cambia el evento, volvé a tocar «Actualizar en Calendar»."
          />
        </div>
        <div className="fila">
          <EliminarConDialogo boton="Borrar evento" titulo={`¿Borrar el evento «${evento.title}»?`} accion={borrarEvento} ocultos={{ id: evento.id, mes }}>
            <p>Se borra para todo el equipo. No se puede deshacer. Si alguien lo agregó a su Google Calendar, ahí queda hasta que lo borre.</p>
          </EliminarConDialogo>
        </div>
      </header>

      <h2>Editar</h2>
      <FormularioDeEvento
        accion={editarEvento}
        id={evento.id}
        boton="Guardar cambios"
        tipos={opcionesDeTipo}
        integrantes={opcionesDeIntegrantes(equipo)}
        valores={{
          tipo: evento.kind,
          titulo: evento.title,
          desde: evento.startsOn,
          hasta: evento.endsOn,
          todoElDia: evento.startsAt === null,
          horaDesde: evento.startsAt ?? '',
          horaHasta: evento.endsAt ?? '',
          nota: evento.note ?? '',
          invitados: evento.guests.map((g) => g.userId),
        }}
      />
    </main>
  )
}
