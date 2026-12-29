// Una oportunidad en una lista: quién es, el próximo paso, la etapa y cuándo toca.

import type { Opportunity } from '@del-campo/api'
import { COMMERCIAL_STAGE_LABELS, commercialStage, cotizacionVencida, diaMes, proximoPasoComercial, sinRespuesta } from '@del-campo/api'
import Link from 'next/link'

import { Retrato } from '@/app/_componentes/Retrato'
import { fecha } from '@/lib/formato'

import { cuando, enPausa, urgencia } from './senales'

export interface Integrante {
  readonly userId: string
  readonly name: string
  readonly hasPhoto: boolean
}

export const Responsable = ({ quien }: { readonly quien: Integrante | undefined }) =>
  quien === undefined ? (
    <span className="tarjeta-siniestro__sin-responsable" title="Sin responsable">
      <span className="sr">Sin responsable</span>
    </span>
  ) : (
    <span title={`La lleva ${quien.name}`}>
      <Retrato usuario={quien.userId} nombre={quien.name} conFoto={quien.hasPhoto} tamano={26} />
      <span className="sr">La lleva {quien.name}</span>
    </span>
  )

export function Senales({ o, hoy, conEtapa = true }: { readonly o: Opportunity; readonly hoy: string; readonly conEtapa?: boolean }) {
  const etapa = commercialStage(o)
  const u = urgencia(o, hoy)
  return (
    <>
      {cotizacionVencida(o, hoy) ? <span className="chip chip--plazo chip--vencido">Cotización vencida</span> : null}
      {sinRespuesta(o) ? <span className="chip chip--plazo chip--por-vencer">{o.unanswered} sin respuesta</span> : null}
      {conEtapa ? <span className={`chip chip--etapa etapa-${etapa}`}>{COMMERCIAL_STAGE_LABELS[etapa]}</span> : null}
      <span className={u === 'VENCIDO' ? 'chip chip--plazo chip--vencido' : u === 'POR_VENCER' ? 'chip chip--plazo chip--por-vencer' : 'chip'}>
        {enPausa(o, hoy) ? `Vuelve el ${cuando(o, hoy)}` : cuando(o, hoy)}
      </span>
    </>
  )
}

export function FilaDeOportunidad({ o, hoy, responsable }: { readonly o: Opportunity; readonly hoy: string; readonly responsable: Integrante | undefined }) {
  const pausada = enPausa(o, hoy)
  return (
    <li className={o.closedOn === null ? 'fila-gestion' : 'fila-gestion fila-gestion--cerrada'} data-urgencia={urgencia(o, hoy) ?? undefined}>
      <div className="fila-gestion__texto">
        <Link href={`/comercial/${o.id}`} className="fila-gestion__titulo">
          {o.partyName}
        </Link>
        <p className="fila-gestion__detalle">
          {o.coverage} · {o.closedOn !== null ? (o.outcome ?? '') : pausada ? (o.pauseReason ?? '') : proximoPasoComercial(o, hoy)}
          {o.closedOn === null && o.proposalValidUntil !== null && !cotizacionVencida(o, hoy) ? ` · válida hasta el ${diaMes(o.proposalValidUntil)}` : ''}
        </p>
      </div>
      <p className="fila-gestion__chips">
        {o.closedOn === null ? (
          <Senales o={o} hoy={hoy} />
        ) : (
          <span className={o.result === 'GANADA' ? 'chip chip--etapa etapa-CIERRE' : 'chip'}>
            {o.result === 'GANADA' ? 'Ganada' : 'Perdida'} el {fecha(o.closedOn)}
          </span>
        )}
      </p>
      <span className="fila-gestion__responsable">
        <Responsable quien={responsable} />
      </span>
    </li>
  )
}
