// «Cargada por Dot · 23/12/2026 · cuenta de Manuel · supervisada», con el detalle plegado.
// En una tarea, «Creada por…». Separa lo que sabe el servidor (cuenta y aplicación) de lo que declaró el agente.

import type { AgentOrigin } from '@del-campo/api'

import { instante } from '@/lib/formato'

export function CargaDeAgente({ carga, verbo = 'Cargada' }: { readonly carga: AgentOrigin; readonly verbo?: 'Cargada' | 'Creada' }) {
  const resumen = [
    `${verbo} por ${carga.agentName ?? 'un agente'}`,
    instante(carga.loadedAt).slice(0, 10),
    `cuenta de ${carga.userName ?? 'alguien del equipo'}`,
    carga.executionMode === 'AUTONOMA' ? 'autónoma' : 'supervisada',
  ].join(' · ')
  const app = carga.connection === 'TOKEN' ? 'Token personal' : (carga.connectedApp ?? 'Sin identificar')
  return (
    <details className="carga-de-agente meta">
      <summary>{resumen} · Ver detalles</summary>
      <dl className="kv">
        <dt>Aplicación conectada</dt>
        <dd>{app}</dd>
        <dt>Skill</dt>
        <dd>{carga.skillName ?? '—'}</dd>
        <dt>Versión</dt>
        <dd>{carga.skillVersion ?? '—'}</dd>
        <dt>Aprobación</dt>
        <dd>{carga.approvedBy === null ? '—' : `${carga.approvedBy} (declarada por el agente)`}</dd>
        <dt>Documento de origen</dt>
        <dd>
          {carga.sourceDriveFileId === null ? (
            '—'
          ) : (
            <a href={`https://drive.google.com/file/d/${carga.sourceDriveFileId}/view`} target="_blank" rel="noreferrer">
              Abrir PDF
            </a>
          )}
        </dd>
      </dl>
    </details>
  )
}
