// Lo que ya se le envió al cliente, en la fila: el ícono del canal, en verde, que lleva al
// mail guardado o a la conversación de WhatsApp. Si Meta avisó que el WhatsApp no se
// entregó, el ícono va en ámbar con el motivo. Sirve en Renovaciones y en Pagos.

import type { Envio } from '@del-campo/api'
import Link from 'next/link'

import { IconoCorreo, IconoWhatsapp } from '@/app/_componentes/Iconos'
import { instante } from '@/lib/formato'

const ENTREGA: Readonly<Record<string, string>> = { delivered: 'Entregada', read: 'Leída' }

/** Si el envío llegó o puede haber llegado: un WhatsApp que falló no cuenta. */
export const llego = (envio: Envio | undefined): boolean => envio !== undefined && envio.entrega !== 'failed'

export function IndicadorDeEnvio({
  envio,
  que,
  conFecha = false,
}: {
  readonly envio: Envio
  /** Cómo empieza el nombre: «Enviada», «Recordatorio enviado». */
  readonly que: string
  /** Con el día del envío al lado del ícono, como en Pagos. */
  readonly conFecha?: boolean
}) {
  const whatsapp = envio.canal === 'WHATSAPP'
  const fallido = whatsapp && envio.entrega === 'failed'
  const a = whatsapp ? `…${envio.para.slice(-4)}` : envio.para
  const quien = `${envio.por} · ${instante(envio.en)}`
  const entrega = whatsapp && envio.entrega !== null ? ENTREGA[envio.entrega] : undefined
  const nombre = fallido
    ? `No se entregó por WhatsApp a ${a}${envio.errorDeEntrega === null ? '' : ` (${envio.errorDeEntrega})`}. Probá por mail · ${quien}`
    : `${que} por ${whatsapp ? 'WhatsApp' : 'mail'} a ${a} · ${quien}${entrega === undefined ? '' : ` · ${entrega}`}`
  const contenido = (
    <>
      {whatsapp ? <IconoWhatsapp /> : <IconoCorreo />}
      {conFecha ? ` ${instante(envio.en).slice(0, 5)}` : null}
    </>
  )
  const href = whatsapp
    ? envio.conversacionId === null ? null : `/comunicacion/${String(envio.conversacionId)}`
    : envio.hiloId === null ? null : `/correos/${envio.hiloId}`
  const clase = fallido ? 'enviada enviada--fallida' : 'enviada'
  return href === null ? (
    <span className={clase} role="img" aria-label={nombre} title={nombre}>
      {contenido}
    </span>
  ) : (
    <Link href={href} className={clase} aria-label={nombre} title={nombre}>
      {contenido}
    </Link>
  )
}
