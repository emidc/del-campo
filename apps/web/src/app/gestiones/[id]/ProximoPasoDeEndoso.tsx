// Un endoso en una sola tarjeta: los tres pasos, qué toca ahora y los botones que lo mueven.

import type { ServiceCaseDetail } from '@del-campo/api'
import { ENDORSEMENT_STAGES, PASOS_DE_ENDOSO, pasoDeEndoso, queSePidio } from '@del-campo/api'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import { IconoCheck } from '@/app/_componentes/Iconos'
import { moverEndoso } from '@/app/gestiones/acciones'

import { cuandoFue } from '../../siniestros/senales'
import { MailDelEndoso } from './MailDelEndoso'

function Mover({ g, requisito, volver = false, className, children }: { readonly g: string; readonly requisito: string; readonly volver?: boolean; readonly className: string; readonly children: string }) {
  return (
    <form action={moverEndoso}>
      <input type="hidden" name="id" value={g} />
      <input type="hidden" name="requisito" value={requisito} />
      <input type="hidden" name="volver" value={volver ? '1' : ''} />
      <BotonEnviar className={className}>{children}</BotonEnviar>
    </form>
  )
}

export function ProximoPasoDeEndoso({ g, solicitud, hoy }: { readonly g: ServiceCaseDetail; readonly solicitud: string | null; readonly hoy: string }) {
  const cerrada = g.status === 'CERRADA'
  const paso = pasoDeEndoso(g)
  const de = (etapa: string | undefined) => g.requirements.find((r) => r.stage === etapa)
  const pedido = de('PEDIDO')?.doneAt ?? null
  const anterior = [...ENDORSEMENT_STAGES].reverse().map(de).find((r) => r !== undefined && r.doneAt !== null)
  const textos =
    paso === null
      ? { que: 'Endoso entregado', detalle: 'Está todo hecho: ya podés cerrar la gestión.' }
      : paso.stage === 'PEDIDO'
        ? { que: 'Pedirle el endoso a la compañía', detalle: `Cambio: ${queSePidio(g)}` }
        : paso.stage === 'EMISION'
          ? {
              que: 'Esperar el endoso de la compañía',
              detalle: [pedido === null ? null : `Pedido ${cuandoFue(pedido, hoy)}`, solicitud === null ? null : `solicitud ${solicitud}`].filter((x) => x !== null).join(' · '),
            }
          : { que: 'Controlar el endoso y enviarlo al cliente', detalle: `Se pidió: ${queSePidio(g)}` }
  return (
    <section className="tarjeta proximo-paso" aria-label="Pasos del endoso">
      <ol className="pasos pasos--endoso">
        {ENDORSEMENT_STAGES.map((etapa, i) => {
          const hecho = de(etapa)?.doneAt != null
          const actual = etapa === paso?.stage
          return (
            <li key={etapa} className={`paso ${hecho ? 'paso--hecho' : actual ? 'paso--actual' : ''}`} aria-current={actual ? 'step' : undefined}>
              <span>
                <span className="paso__punto" aria-hidden="true">
                  {hecho ? <IconoCheck /> : i + 1}
                </span>
                <span className="paso__nombre">{PASOS_DE_ENDOSO[etapa]}</span>
              </span>
            </li>
          )
        })}
      </ol>
      {cerrada ? null : (
        <>
          <div>
            <h2 className="proximo-paso__rotulo">{paso === null ? 'Listo' : 'Próximo paso'}</h2>
            <p className="proximo-paso__que">{textos.que}</p>
            <p className="meta">{textos.detalle}</p>
          </div>
          {paso === null ? null : (
            <div className="fila">
              {paso.stage === 'PEDIDO' ? (
                <MailDelEndoso gestion={g.id} mail="PEDIDO" boton="Revisar y enviar el pedido" />
              ) : paso.stage === 'EMISION' ? (
                <>
                  <MailDelEndoso gestion={g.id} mail="RECLAMO" boton="Reclamar" />
                  <Mover g={g.id} requisito={paso.id} className="boton--chico">
                    Ya llegó el endoso
                  </Mover>
                </>
              ) : (
                <>
                  <MailDelEndoso gestion={g.id} mail="CORRECCION" boton="Pedir corrección" />
                  <MailDelEndoso gestion={g.id} mail="ENTREGA" boton="Está bien: enviar al cliente" />
                </>
              )}
            </div>
          )}
          {paso?.stage === 'EMISION' && anterior === undefined ? null : (
            <div className="proximo-paso__aparte">
              {paso === null || paso.stage === 'EMISION' ? null : (
                <Mover g={g.id} requisito={paso.id} className="boton-texto">
                  {paso.stage === 'PEDIDO' ? 'Ya lo pedí por otro medio' : 'Ya lo controlé y lo envié por otro medio'}
                </Mover>
              )}
              {anterior === undefined ? null : (
                <Mover g={g.id} requisito={anterior.id} volver className="boton-texto">
                  Volver al paso anterior
                </Mover>
              )}
            </div>
          )}
        </>
      )}
    </section>
  )
}
