import {
  CLAIM_EVENT_TYPES,
  TIPOS_DE_SINIESTRO,
  companiasActivas,
  esUuid,
  latestBatch,
  party,
  policy,
  riesgosDeSiniestro,
  search,
  searchOrSimilar,
} from '@del-campo/api'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import { Cabecera } from '@/app/_componentes/Cabecera'
import { fechaDeHoy } from '@/lib/criterios'
import { consultar, requireAdmitted } from '@/lib/sesion'

import { denunciar } from '../acciones'

export const dynamic = 'force-dynamic'

const uno = (valor: string | string[] | undefined): string | undefined => (Array.isArray(valor) ? valor[0] : valor)

/**
 * Denunciar un siniestro. Se llega desde la ficha de una póliza (`?poliza=`), de un cliente
 * (`?parte=`, se elige entre sus pólizas) o desde Siniestros: ahí primero se busca la póliza
 * por número o patente.
 */
export default async function NuevoSiniestroPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const principal = await requireAdmitted()
  const parametros = await searchParams
  const asOf = fechaDeHoy()
  const polizaPedida = uno(parametros.poliza)
  const partePedida = uno(parametros.parte)
  // Un id que no es UUID (un enlace viejo o vacío) vuelve a la búsqueda en vez de fallar.
  const polizaId = polizaPedida !== undefined && esUuid(polizaPedida) ? polizaPedida : undefined
  const parametroParte = partePedida !== undefined && esUuid(partePedida) ? partePedida : undefined
  const buscado = (uno(parametros.q) ?? '').trim().slice(0, 60)

  if (polizaId === undefined && parametroParte === undefined) {
    const [lote, porNumero, porPatente] = await consultar(
      Promise.all([
        latestBatch(principal),
        buscado === '' ? null : searchOrSimilar(principal, { policyNumber: buscado, asOf }),
        buscado === '' ? null : search(principal, { plate: buscado, asOf }),
      ]),
    )
    const candidatos = [...(porNumero?.candidates ?? []), ...(porPatente?.candidates ?? [])].filter(
      (c, i, todos) => todos.findIndex((otro) => otro.policyId === c.policyId) === i,
    )
    const soloParecidas = porNumero?.similarNumbers === true && porPatente?.candidates.length === 0
    return (
      <main className="envoltorio siniestros">
        <Cabecera lote={lote} email={principal.email} />
        <p className="meta">
          <Link href="/siniestros">← Siniestros</Link>
        </p>
        <h1>Denunciar siniestro</h1>
        <p className="meta">Buscá la póliza por número o por patente. También se puede denunciar desde la ficha del cliente.</p>
        <form className="buscador" method="get">
          <div className="campo" style={{ gridColumn: 'span 2' }}>
            <label htmlFor="q">Número de póliza o patente</label>
            <input id="q" name="q" defaultValue={buscado} required autoFocus />
          </div>
          <div className="acciones">
            <button type="submit">Buscar</button>
          </div>
        </form>
        {soloParecidas ? (
          <p className="estado estado--aviso">
            Ninguna póliza tiene exactamente ese número. Estas son parecidas: revisá la compañía y el cliente antes de denunciar.
          </p>
        ) : null}
        {buscado === '' ? null : candidatos.length === 0 ? (
          <p className="estado">No hay pólizas con ese número o patente. Puede no estar cargada: buscá al cliente en Clientes y denunciá desde su ficha.</p>
        ) : (
          <div className="desborde">
            <table className="tabla-siniestros">
              <thead>
                <tr>
                  <th>Póliza</th>
                  <th>Compañía</th>
                  <th>Cliente</th>
                  <th aria-label="Acción" />
                </tr>
              </thead>
              <tbody>
                {candidatos.map((c) => (
                  <tr key={c.policyId}>
                    <td>{c.policyNumber}</td>
                    <td>{c.insurer.name}</td>
                    <td>{c.holder?.displayName ?? '—'}</td>
                    <td>
                      {c.holder === null ? (
                        'Sin tomador'
                      ) : (
                        <Link href={`/siniestros/nuevo?poliza=${c.policyId}`}>Denunciar en esta póliza</Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
    )
  }

  const [lote, vistaPoliza, companias, riesgos] = await consultar(
    Promise.all([
      latestBatch(principal),
      polizaId === undefined ? null : policy(principal, polizaId, asOf),
      companiasActivas(principal),
      riesgosDeSiniestro(principal),
    ]),
  )
  if (polizaId !== undefined && vistaPoliza === null) notFound()
  const parteId = parametroParte ?? vistaPoliza?.detail.holder?.partyId
  if (parteId === undefined) notFound()
  const vistaParte = await consultar(party(principal, parteId, asOf, `${asOf}T12:00:00Z`))
  if (vistaParte === null) notFound()
  const polizasDelCliente = vistaPoliza === null ? vistaParte.policies : []
  const companiaInicial = vistaPoliza?.detail.insurer.id ?? ''

  return (
    <main className="envoltorio siniestros">
      <Cabecera lote={lote} email={principal.email} />
      <p className="meta">
        <Link href="/siniestros">← Siniestros</Link>
      </p>

      <h1>Denunciar siniestro</h1>
      <p className="meta">
        Cliente: <Link href={`/parte/${parteId}`}>{vistaParte.displayName}</Link>
        {vistaPoliza === null ? null : (
          <>
            {' · Póliza '}
            <Link href={`/poliza/${vistaPoliza.detail.policyId}`}>
              {vistaPoliza.detail.policyNumber} · {vistaPoliza.detail.insurer.name}
            </Link>
          </>
        )}
      </p>

      <form action={denunciar} className="buscador">
        <input type="hidden" name="parte" value={parteId} />
        {vistaPoliza === null ? (
          <div className="campo" style={{ gridColumn: 'span 2' }}>
            <label htmlFor="poliza">Póliza</label>
            <select id="poliza" name="poliza" defaultValue="">
              <option value="">Sin póliza</option>
              {polizasDelCliente.map((p) => (
                <option key={p.policyId} value={p.policyId}>
                  {p.policyNumber} · {p.insurer.name}
                  {p.riskType === null ? '' : ` · ${p.riskType}`}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <input type="hidden" name="poliza" value={vistaPoliza.detail.policyId} />
        )}
        <div className="campo">
          <label htmlFor="tipo">Tipo</label>
          <select id="tipo" name="tipo" required defaultValue="">
            <option value="" disabled>
              Elegir…
            </option>
            {CLAIM_EVENT_TYPES.map((tipo) => (
              <option key={tipo} value={tipo}>
                {TIPOS_DE_SINIESTRO[tipo]}
              </option>
            ))}
          </select>
        </div>
        <div className="campo">
          <label htmlFor="riesgo">Riesgo</label>
          <select id="riesgo" name="riesgo" defaultValue="">
            <option value="">El de la póliza, si hay</option>
            {riesgos.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>
        <div className="campo">
          <label htmlFor="fecha">Fecha del hecho</label>
          <input id="fecha" name="fecha" type="date" max={asOf} defaultValue={asOf} />
        </div>
        <div className="campo">
          <label htmlFor="hora">Hora</label>
          <input id="hora" name="hora" type="time" />
        </div>
        <div className="campo">
          <label htmlFor="compania">Compañía</label>
          <select id="compania" name="compania" defaultValue={companiaInicial}>
            {vistaPoliza === null ? <option value="">La de la póliza, si hay</option> : null}
            {companias.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div className="campo">
          <label htmlFor="numero">N.º de siniestro</label>
          <input id="numero" name="numero" maxLength={60} placeholder="Si la compañía ya lo dio" />
        </div>
        <div className="campo" style={{ gridColumn: '1 / -1' }}>
          <label htmlFor="lugar">Lugar</label>
          <input id="lugar" name="lugar" maxLength={300} />
        </div>
        <div className="campo" style={{ gridColumn: '1 / -1' }}>
          <label htmlFor="relato">Descripción del siniestro</label>
          <textarea id="relato" name="relato" rows={3} maxLength={5000} placeholder="Qué pasó, en pocas palabras" />
        </div>
        <div className="campo" style={{ gridColumn: '1 / -1' }}>
          <label htmlFor="relatoAsegurado">Relato del asegurado (opcional)</label>
          <textarea id="relatoAsegurado" name="relatoAsegurado" rows={4} maxLength={5000} placeholder="Cómo lo cuenta el asegurado" />
        </div>
        <div className="acciones">
          <BotonEnviar>Denunciar siniestro</BotonEnviar>
        </div>
      </form>
    </main>
  )
}
