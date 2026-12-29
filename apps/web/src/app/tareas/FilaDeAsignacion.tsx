// Una asignación en la pestaña Asignaciones y en Inicio: qué hay que hacer, de qué tarea o
// gestión y de qué cliente es, quién la pidió o quién la tiene, y para cuándo.

import type { TaskAssignment, TeamMemberProfile } from '@del-campo/api'
import { TIPOS_DE_GESTION } from '@del-campo/api'
import Link from 'next/link'

import { IconoReloj } from '@/app/_componentes/Iconos'
import { Retrato } from '@/app/_componentes/Retrato'

import { fichaDeGestion, vencimientoDeFecha } from '../gestiones/senales'
import { chipDeVencimiento } from './ChipDeVencimiento'
import { diaDeCierre } from './filtros'
import { MarcarAsignacion, PuntoDeAsignacion } from './MarcarAsignacion'

export function FilaDeAsignacion({
  a,
  hoy,
  equipo,
  hrefDeTarea,
  abierta = false,
}: {
  readonly a: TaskAssignment
  readonly hoy: string
  readonly equipo: readonly TeamMemberProfile[]
  /** Adónde lleva si es de una tarea. Una gestión abre siempre su ficha. */
  readonly hrefDeTarea: string
  readonly abierta?: boolean
}) {
  const ficha = a.caseKind === null ? null : fichaDeGestion(a.caseKind, a.origin.id)
  const hecha = a.status === 'HECHA'
  const vence = hecha || a.dueDate === null ? null : vencimientoDeFecha(a.dueDate, hoy)
  const chip = chipDeVencimiento(vence)
  const urgencia = vence?.tipo === 'VENCIDA' ? 'VENCIDO' : vence?.tipo === 'POR_VENCER' ? 'POR_VENCER' : undefined
  // La cara es la del otro: quién la pidió si es mía, quién la tiene si la pedí yo.
  const otro = a.assignedToMe
    ? { id: a.requestedByUserId, nombre: a.requestedByName ?? 'integrante dado de baja' }
    : { id: a.assignedUserId, nombre: a.assignedName ?? 'integrante dado de baja' }
  const relacion = !a.assignedToMe ? `La tiene ${otro.nombre}` : a.requestedByMe ? 'Te la pusiste vos' : `Te la pidió ${otro.nombre}`
  return (
    <li
      className={`fila-gestion fila-tarea${hecha ? ' fila-gestion--cerrada' : ''}${abierta ? ' fila-tarea--abierta' : ''}`}
      data-urgencia={urgencia}
    >
      {!hecha && a.assignedToMe ? <MarcarAsignacion origen={a.origin} asignacion={a.id} que={a.description} /> : <PuntoDeAsignacion hecha={hecha} />}
      <div className="fila-gestion__texto">
        <Link href={ficha ?? hrefDeTarea} scroll={ficha !== null} className="fila-gestion__titulo">
          {a.description}
        </Link>
        <p className="fila-gestion__detalle">
          <strong>{a.partyName ?? 'Interna, sin cliente'}</strong> · {a.caseKind === null ? 'Tarea' : TIPOS_DE_GESTION[a.caseKind]} «{a.originTitle}»
        </p>
        {a.outcome === null ? null : <p className="fila-gestion__resultado fila-tarea__nota">{a.outcome}</p>}
      </div>
      <p className="fila-gestion__chips">
        <span className="chip chip--asignacion">{relacion}</span>
        {hecha ? <span className="chip chip--hecha">Hecha{a.doneAt === null ? '' : ` ${diaDeCierre(a.doneAt)}`}</span> : null}
        {vence === null ? null : (
          <span className={chip.clase}>
            <IconoReloj />
            {chip.texto}
          </span>
        )}
      </p>
      <span className="fila-gestion__responsable" title={relacion}>
        <Retrato usuario={otro.id} nombre={otro.nombre} conFoto={equipo.find((i) => i.userId === otro.id)?.hasPhoto ?? false} />
      </span>
    </li>
  )
}
