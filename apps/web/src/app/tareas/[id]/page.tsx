import {
  ESTADOS_DE_TAREA,
  gestiones,
  integrantesDelEquipo,
  latestBatch,
  origenDeTarea,
  responsablesPosibles,
  tarea,
} from '@del-campo/api'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import { Cabecera } from '@/app/_componentes/Cabecera'
import { CargaDeAgente } from '@/app/_componentes/CargaDeAgente'
import { EliminarConDialogo, TituloEditable } from '@/app/_componentes/Edicion'
import { etiquetasDeIntegrantes } from '@/app/_componentes/Retrato'
import { errorDeAgenda } from '@/app/agenda/errores'
import { eliminar, pasar, renombrar } from '@/app/tareas/acciones'
import { Asignaciones } from '@/app/tareas/Asignaciones'
import { asignacionesDeTarea } from '@/app/tareas/asignaciones-de-tarea'
import { AvisosDeTareas } from '@/app/tareas/AvisosDeTareas'
import { BarraDeTarea } from '@/app/tareas/BarraDeTarea'
import { CalendarDeTarea } from '@/app/tareas/CalendarDeTarea'
import { chipDeVencimiento } from '@/app/tareas/ChipDeVencimiento'
import { DatosDeTarea } from '@/app/tareas/DatosDeTarea'
import { diaDeCierre } from '@/app/tareas/filtros'
import { renglonesDeHistoria } from '@/app/tareas/historia'
import { HistoriaConNota } from '@/app/tareas/HistoriaConNota'
import { atajosDeFecha, vencimientoDeTarea } from '@/app/tareas/senales'
import { fechaDeHoy } from '@/lib/criterios'
import { consultar, requireAdmitted } from '@/lib/sesion'

import { Historia } from './Historia'

export const dynamic = 'force-dynamic'

export default async function TareaPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ readonly id: string }>
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const principal = await requireAdmitted()
  const { id } = await params
  const sinAgendar = (await searchParams).agenda
  const [lote, t, origen, equipo] = await consultar(
    Promise.all([latestBatch(principal), tarea(principal, id), origenDeTarea(principal, id), integrantesDelEquipo(principal)]),
  )
  if (t === null) notFound()
  const [integrantes, gestionesDelCliente] = await consultar(
    Promise.all([
      responsablesPosibles(principal, t.partyId),
      t.partyId === null ? Promise.resolve([]) : gestiones(principal, { partyId: t.partyId, includeClosed: true }),
    ]),
  )
  const etiquetas = etiquetasDeIntegrantes(integrantes)
  const opcionesDeIntegrantes = integrantes.map((i) => ({ userId: i.userId, etiqueta: etiquetas.get(i) ?? i.name }))
  const hoy = fechaDeHoy()

  return (
    <main className="envoltorio envoltorio--ancho gestiones tareas">
      <AvisosDeTareas>
        <Cabecera lote={lote} email={principal.email} />
        <nav className="migas" aria-label="Migas de pan">
          <Link href="/tareas">Tareas</Link>
          <span aria-hidden="true">›</span>
          <span>{t.title}</span>
        </nav>
        <header className="cabecera-siniestro">
          <div>
            <p className="antetitulo">Tarea</p>
            <TituloEditable titulo={t.title} etiqueta="Nombre de la tarea" accion={renombrar} ocultos={{ id: t.id }} />
            <p className="panel-tarea__cliente">
              {t.partyId === null ? 'Interna, sin cliente' : <Link href={`/parte/${t.partyId}`}>{t.partyName ?? 'sin nombre'}</Link>}
              {t.priority === 'ALTA' ? <span className="chip chip--alta">Prioridad alta</span> : null}
            </p>
            {origen === null ? null : <CargaDeAgente carga={origen} verbo="Creada" />}
          </div>
          <EliminarConDialogo boton="Eliminar tarea" titulo={`¿Eliminar la tarea «${t.title}»?`} accion={eliminar} ocultos={{ id: t.id }}>
            <p>Se borran la tarea, sus asignaciones y su historia. La eliminación es definitiva y no se puede deshacer.</p>
          </EliminarConDialogo>
        </header>

        {typeof sinAgendar === 'string' ? (
          <p className="estado estado--aviso" role="alert">
            La tarea se creó, pero no se pudo agendar en Google Calendar. {errorDeAgenda(sinAgendar)}
          </p>
        ) : null}

        <BarraDeTarea
          id={t.id}
          estado={t.status}
          nombres={ESTADOS_DE_TAREA}
          vence={chipDeVencimiento(vencimientoDeTarea(t, hoy))}
          cerrada={t.doneAt === null ? null : diaDeCierre(t.doneAt)}
          sinHacer={t.actions.filter((a) => a.status === 'PENDIENTE').length}
        />

        <div className="ficha-siniestro">
          <div className="ficha-siniestro__principal">
            <section className="tarjeta">
              <Asignaciones
                origen={{ type: 'TAREA', id: t.id }}
                asignaciones={asignacionesDeTarea(t.actions, hoy)}
                equipo={equipo}
                integrantes={integrantes}
                yo={principal.email}
                atajos={atajosDeFecha(hoy)}
                cerrada={t.status === 'HECHA'}
              />
            </section>
            <section className="tarjeta">
              <HistoriaConNota id={t.id}>
                <Historia eventos={renglonesDeHistoria(t.events, equipo, hoy)} />
              </HistoriaConNota>
            </section>
          </div>
          <aside className="ficha-siniestro__lateral">
            <section className="tarjeta">
              <h2>Datos</h2>
              <DatosDeTarea t={t} integrantes={integrantes} gestiones={gestionesDelCliente} hoy={hoy} />
              {t.status === 'HECHA' ? null : <CalendarDeTarea id={t.id} fecha={t.dueDate ?? hoy} />}
              <details className="pliegue">
                <summary>
                  <span className="pliegue__resumen">Pasar a otra persona con un comentario</span>
                </summary>
                <form action={pasar} className="formulario-compacto">
                  <input type="hidden" name="id" value={t.id} />
                  <div className="campo">
                    <label htmlFor="responsable">Nuevo responsable</label>
                    <select id="responsable" name="responsable" key={t.assignedUserId} defaultValue={t.assignedUserId ?? ''}>
                      <option value="">Sin responsable</option>
                      {opcionesDeIntegrantes.map((i) => (
                        <option key={i.userId} value={i.userId}>
                          {i.etiqueta}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="campo campo--ancho">
                    <label htmlFor="comentario-pase">Comentario (opcional)</label>
                    <input id="comentario-pase" name="comentario" maxLength={2000} />
                  </div>
                  <div className="acciones">
                    <BotonEnviar className="boton boton--chico">Pasar</BotonEnviar>
                  </div>
                </form>
              </details>
            </section>
          </aside>
        </div>
      </AvisosDeTareas>
    </main>
  )
}
