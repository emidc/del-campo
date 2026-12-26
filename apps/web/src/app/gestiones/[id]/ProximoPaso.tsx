// El próximo paso de una renovación, con el mail que lo mueve listo para revisar y enviar.

import type { ControlDePoliza as Control, ServiceCaseDetail } from '@del-campo/api'
import {
  NOMBRES_DE_MAIL_APARTE_DE_RENOVACION,
  RECLAMO_EN_LA_HISTORIA,
  RENEWAL_CHECK_REQUIREMENT,
  mailsAparteDeRenovacion,
  proximoPasoDeRenovacion,
} from '@del-campo/api'
import Link from 'next/link'

import { instante } from '@/lib/formato'

import { ControlDePoliza } from './ControlDePoliza'
import { MailDeRenovacion } from './MailDeRenovacion'

/** Bajo el paso de control: las dos pólizas, el reclamo pendiente y la comparación. */
function Controlar({ g, control, requisito }: { readonly g: ServiceCaseDetail; readonly control: Control; readonly requisito: string }) {
  const { anterior, nueva } = control
  if (nueva === null)
    return (
      <p className="meta proximo-paso__control">
        Cargá la póliza nueva para compararla con la <Link href={`/poliza/${anterior.id}`}>anterior</Link>.
      </p>
    )
  const reclamo = g.status === 'ESPERANDO_COMPANIA' ? g.events.findLast((e) => e.kind === 'ESTADO' && e.body?.startsWith(RECLAMO_EN_LA_HISTORIA) === true) : undefined
  return (
    <div className="proximo-paso__control">
      <p className="meta">
        Nueva: <Link href={`/poliza/${nueva.id}`}>{nueva.numero}</Link>
        {nueva.driveUrl === null ? null : (
          <>
            {' '}
            (
            <a href={nueva.driveUrl} target="_blank" rel="noreferrer">
              ver el PDF
            </a>
            )
          </>
        )}{' '}
        · Anterior: <Link href={`/poliza/${anterior.id}`}>{anterior.numero}</Link>
      </p>
      {reclamo === undefined ? null : (
        <p className="estado">
          Reclamado a la compañía el {instante(new Date(reclamo.createdAt)).slice(0, 5)}{reclamo.body === null ? '' : ` (${reclamo.body.slice(RECLAMO_EN_LA_HISTORIA.length + 2)})`}. Cuando llegue la póliza corregida, actualizala
          y volvé a controlar.
        </p>
      )}
      <ControlDePoliza key={reclamo?.id ?? 'primero'} gestion={g.id} requisito={requisito} comparacion={nueva.comparacion} />
    </div>
  )
}

export function ProximoPaso({ g, control, hoy }: { readonly g: ServiceCaseDetail; readonly control: Control | null; readonly hoy: string }) {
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
      {control === null || paso.requisito?.nombre !== RENEWAL_CHECK_REQUIREMENT ? null : (
        <Controlar g={g} control={control} requisito={paso.requisito.id} />
      )}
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
