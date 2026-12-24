import type { ClaimSummary } from '@del-campo/api'
import { ETAPAS_DE_SINIESTRO, TIPOS_DE_SINIESTRO } from '@del-campo/api'
import Link from 'next/link'

import { fecha, importe } from '@/lib/formato'

/** Cómo está un siniestro, en una línea: la etapa o cómo terminó. */
export const comoEsta = (s: ClaimSummary): string =>
  s.status === 'CERRADA' ? (s.stage === 'CIERRE' ? 'Cerrado' : `Cerrado en ${ETAPAS_DE_SINIESTRO[s.stage]}`) : s.litigation === null
      ? ETAPAS_DE_SINIESTRO[s.stage]
      : 'En juicio'

/** El historial de siniestros: en Siniestros y en la ficha del cliente (sin la columna Cliente). */
export function TablaDeSiniestros({
  siniestros,
  conCliente = true,
}: {
  readonly siniestros: readonly ClaimSummary[]
  readonly conCliente?: boolean
}) {
  return (
    <div className="desborde">
      <table className="tabla-siniestros">
        <thead>
          <tr>
            <th>Fecha</th>
            {conCliente ? <th>Cliente</th> : null}
            <th>Tipo</th>
            <th>Compañía y n.º</th>
            <th>Póliza</th>
            <th>Cómo está</th>
            <th>Liquidado</th>
          </tr>
        </thead>
        <tbody>
          {siniestros.map((s) => (
            <tr key={s.id}>
              <td>
                <Link href={`/siniestros/${s.id}`}>{fecha(s.claimDate)}</Link>
              </td>
              {conCliente ? (
                <td>
                  <Link href={`/parte/${s.partyId}?seccion=siniestros`}>{s.partyName ?? 'sin nombre'}</Link>
                </td>
              ) : null}
              <td>{s.eventType === null ? '—' : TIPOS_DE_SINIESTRO[s.eventType]}</td>
              <td>
                {s.insurerName ?? '—'}
                {s.claimNumber === null ? null : <span className="meta"> · {s.claimNumber}</span>}
              </td>
              <td>{s.policyId === null ? (s.policyNumber ?? '—') : <Link href={`/poliza/${s.policyId}`}>{s.policyNumber}</Link>}</td>
              <td>
                {comoEsta(s)}
                {s.imported ? <span className="meta"> · Zoho</span> : null}
              </td>
              <td>{importe(s.settledAmount, s.settledAmount === null ? null : s.currency)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
