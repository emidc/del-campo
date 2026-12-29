// Las etapas de una renovación o de una caución con sus requisitos. La etapa actual es la del primer requisito
// pendiente: al cumplir los que faltan avanza sola, sin botón.

import type { ServiceCaseDetail, ServiceCaseRequirement } from '@del-campo/api'
import Link from 'next/link'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import { IconoCheck } from '@/app/_componentes/Iconos'
import type { Resultado } from '@/app/_componentes/Edicion'

import { CasillaDeRequisito } from '../../siniestros/CasillaDeRequisito'

export function EtapasConRequisitos<E extends string>({
  g,
  etapas,
  nombres,
  de: deQue,
  tildar,
  noAplica,
  pedida,
  quien,
}: {
  readonly g: ServiceCaseDetail
  readonly etapas: readonly E[]
  readonly nombres: Readonly<Record<E, string>>
  /** «la renovación», «la caución». */
  readonly de: string
  readonly tildar: (id: string, requisito: string, cumplido: boolean) => Promise<Resultado>
  readonly noAplica: (form: FormData) => Promise<void>
  /** La etapa que se pidió ver; sin pedir, la actual. */
  readonly pedida: string | undefined
  readonly quien: (r: ServiceCaseRequirement) => string
}) {
  const cerrada = g.status === 'CERRADA'
  const de = (e: E) => g.requirements.filter((r) => r.stage === e)
  const actual = etapas.find((e) => de(e).some((r) => r.doneAt === null))
  const vista = etapas.find((e) => e === pedida) ?? actual ?? etapas[etapas.length - 1]

  if (vista === undefined) return null

  return (
    <section className="tarjeta" aria-labelledby="etapas">
      <h2 id="etapas">Etapas</h2>
      <ol className="pasos" aria-label={`Etapas de ${deQue}`}>
        {etapas.map((etapa, i) => {
          const reqs = de(etapa)
          const hechos = reqs.filter((r) => r.doneAt !== null).length
          const hecha = hechos === reqs.length
          const clase = etapa === actual ? (cerrada ? 'paso--cerrado' : 'paso--actual') : hecha ? 'paso--hecho' : ''
          return (
            <li key={etapa} className={`paso ${clase}${etapa === vista ? ' paso--visto' : ''}`}>
              <Link
                href={etapa === actual ? `/gestiones/${g.id}` : `/gestiones/${g.id}?etapa=${etapa}`}
                aria-current={etapa === actual && !cerrada ? 'step' : undefined}
                aria-label={`${nombres[etapa]}: ${String(hechos)} de ${String(reqs.length)} requisitos${hecha ? ', hecha' : ''}${etapa === vista ? ', se muestran sus requisitos' : ''}`}
                scroll={false}
              >
                <span className="paso__punto" aria-hidden="true">
                  {hecha ? <IconoCheck /> : i + 1}
                </span>
                <span className="paso__nombre">{nombres[etapa]}</span>
                <span className="paso__cuenta">
                  {hechos}/{reqs.length}
                </span>
              </Link>
            </li>
          )
        })}
      </ol>
      <p className="pasos__resumen" aria-hidden="true">
        {actual === undefined
          ? 'Todas las etapas cumplidas'
          : `Etapa ${String(etapas.indexOf(actual) + 1)} de ${String(etapas.length)} · ${nombres[actual]}`}
      </p>
      {actual === undefined && !cerrada ? (
        <p className="estado">Está todo cumplido: ya podés cerrar la gestión.</p>
      ) : null}
      <h3>
        Requisitos de {nombres[vista]}
        {vista === actual && !cerrada ? (
          <>
            {' '}
            <span className="chip chip--etapa">Etapa actual</span>
          </>
        ) : null}
      </h3>
      <ul className="requisitos">
        {de(vista).map((r) => (
          <li
            key={`${r.id}-${String(r.doneAt !== null)}`}
            className={r.notApplicable ? 'requisito requisito--no-aplica' : r.doneAt !== null ? 'requisito requisito--hecho' : 'requisito'}
          >
            {r.notApplicable ? (
              <span className="requisito__casilla">
                <input type="checkbox" checked disabled aria-label={`${r.name}: no aplica`} />
                <span className="requisito__nombre">{r.name}</span>
              </span>
            ) : (
              <CasillaDeRequisito
                siniestro={g.id}
                requisito={r.id}
                nombre={r.name}
                cumplido={r.doneAt !== null}
                bloqueada={cerrada}
                accion={tildar}
              />
            )}
            <span className="requisito__detalle">
              {r.doneAt === null ? null : <span className="meta">{r.notApplicable ? `No aplica · ${quien(r)}` : quien(r)}</span>}
              {cerrada || (r.doneAt !== null && !r.notApplicable) ? null : (
                <form action={noAplica}>
                  <input type="hidden" name="id" value={g.id} />
                  <input type="hidden" name="requisito" value={r.id} />
                  <input type="hidden" name="valor" value={r.notApplicable ? '0' : '1'} />
                  <BotonEnviar className="boton-texto">{r.notApplicable ? 'Deshacer' : 'No aplica'}</BotonEnviar>
                </form>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
