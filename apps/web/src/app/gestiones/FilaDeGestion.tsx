// Una gestión en una lista: el nombre (que abre la ficha), de qué y de quién es, quién tiene
// que mover, cómo viene el vencimiento y quién la lleva. La franja de la izquierda marca la
// urgencia y siempre va con su chip, que la dice en palabras.

import type { ServiceCaseSummary } from '@del-campo/api'
import { TIPOS_DE_GESTION } from '@del-campo/api'
import Link from 'next/link'

import { IconoReloj } from '@/app/_componentes/Iconos'
import { Retrato } from '@/app/_componentes/Retrato'
import { fecha } from '@/lib/formato'

import { esperaDe } from '../siniestros/senales'
import { diasQuieta, urgenciaDe, vencimientoDe } from './senales'

export interface Integrante {
  readonly userId: string
  readonly name: string
  readonly hasPhoto: boolean
}

const CHIP_DE_VENCIMIENTO = {
  VENCIDA: 'chip chip--plazo chip--vencido',
  POR_VENCER: 'chip chip--plazo chip--por-vencer',
  EN_FECHA: 'chip chip--plazo',
} as const

export function FilaDeGestion({
  g,
  hoy,
  responsable,
  conCliente = true,
}: {
  readonly g: ServiceCaseSummary
  readonly hoy: string
  /** El integrante que la lleva, para la foto; `undefined` si no tiene o se dio de baja. */
  readonly responsable: Integrante | undefined
  readonly conCliente?: boolean
}) {
  const cerrada = g.status === 'CERRADA'
  const espera = esperaDe(g.status)
  const vence = vencimientoDe(g, hoy)
  const quieta = diasQuieta(g, hoy)
  const urgencia = urgenciaDe(g, hoy)
  const detalle = [TIPOS_DE_GESTION[g.kind], conCliente ? (g.partyName ?? 'Sin nombre') : null, g.policyNumber]
    .filter((x) => x !== null)
    .join(' · ')
  const cotizacion =
    g.quote === null
      ? null
      : g.quote.chosenInsurer !== null
        ? `Eligió ${g.quote.chosenInsurer}`
        : g.quote.requested === 0
          ? 'Sin pedir a compañías'
          : `Cotizaron ${String(g.quote.quoted)} de ${String(g.quote.requested)}`

  return (
    <li className={cerrada ? 'fila-gestion fila-gestion--cerrada' : 'fila-gestion'} data-urgencia={urgencia ?? undefined}>
      <div className="fila-gestion__texto">
        <Link href={`/gestiones/${g.id}`} className="fila-gestion__titulo">
          {g.title}
        </Link>
        <p className="fila-gestion__detalle">{detalle}</p>
        {cerrada && g.outcome !== null ? <p className="fila-gestion__resultado">{g.outcome}</p> : null}
      </div>
      <p className="fila-gestion__chips">
        {cerrada ? (
          <span className="chip">Cerrada {g.closedAt === null ? '' : fecha(g.closedAt)}</span>
        ) : g.inForce ? (
          <span className="chip">Vigente hasta el {fecha(g.dueDate)}</span>
        ) : (
          <>
            {espera === 'NOS_TOCA' ? null : (
              <span className="chip chip--espera">
                <IconoReloj />
                {espera === 'COMPANIA' ? 'Compañía' : 'Cliente'}
              </span>
            )}
            {vence === null ? null : <span className={CHIP_DE_VENCIMIENTO[vence.tipo]}>{vence.texto}</span>}
            {quieta === null ? null : <span className="chip chip--quieto">{quieta} d quieta</span>}
            {cotizacion === null ? null : <span className="chip">{cotizacion}</span>}
          </>
        )}
      </p>
      <span className="fila-gestion__responsable">
        {responsable === undefined ? (
          g.assignedEmail === null ? (
            <span className="tarjeta-siniestro__sin-responsable" title="Sin responsable">
              <span className="sr">Sin responsable</span>
            </span>
          ) : (
            <span className="sr">La lleva {g.assignedEmail}</span>
          )
        ) : (
          <span title={`La lleva ${responsable.name}`}>
            <Retrato usuario={responsable.userId} nombre={responsable.name} conFoto={responsable.hasPhoto} tamano={28} />
            <span className="sr">La lleva {responsable.name}</span>
          </span>
        )}
      </span>
    </li>
  )
}
