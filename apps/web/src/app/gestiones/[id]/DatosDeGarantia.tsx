// Los datos de la garantía: con ellos se arma el pedido, se controla la póliza y se pide la baja.
// En Pedido se cargan; en Entrega se ven completos, para controlar, y se suman el número de póliza
// y el fin estimado; en el resto queda un resumen.

import type { ServiceCaseDetail, SuretyRequest, SuretyStage } from '@del-campo/api'
import { LARGOS_DE_GARANTIA } from '@del-campo/api'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import { guardarGarantia } from '@/app/gestiones/acciones'
import { fecha } from '@/lib/formato'

const TIPOS = ['Mantenimiento de oferta', 'Cumplimiento de contrato', 'Anticipo financiero', 'Fondo de reparo', 'Alquiler', 'Aduanera', 'Judicial']

type Campo = keyof typeof LARGOS_DE_GARANTIA

const DEL_PEDIDO: readonly (readonly [Campo, string, string])[] = [
  ['guaranteeType', 'Tipo de garantía', 'Cumplimiento de contrato'],
  ['amount', 'Suma o porcentaje', '$ 12.500.000, o 5 % del contrato'],
  ['beneficiary', 'Beneficiario', 'Nombre completo'],
  ['beneficiaryTaxId', 'CUIT del beneficiario', '30-00000000-0'],
  ['beneficiaryAddress', 'Domicilio del beneficiario', 'Calle, número y localidad'],
  ['subject', 'Licitación o contrato', 'Nombre completo y expediente'],
  ['term', 'Plazo', '12 meses'],
]

/** Guarda los datos juntos: lo que esta parte no muestra viaja oculto. */
function Formulario({ g, datos, parte }: { readonly g: ServiceCaseDetail; readonly datos: SuretyRequest; readonly parte: 'PEDIDO' | 'POLIZA' }) {
  return (
    <form action={guardarGarantia} className="formulario-gestion">
      <input type="hidden" name="id" value={g.id} />
      {parte === 'PEDIDO' ? (
        <>
          <input type="hidden" name="policyNumber" value={datos.policyNumber ?? ''} />
          <input type="hidden" name="obligationEndsOn" value={datos.obligationEndsOn ?? ''} />
          <datalist id="tipos-de-garantia">
            {TIPOS.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
          {DEL_PEDIDO.map(([campo, etiqueta, ejemplo]) => (
            <div key={campo} className={campo === 'subject' || campo === 'beneficiaryAddress' ? 'campo formulario-gestion__ancho' : 'campo'}>
              <label htmlFor={`garantia-${campo}`}>{etiqueta}</label>
              <input
                id={`garantia-${campo}`}
                name={campo}
                maxLength={LARGOS_DE_GARANTIA[campo]}
                defaultValue={datos[campo] ?? ''}
                placeholder={ejemplo}
                list={campo === 'guaranteeType' ? 'tipos-de-garantia' : undefined}
              />
            </div>
          ))}
        </>
      ) : (
        <>
          {DEL_PEDIDO.map(([campo]) => (
            <input key={campo} type="hidden" name={campo} value={datos[campo] ?? ''} />
          ))}
          <div className="campo">
            <label htmlFor="garantia-policyNumber">N.º de póliza</label>
            <input id="garantia-policyNumber" name="policyNumber" maxLength={LARGOS_DE_GARANTIA.policyNumber} defaultValue={datos.policyNumber ?? ''} />
          </div>
          <div className="campo">
            <label htmlFor="garantia-fin">Fin estimado de la obligación</label>
            <input id="garantia-fin" name="obligationEndsOn" type="date" defaultValue={datos.obligationEndsOn ?? ''} />
          </div>
        </>
      )}
      <div className="formulario-gestion__acciones">
        <BotonEnviar className={parte === 'PEDIDO' ? 'boton--chico' : 'boton--secundario boton--chico'}>Guardar</BotonEnviar>
        {parte === 'PEDIDO' ? <span className="meta">Podés guardar lo que tengas y completar el resto después.</span> : null}
      </div>
    </form>
  )
}

export function DatosDeGarantia({ g, datos, vista }: { readonly g: ServiceCaseDetail; readonly datos: SuretyRequest; readonly vista: SuretyStage }) {
  const cerrada = g.status === 'CERRADA'
  const faltan = DEL_PEDIDO.filter(([campo]) => datos[campo] === null)
  const vacia = faltan.length === DEL_PEDIDO.length
  const cargando = vista === 'PEDIDO' && faltan.length > 0 && !cerrada
  const conPoliza = vista === 'ENTREGA' || vista === 'BAJA'
  const resumen = [datos.guaranteeType, datos.amount, datos.beneficiary].filter((x) => x !== null).join(' · ')
  return (
    <section className="tarjeta" id="garantia" aria-labelledby="titulo-garantia">
      <h2 id="titulo-garantia">Datos de la garantía</h2>
      {cargando ? null : vista === 'ENTREGA' || vista === 'PEDIDO' ? (
        <dl className="kv">
          {DEL_PEDIDO.filter(([campo]) => datos[campo] !== null).map(([campo, etiqueta]) => (
            <div key={campo} style={{ display: 'contents' }}>
              <dt>{etiqueta}</dt>
              <dd>{datos[campo]}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p>{resumen === '' ? <span className="meta">Sin datos cargados.</span> : resumen}</p>
      )}
      {cerrada ? (
        <p className="meta">
          {[datos.policyNumber === null ? null : `Póliza ${datos.policyNumber}`, datos.obligationEndsOn === null ? null : `Fin de la obligación: ${fecha(datos.obligationEndsOn)}`]
            .filter((x) => x !== null)
            .join(' · ')}
        </p>
      ) : (
        <div key={g.updatedAt} style={{ display: 'grid', gap: 14 }}>
          {conPoliza ? <Formulario g={g} datos={datos} parte="POLIZA" /> : null}
          {cargando ? (
            <Formulario g={g} datos={datos} parte="PEDIDO" />
          ) : (
            <details className="agregar-requisito">
              <summary>{vacia ? 'Cargar los datos' : vista === 'ENTREGA' || vista === 'PEDIDO' ? 'Corregir los datos' : 'Ver y corregir los datos'}</summary>
              <Formulario g={g} datos={datos} parte="PEDIDO" />
            </details>
          )}
        </div>
      )}
    </section>
  )
}
