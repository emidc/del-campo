// El próximo paso de una renovación, con el mail que lo mueve listo para revisar y enviar.

import type { ServiceCaseDetail } from '@del-campo/api'
import {
  NOMBRES_DE_MAIL_APARTE_DE_RENOVACION,
  mailsAparteDeRenovacion,
  proximoPasoDeRenovacion,
} from '@del-campo/api'

import { MailDeRenovacion } from './MailDeRenovacion'

export function ProximoPaso({ g, hoy }: { readonly g: ServiceCaseDetail; readonly hoy: string }) {
  const paso = proximoPasoDeRenovacion(g)
  if (paso === null) return null
  const aparte = mailsAparteDeRenovacion(g, hoy)
  return (
    <section className={aparte.includes('PRORROGA') ? 'tarjeta proximo-paso proximo-paso--urgente' : 'tarjeta proximo-paso'} aria-labelledby="titulo-paso">
      <div>
        <h2 id="titulo-paso" className="proximo-paso__rotulo">
          Próximo paso
        </h2>
        <p className="proximo-paso__que">{paso.que}</p>
        <p className="meta">
          {paso.para === null ? 'Se resuelve en Del Campo' : paso.para === 'CLIENTE' ? 'Mail al cliente' : 'Mail a la compañía'}
          {paso.requisito === null ? null : ` · por «${paso.requisito.nombre}»`}
        </p>
      </div>
      {paso.para === null ? null : <MailDeRenovacion gestion={g.id} boton="Revisar y enviar el mail" />}
      {aparte.length === 0 ? null : (
        <div className="proximo-paso__aparte">
          <span className="meta">{aparte.includes('PRORROGA') ? 'Vence y la orden no está cargada:' : 'Si ya las pediste y no llegan:'}</span>
          {aparte.map((tema) => (
            <MailDeRenovacion key={tema} gestion={g.id} aparte={tema} boton={NOMBRES_DE_MAIL_APARTE_DE_RENOVACION[tema]} />
          ))}
        </div>
      )}
    </section>
  )
}
