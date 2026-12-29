// Los datos de la garantía de una caución o de su baja: con ellos se arma el pedido a la compañía y se
// controla la póliza. Se guardan juntos; los que faltan se ven como pendientes.

import type { ServiceCaseDetail, SuretyRequest } from '@del-campo/api'
import { LARGOS_DE_GARANTIA } from '@del-campo/api'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import { guardarGarantia } from '@/app/gestiones/acciones'
import { fecha } from '@/lib/formato'

const TIPOS = ['Mantenimiento de oferta', 'Cumplimiento de contrato', 'Anticipo financiero', 'Fondo de reparo', 'Alquiler', 'Aduanera', 'Judicial']

const CAMPOS: readonly (readonly [keyof typeof LARGOS_DE_GARANTIA, string, string])[] = [
  ['guaranteeType', 'Tipo de garantía', 'Cumplimiento de contrato'],
  ['amount', 'Suma o porcentaje', '$ 12.500.000, o 5 % del contrato'],
  ['beneficiary', 'Beneficiario', 'Nombre completo'],
  ['beneficiaryTaxId', 'CUIT del beneficiario', '30-00000000-0'],
  ['beneficiaryAddress', 'Domicilio del beneficiario', 'Calle, número y localidad'],
  ['subject', 'Licitación o contrato', 'Nombre completo y expediente'],
  ['term', 'Plazo', '12 meses'],
  ['policyNumber', 'N.º de póliza', 'Cuando la compañía la emita'],
]

export function DatosDeGarantia({ g, datos }: { readonly g: ServiceCaseDetail; readonly datos: SuretyRequest }) {
  const cargados = CAMPOS.filter(([campo]) => datos[campo] !== null)
  const faltan = CAMPOS.filter(([campo]) => campo !== 'policyNumber' && datos[campo] === null).map(([, etiqueta]) => etiqueta.toLocaleLowerCase('es').replace('cuit', 'CUIT'))
  const vacia = cargados.length === 0 && datos.obligationEndsOn === null
  return (
    <section className="tarjeta" id="garantia" aria-labelledby="titulo-garantia">
      <h2 id="titulo-garantia">Datos de la garantía</h2>
      {vacia ? null : (
        <dl className="kv">
          {cargados.map(([campo, etiqueta]) => (
            <div key={campo} style={{ display: 'contents' }}>
              <dt>{etiqueta}</dt>
              <dd>{datos[campo]}</dd>
            </div>
          ))}
          <dt>Fin estimado de la obligación</dt>
          <dd>{datos.obligationEndsOn === null ? <span className="meta">Se carga al entregar la póliza</span> : fecha(datos.obligationEndsOn)}</dd>
        </dl>
      )}
      {faltan.length === 0 || vacia ? null : <p className="meta">Falta: {faltan.join(', ')}.</p>}
      {g.status === 'CERRADA' ? (
        vacia ? <p className="meta">Sin datos cargados.</p> : null
      ) : (
        <details key={g.updatedAt} className="agregar-requisito" open={vacia}>
          <summary>{vacia ? 'Cargar los datos' : faltan.length === 0 ? 'Corregir los datos' : 'Completar los datos'}</summary>
          <form action={guardarGarantia} className="formulario-gestion">
            <input type="hidden" name="id" value={g.id} />
            <datalist id="tipos-de-garantia">
              {TIPOS.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
            {CAMPOS.map(([campo, etiqueta, ejemplo]) => (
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
            <div className="campo">
              <label htmlFor="garantia-fin">Fin estimado de la obligación</label>
              <input id="garantia-fin" name="obligationEndsOn" type="date" defaultValue={datos.obligationEndsOn ?? ''} />
            </div>
            <div className="formulario-gestion__acciones">
              <BotonEnviar className="boton--chico">Guardar</BotonEnviar>
              <span className="meta">Podés guardar lo que tengas y completar el resto después.</span>
            </div>
          </form>
        </details>
      )}
    </section>
  )
}
