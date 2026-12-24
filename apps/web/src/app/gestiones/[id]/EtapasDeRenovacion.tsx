// Las etapas de una renovación con sus requisitos. La etapa actual es la del primer requisito
// pendiente: al cumplir los que faltan avanza sola, sin botón.

import type { RenewalStage, ServiceCaseDetail, ServiceCaseRequirement } from '@del-campo/api'
import { ETAPAS_DE_RENOVACION, RENEWAL_STAGES } from '@del-campo/api'
import Link from 'next/link'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import { IconoCheck } from '@/app/_componentes/Iconos'
import { requisitoNoAplica, tildarRequisitoDeRenovacion } from '@/app/gestiones/acciones'

import { CasillaDeRequisito } from '../../siniestros/CasillaDeRequisito'

export function EtapasDeRenovacion({
  g,
  pedida,
  quien,
}: {
  readonly g: ServiceCaseDetail
  /** La etapa que se pidió ver; sin pedir, la actual. */
  readonly pedida: string | undefined
  readonly quien: (r: ServiceCaseRequirement) => string
}) {
  const cerrada = g.status === 'CERRADA'
  const de = (e: RenewalStage) => g.requirements.filter((r) => r.stage === e)
  const actual = RENEWAL_STAGES.find((e) => de(e).some((r) => r.doneAt === null))
  const vista = RENEWAL_STAGES.find((e) => e === pedida) ?? actual ?? 'EMISION'

  return (
    <section className="tarjeta" aria-labelledby="etapas">
      <h2 id="etapas">Etapas</h2>
      <ol className="pasos" aria-label="Etapas de la renovación">
        {RENEWAL_STAGES.map((etapa, i) => {
          const reqs = de(etapa)
          const hechos = reqs.filter((r) => r.doneAt !== null).length
          const hecha = hechos === reqs.length
          const clase = etapa === actual ? (cerrada ? 'paso--cerrado' : 'paso--actual') : hecha ? 'paso--hecho' : ''
          return (
            <li key={etapa} className={`paso ${clase}${etapa === vista ? ' paso--visto' : ''}`}>
              <Link
                href={etapa === actual ? `/gestiones/${g.id}` : `/gestiones/${g.id}?etapa=${etapa}`}
                aria-current={etapa === actual && !cerrada ? 'step' : undefined}
                aria-label={`${ETAPAS_DE_RENOVACION[etapa]}: ${String(hechos)} de ${String(reqs.length)} requisitos${hecha ? ', hecha' : ''}${etapa === vista ? ', se muestran sus requisitos' : ''}`}
                scroll={false}
              >
                <span className="paso__punto" aria-hidden="true">
                  {hecha ? <IconoCheck /> : i + 1}
                </span>
                <span className="paso__nombre">{ETAPAS_DE_RENOVACION[etapa]}</span>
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
          : `Etapa ${String(RENEWAL_STAGES.indexOf(actual) + 1)} de ${String(RENEWAL_STAGES.length)} · ${ETAPAS_DE_RENOVACION[actual]}`}
      </p>
      {actual === undefined && !cerrada ? (
        <p className="estado">Está todo cumplido: ya podés cerrar la gestión.</p>
      ) : null}
      <h3>
        Requisitos de {ETAPAS_DE_RENOVACION[vista]}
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
                accion={tildarRequisitoDeRenovacion}
              />
            )}
            <span className="requisito__detalle">
              {r.doneAt === null ? null : <span className="meta">{r.notApplicable ? `No aplica · ${quien(r)}` : quien(r)}</span>}
              {cerrada || (r.doneAt !== null && !r.notApplicable) ? null : (
                <form action={requisitoNoAplica}>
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
