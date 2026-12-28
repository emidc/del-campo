// Una tarea en la lista: marcarla hecha, qué es, de qué cliente, lo último que se escribió,
// cómo viene el vencimiento y quién la lleva. Los datos que no tiene no ocupan lugar.

import type { TaskSummary, TeamMemberProfile } from '@del-campo/api'
import Link from 'next/link'

import { IconoLista, IconoReloj } from '@/app/_componentes/Iconos'
import { Retrato } from '@/app/_componentes/Retrato'

import { chipDeVencimiento } from './ChipDeVencimiento'
import { diaDeCierre } from './filtros'
import { MarcarHecha } from './MarcarHecha'
import { urgenciaDeTarea, vencimientoDeTarea } from './senales'

export function FilaDeTarea({
  t,
  hoy,
  equipo,
  href,
  abierta = false,
}: {
  readonly t: TaskSummary
  readonly hoy: string
  readonly equipo: readonly TeamMemberProfile[]
  readonly href: string
  readonly abierta?: boolean
}) {
  const hecha = t.status === 'HECHA'
  const responsable = equipo.find((i) => i.userId === t.assignedUserId)
  const partes = t.assignees.length
  const listas = t.assignees.filter((a) => a.done).length
  const vence = vencimientoDeTarea(t, hoy)
  const chip = chipDeVencimiento(vence)
  const nombre = responsable?.name ?? t.assignedName
  const detalle = [t.policyNumber === null ? null : `Póliza ${t.policyNumber}`, t.serviceCaseTitle].filter((x) => x !== null)
  return (
    <li
      className={`fila-gestion fila-tarea${hecha ? ' fila-gestion--cerrada' : ''}${abierta ? ' fila-tarea--abierta' : ''}`}
      data-urgencia={urgenciaDeTarea(t, hoy) ?? undefined}
    >
      <MarcarHecha id={t.id} titulo={t.title} estado={t.status} sinHacer={partes - listas} />
      <div className="fila-gestion__texto">
        <Link href={href} scroll={false} className="fila-gestion__titulo" aria-current={abierta ? 'true' : undefined}>
          {t.title}
        </Link>
        <p className="fila-gestion__detalle">
          <strong>{t.partyId === null ? 'Interna, sin cliente' : (t.partyName ?? 'Sin nombre')}</strong>
          {detalle.map((d) => ` · ${d}`).join('')}
        </p>
        {t.lastNote === null ? null : <p className="fila-gestion__resultado fila-tarea__nota">{t.lastNote}</p>}
      </div>
      <p className="fila-gestion__chips">
        {hecha ? <span className="chip chip--hecha">Hecha{t.doneAt === null ? '' : ` ${diaDeCierre(t.doneAt)}`}</span> : null}
        {t.agentName === null ? null : <span className="chip chip--agente">La creó {t.agentName}</span>}
        {t.status === 'TRABADA' ? <span className="chip chip--vencido">Bloqueada</span> : null}
        {t.status === 'EN_REVISION' ? <span className="chip">En revisión</span> : null}
        {t.priority === 'ALTA' && !hecha ? <span className="chip chip--alta">Prioridad alta</span> : null}
        {partes === 0 || hecha ? null : (
          <>
            <span className={listas === partes ? 'chip chip--hecha' : 'chip'} title="Asignaciones hechas">
              <IconoLista />
              {listas} de {partes}
              <span className="sr"> asignaciones hechas</span>
            </span>
            <span className="pila" aria-hidden="true">
              {t.assignees.slice(0, 4).map((a, n) => (
                <span key={n} title={a.name ?? undefined} className={a.done ? 'pila__lista' : undefined}>
                  <Retrato usuario={a.userId} nombre={a.name ?? '?'} conFoto={equipo.find((i) => i.userId === a.userId)?.hasPhoto ?? false} tamano={22} />
                </span>
              ))}
            </span>
          </>
        )}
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
