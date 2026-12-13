// Panel lateral de una tarea, abierto desde el tablero o la lista con `?tarea=<id>`: los
// datos que más se tocan, editables en el lugar, un comentario rápido y la historia. Lo
// demás (acciones del equipo, pasar con comentario, eliminar) queda en la ficha completa.

import type { ServiceCaseSummary, TaskDetail, TeamMemberProfile } from '@del-campo/api'
import {
  AVISOS_DE_AGENDA,
  ESTADOS_DE_TAREA,
  ETIQUETAS_DE_AVISO,
  PRIORIDADES_DE_TAREA,
  SEGUIMIENTOS_DE_TAREA,
  TASK_FOLLOW_UPS,
  TASK_PRIORITIES,
  TASK_STATUSES,
} from '@del-campo/api'
import Link from 'next/link'

import { AgendarEnCalendar } from '@/app/_componentes/AgendarEnCalendar'
import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import { CampoEditable, TituloEditable } from '@/app/_componentes/Edicion'
import { IconoCruz } from '@/app/_componentes/Iconos'
import { Retrato, etiquetasDeIntegrantes } from '@/app/_componentes/Retrato'
import { comentar, editarCampo, renombrar } from '@/app/tareas/acciones'
import { fecha } from '@/lib/formato'

import { Historia } from './[id]/Historia'
import { CasillaSemanal } from './CasillaSemanal'
import { CerrarConEscape } from './CerrarConEscape'
import { renglonesDeHistoria } from './historia'

export function PanelDeTarea({
  tarea: t,
  integrantes,
  gestiones,
  cerrar,
}: {
  readonly tarea: TaskDetail
  readonly integrantes: readonly TeamMemberProfile[]
  readonly gestiones: readonly ServiceCaseSummary[]
  /** La misma pantalla sin el panel. */
  readonly cerrar: string
}) {
  const etiquetas = etiquetasDeIntegrantes(integrantes)
  const responsable = integrantes.find((i) => i.userId === t.assignedUserId)
  const campo = (nombre: string) => ({ id: t.id, campo: nombre })

  return (
    <aside className="panel-tarea" aria-label={`Tarea: ${t.title}`}>
      <CerrarConEscape href={cerrar} />
      <header className="panel-tarea__cabecera">
        <div>
          <p className="antetitulo">Tarea</p>
          <TituloEditable titulo={t.title} etiqueta="Nombre de la tarea" accion={renombrar} ocultos={{ id: t.id }} />
        </div>
        <Link href={cerrar} scroll={false} className="boton-icono" aria-label="Cerrar panel" title="Cerrar (Esc)">
          <IconoCruz />
        </Link>
      </header>

      <div className="panel-tarea__cuerpo">
        <dl className="kv kv--panel">
          <CampoEditable
            etiqueta="Estado"
            valor={t.status}
            tipo="select"
            opciones={TASK_STATUSES.map((e) => ({ valor: e, etiqueta: ESTADOS_DE_TAREA[e] }))}
            accion={editarCampo}
            ocultos={campo('estado')}
          >
            {ESTADOS_DE_TAREA[t.status]}
          </CampoEditable>
          <CampoEditable
            etiqueta="Responsable"
            valor={t.assignedUserId ?? ''}
            tipo="select"
            opciones={[{ valor: '', etiqueta: 'Sin responsable' }, ...integrantes.map((i) => ({ valor: i.userId, etiqueta: etiquetas.get(i) ?? i.name }))]}
            accion={editarCampo}
            ocultos={campo('responsable')}
          >
            {t.assignedUserId === null ? (
              'Nadie'
            ) : (
              <span className="persona">
                <Retrato usuario={t.assignedUserId} nombre={t.assignedName ?? ''} conFoto={responsable?.hasPhoto ?? false} />
                <span>{t.assignedName ?? 'integrante dado de baja'}</span>
              </span>
            )}
          </CampoEditable>
          <CampoEditable etiqueta="Vencimiento" valor={t.dueDate ?? ''} tipo="date" accion={editarCampo} ocultos={campo('vencimiento')}>
            {t.dueDate === null ? 'Sin fecha' : fecha(t.dueDate)}
          </CampoEditable>
          <CampoEditable
            etiqueta="Prioridad"
            valor={t.priority ?? ''}
            tipo="select"
            opciones={[{ valor: '', etiqueta: 'Sin prioridad' }, ...TASK_PRIORITIES.map((p) => ({ valor: p, etiqueta: PRIORIDADES_DE_TAREA[p] }))]}
            accion={editarCampo}
            ocultos={campo('prioridad')}
          >
            {t.priority === null ? '—' : PRIORIDADES_DE_TAREA[t.priority]}
          </CampoEditable>
          <CampoEditable
            etiqueta="Seguimiento"
            valor={t.followUp ?? ''}
            tipo="select"
            opciones={[{ valor: '', etiqueta: 'Sin seguimiento' }, ...TASK_FOLLOW_UPS.map((s) => ({ valor: s, etiqueta: SEGUIMIENTOS_DE_TAREA[s] }))]}
            accion={editarCampo}
            ocultos={campo('seguimiento')}
          >
            {t.followUp === null ? '—' : SEGUIMIENTOS_DE_TAREA[t.followUp]}
          </CampoEditable>
          <dt>Cliente</dt>
          <dd className="nombre">
            {t.partyId === null ? 'Sin cliente' : <Link href={`/parte/${t.partyId}`}>{t.partyName ?? 'sin nombre'}</Link>}
          </dd>
          <CampoEditable
            etiqueta="Gestión"
            valor={t.serviceCaseId ?? ''}
            tipo="select"
            opciones={[{ valor: '', etiqueta: 'Sin gestión' }, ...gestiones.map((g) => ({ valor: g.id, etiqueta: g.title }))]}
            accion={editarCampo}
            ocultos={campo('gestion')}
          >
            {t.serviceCaseId === null ? '—' : <Link href={`/gestiones/${t.serviceCaseId}`}>{t.serviceCaseTitle}</Link>}
          </CampoEditable>
          <dt>Póliza</dt>
          <dd>{t.policyId === null ? '—' : <Link href={`/poliza/${t.policyId}`}>{t.policyNumber}</Link>}</dd>
          <dt>Tarea de la semana</dt>
          <dd>
            <CasillaSemanal key={String(t.weekly)} tarea={t.id} semanal={t.weekly} />
          </dd>
        </dl>

        {t.status === 'HECHA' ? null : (
          <AgendarEnCalendar
            key={t.dueDate ?? ''}
            que="TAREA"
            id={t.id}
            fecha={t.dueDate ?? ''}
            aviso="1"
            avisos={['', ...AVISOS_DE_AGENDA.map(String)].map((valor) => ({ valor, etiqueta: ETIQUETAS_DE_AVISO[valor] ?? valor }))}
          />
        )}

        <form action={comentar} className="panel-tarea__comentario">
          <input type="hidden" name="id" value={t.id} />
          <label htmlFor="panel-comentario">Comentar</label>
          <textarea id="panel-comentario" name="comentario" rows={2} required maxLength={2000} />
          <div className="acciones">
            <BotonEnviar>Comentar</BotonEnviar>
          </div>
        </form>

        <Historia eventos={renglonesDeHistoria(t.events)} />
      </div>

      <footer className="panel-tarea__pie">
        <Link href={`/tareas/${t.id}`}>Abrir ficha completa</Link>
        <span className="meta">Acciones del equipo, pasar con comentario y eliminar</span>
      </footer>
    </aside>
  )
}
