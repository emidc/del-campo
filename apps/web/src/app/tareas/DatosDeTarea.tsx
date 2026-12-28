// Los datos de una tarea, editables en el lugar: los mismos en el panel y en la ficha. La
// póliza y la gestión aparecen sólo si la tarea las tiene o las puede tener.

import type { ServiceCaseSummary, TaskDetail, TeamMemberProfile } from '@del-campo/api'
import {
  ESTADOS_DE_TAREA,
  PRIORIDADES_DE_TAREA,
  SEGUIMIENTOS_DE_TAREA,
  TASK_FOLLOW_UPS,
  TASK_PRIORITIES,
  TASK_STATUSES,
} from '@del-campo/api'
import Link from 'next/link'

import { CampoEditable } from '@/app/_componentes/Edicion'
import { Retrato, etiquetasDeIntegrantes } from '@/app/_componentes/Retrato'
import { editarCampo } from '@/app/tareas/acciones'
import { fecha } from '@/lib/formato'

import { AtajosDeVencimiento } from './AtajosDeVencimiento'
import { CasillaSemanal } from './CasillaSemanal'
import { atajosDeFecha } from './senales'
import { SumarCliente } from './SumarCliente'

export function DatosDeTarea({
  t,
  integrantes,
  gestiones,
  hoy,
}: {
  readonly t: TaskDetail
  readonly integrantes: readonly TeamMemberProfile[]
  readonly gestiones: readonly ServiceCaseSummary[]
  readonly hoy: string
}) {
  const etiquetas = etiquetasDeIntegrantes(integrantes)
  const responsable = integrantes.find((i) => i.userId === t.assignedUserId)
  const campo = (nombre: string) => ({ id: t.id, campo: nombre })
  return (
    <dl className="kv kv--siniestro">
      <CampoEditable
        etiqueta="Responsable"
        valor={t.assignedUserId ?? ''}
        tipo="select"
        opciones={[{ valor: '', etiqueta: 'Sin responsable' }, ...integrantes.map((i) => ({ valor: i.userId, etiqueta: etiquetas.get(i) ?? i.name }))]}
        accion={editarCampo}
        ocultos={campo('responsable')}
      >
        {t.assignedUserId === null ? (
          'Sin responsable'
        ) : (
          <span className="persona">
            <Retrato usuario={t.assignedUserId} nombre={t.assignedName ?? ''} conFoto={responsable?.hasPhoto ?? false} tamano={24} />
            <span>{t.assignedName ?? 'integrante dado de baja'}</span>
          </span>
        )}
      </CampoEditable>
      <CampoEditable etiqueta="Vence" valor={t.dueDate ?? ''} tipo="date" accion={editarCampo} ocultos={campo('vencimiento')}>
        {t.dueDate === null ? 'Sin fecha' : fecha(t.dueDate)}
      </CampoEditable>
      {t.status === 'HECHA' ? null : (
        <dd className="atajos-de-vencimiento">
          <AtajosDeVencimiento id={t.id} actual={t.dueDate} atajos={atajosDeFecha(hoy)} />
        </dd>
      )}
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
        etiqueta="Prioridad"
        valor={t.priority ?? ''}
        tipo="select"
        opciones={[{ valor: '', etiqueta: 'Sin prioridad' }, ...TASK_PRIORITIES.map((p) => ({ valor: p, etiqueta: PRIORIDADES_DE_TAREA[p] }))]}
        accion={editarCampo}
        ocultos={campo('prioridad')}
      >
        {t.priority === null ? 'Sin prioridad' : PRIORIDADES_DE_TAREA[t.priority]}
      </CampoEditable>
      <CampoEditable
        etiqueta="Seguimiento"
        valor={t.followUp ?? ''}
        tipo="select"
        opciones={[{ valor: '', etiqueta: 'Sin seguimiento' }, ...TASK_FOLLOW_UPS.map((s) => ({ valor: s, etiqueta: SEGUIMIENTOS_DE_TAREA[s] }))]}
        accion={editarCampo}
        ocultos={campo('seguimiento')}
      >
        {t.followUp === null ? 'Sin seguimiento' : SEGUIMIENTOS_DE_TAREA[t.followUp]}
      </CampoEditable>
      <dt>Cliente</dt>
      <dd className="nombre">{t.partyId === null ? <SumarCliente id={t.id} /> : <Link href={`/parte/${t.partyId}`}>{t.partyName ?? 'sin nombre'}</Link>}</dd>
      {t.policyId === null ? null : (
        <>
          <dt>Póliza</dt>
          <dd>
            <Link href={`/poliza/${t.policyId}`}>{t.policyNumber}</Link>
          </dd>
        </>
      )}
      {t.serviceCaseId === null && gestiones.length === 0 ? null : (
        <CampoEditable
          etiqueta="Gestión"
          valor={t.serviceCaseId ?? ''}
          tipo="select"
          opciones={[{ valor: '', etiqueta: 'Sin gestión' }, ...gestiones.map((g) => ({ valor: g.id, etiqueta: g.title }))]}
          accion={editarCampo}
          ocultos={campo('gestion')}
        >
          {t.serviceCaseId === null ? 'Sin gestión' : <Link href={`/gestiones/${t.serviceCaseId}`}>{t.serviceCaseTitle}</Link>}
        </CampoEditable>
      )}
      <dt>De la semana</dt>
      <dd>
        <CasillaSemanal key={String(t.weekly)} tarea={t.id} semanal={t.weekly} />
      </dd>
    </dl>
  )
}
