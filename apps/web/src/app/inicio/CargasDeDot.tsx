// Las pólizas que cargó Dot, para revisarlas después. Sólo la ve quien recibe los avisos.

import type { AgentLoadNotice, AvisosDeCargas } from '@del-campo/api'
import { TIPO_DE_CARGA } from '@del-campo/api'
import Link from 'next/link'

import { instante } from '@/lib/formato'

import { marcarLeida } from './acciones'

function Carga({ carga }: { readonly carga: AgentLoadNotice }) {
  return (
    <li className="carga-de-dot">
      <div>
        <Link href={`/poliza/${carga.policyId}`} className="nombre">
          {carga.agentName} {TIPO_DE_CARGA[carga.tool]} de {carga.holderName ?? 'un cliente sin nombre'}
        </Link>
        <p className="meta">
          {carga.insurer} · {carga.policyNumber}
          {carga.readAt === null ? '. Revisar ficha y comentarios.' : null}
        </p>
        <p className="meta">
          {instante(carga.loadedAt)} · cuenta de {carga.userName ?? 'alguien del equipo'} ·{' '}
          {carga.executionMode === 'AUTONOMA' ? 'autónoma' : 'supervisada'}
        </p>
      </div>
      {carga.readAt === null ? (
        <form action={marcarLeida}>
          <input type="hidden" name="carga" value={carga.id} />
          <button className="boton boton--secundario boton--chico" type="submit">
            Marcar como leída
          </button>
        </form>
      ) : null}
    </li>
  )
}

export function CargasDeDot({ avisos }: { readonly avisos: AvisosDeCargas }) {
  const { pendientes, leidas } = avisos
  return (
    <section className="tarjeta tarjeta--cargas">
      <h2>Cargas de Dot ({pendientes.length})</h2>
      {pendientes.length === 0 ? (
        <p className="meta">No tenés cargas pendientes de leer.</p>
      ) : (
        <ul className="lista lista--cargas">
          {pendientes.map((c) => (
            <Carga key={c.id} carga={c} />
          ))}
        </ul>
      )}
      {leidas.length === 0 ? null : (
        <details className="meta">
          <summary>Últimas leídas</summary>
          <ul className="lista lista--cargas">
            {leidas.map((c) => (
              <Carga key={c.id} carga={c} />
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}
