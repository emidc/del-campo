// Una tarea en la lista: marcarla hecha, qué es, de qué cliente, lo último que se escribió,
// cómo viene el vencimiento y quién la lleva. Los datos que no tiene no ocupan lugar.

import type { TaskSummary, TeamMemberProfile } from '@del-campo/api'
import Link from 'next/link'

import { IconoReloj } from '@/app/_componentes/Iconos'
import { Retrato } from '@/app/_componentes/Retrato'

import { chipDeVencimiento } from './ChipDeVencimiento'
import { diaDeCierre } from './filtros'
import { MarcarHecha } from './MarcarHecha'
import { urgenciaDeTarea, vencimientoDeTarea } from './senales'

export function FilaDeTarea({
  t,
  hoy,
  responsable,
  href,
  abierta,
  asignacion = false,
}: {
  readonly t: TaskSummary
  readonly hoy: string
  readonly responsable: TeamMemberProfile | undefined
  readonly href: string
  readonly abierta: boolean
  /** En Asignaciones: muestra qué parte te toca, y no se marca hecha la tarea de otro. */
  readonly asignacion?: boolean
}) {
  const hecha = t.status === 'HECHA'
  const vence = vencimientoDeTarea(t, hoy)
  const chip = chipDeVencimiento(vence)
  const nombre = responsable?.name ?? t.assignedName
  const detalle = [t.policyNumber === null ? null : `Póliza ${t.policyNumber}`, t.serviceCaseTitle].filter((x) => x !== null)
  const texto = asignacion ? t.myPendingActions : t.lastNote
  return (
    <li
      className={['fila-gestion', 'fila-tarea', asignacion ? 'fila-tarea--sin-circulo' : '', hecha ? 'fila-gestion--cerrada' : '', abierta ? 'fila-tarea--abierta' : ''].join(' ').replace(/ +/g, ' ').trim()}
      data-urgencia={urgenciaDeTarea(t, hoy) ?? undefined}
    >
      {asignacion ? null : <MarcarHecha id={t.id} titulo={t.title} estado={t.status} />}
      <div className="fila-gestion__texto">
        <Link href={href} scroll={false} className="fila-gestion__titulo" aria-current={abierta ? 'true' : undefined}>
          {t.title}
        </Link>
        <p className="fila-gestion__detalle">
          <strong>{t.partyId === null ? 'Interna, sin cliente' : (t.partyName ?? 'Sin nombre')}</strong>
          {detalle.map((d) => ` · ${d}`).join('')}
        </p>
        {texto === null ? null : (
          <p className="fila-gestion__resultado fila-tarea__nota">
            {asignacion ? <strong>Te toca: </strong> : null}
            {texto}
          </p>
        )}
      </div>
      <p className="fila-gestion__chips">
        {hecha ? <span className="chip chip--hecha">Hecha{t.doneAt === null ? '' : ` ${diaDeCierre(t.doneAt)}`}</span> : null}
        {t.agentName === null ? null : <span className="chip chip--agente">La creó {t.agentName}</span>}
        {t.status === 'TRABADA' ? <span className="chip chip--vencido">Bloqueada</span> : null}
        {t.status === 'EN_REVISION' ? <span className="chip">En revisión</span> : null}
        {t.priority === 'ALTA' && !hecha ? <span className="chip chip--alta">Prioridad alta</span> : null}
        {vence === null ? null : (
          <span className={chip.clase}>
            <IconoReloj />
            {chip.texto}
          </span>
        )}
      </p>
      <span className="fila-gestion__responsable">
        {t.assignedUserId === null ? (
          <span className="tarjeta-siniestro__sin-responsable" title="Sin responsable">
            <span className="sr">Sin responsable</span>
          </span>
        ) : (
          <span title={`La lleva ${nombre ?? 'un integrante dado de baja'}`}>
            <Retrato usuario={t.assignedUserId} nombre={nombre ?? '?'} conFoto={responsable?.hasPhoto ?? false} />
            <span className="sr">La lleva {nombre ?? 'un integrante dado de baja'}</span>
          </span>
        )}
      </span>
    </li>
  )
}
