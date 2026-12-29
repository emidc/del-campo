// El próximo paso de una caución, con el mail que lo mueve listo para revisar y enviar.

import type { ServiceCaseDetail } from '@del-campo/api'
import { CONTROL_DE_CAUCION, NOMBRES_DE_MAIL_APARTE_DE_CAUCION, SURETY_REQUIREMENTS, mailAparteDeCaucion, proximoPasoDeCaucion } from '@del-campo/api'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import { pasarABaja } from '@/app/gestiones/acciones'
import { fecha } from '@/lib/formato'

import { MailDeCaucion } from './MailDeCaucion'

export function ProximoPasoDeCaucion({ g }: { readonly g: ServiceCaseDetail }) {
  const paso = proximoPasoDeCaucion(g)
  if (paso === null) return null
  if (g.inForce)
    return (
      <section className="tarjeta proximo-paso" aria-labelledby="titulo-paso">
        <div>
          <h2 id="titulo-paso" className="proximo-paso__rotulo">
            Sin pendientes
          </h2>
          <p className="proximo-paso__que">Vigente hasta el {fecha(g.dueDate)}</p>
          <p className="meta">Vuelve sola a Gestiones 30 días antes, para pedir la baja. Si la obra termina antes, tildá la nota o el acta.</p>
        </div>
      </section>
    )
  const aparte = mailAparteDeCaucion(g)
  const nombre = paso.requisito?.nombre
  return (
    <section className="tarjeta proximo-paso" aria-labelledby="titulo-paso">
      <div>
        <h2 id="titulo-paso" className="proximo-paso__rotulo">
          Próximo paso
        </h2>
        <p className="proximo-paso__que">{paso.que}</p>
        <p className="meta">
          {paso.para === null ? 'Se resuelve en Del Campo' : paso.para === 'CLIENTE' ? 'Mail al cliente' : 'Mail a la compañía'}
          {nombre === undefined ? null : ` · por «${nombre}»`}
        </p>
      </div>
      {paso.para === null ? null : <MailDeCaucion gestion={g.id} boton="Revisar y enviar el mail" />}
      {nombre !== SURETY_REQUIREMENTS.control ? null : (
        <div className="proximo-paso__control">
          <p className="meta">Mirá que coincidan con el pliego y con lo cotizado:</p>
          <ul>
            {CONTROL_DE_CAUCION.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
      )}
      {paso.requisito === null || g.requirements.some((r) => r.doneAt !== null) ? null : (
        <form action={pasarABaja} className="proximo-paso__aparte">
          <input type="hidden" name="id" value={g.id} />
          <span className="meta">¿La póliza ya está emitida?</span>
          <BotonEnviar className="boton-texto">Ir directo a la baja</BotonEnviar>
        </form>
      )}
      {aparte === null ? null : (
        <div className="proximo-paso__aparte">
          <span className="meta">{aparte === 'CORRECCION' ? 'Si algo está mal, vuelve a Emisión:' : 'Si ya la pediste y no llega:'}</span>
          <MailDeCaucion gestion={g.id} aparte={aparte} boton={NOMBRES_DE_MAIL_APARTE_DE_CAUCION[aparte]} />
        </div>
      )}
    </section>
  )
}
