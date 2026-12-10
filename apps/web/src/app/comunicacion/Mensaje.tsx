// Un mensaje de WhatsApp como globo: el hilo de una conversación y la pestaña Comunicación
// de la ficha lo muestran igual.

import type { ThreadItem } from '@del-campo/api'

import { instante } from '@/lib/formato'

const ESTADO: Readonly<Record<string, string>> = { sent: 'Enviado', delivered: 'Entregado', read: 'Leído', failed: 'No se entregó' }

const TIPO: Readonly<Record<string, string>> = {
  image: 'una imagen',
  audio: 'un audio',
  video: 'un video',
  document: 'un documento',
  sticker: 'un sticker',
  location: 'una ubicación',
  contacts: 'un contacto',
  reaction: 'una reacción',
}

export const claveDeMensaje = (item: ThreadItem, n: number): string => (item.kind === 'unsupported' ? `u-${String(n)}` : `${item.kind}-${String(item.id)}`)

export function Mensaje({ item }: { readonly item: ThreadItem }) {
  if (item.kind === 'unsupported') {
    return (
      <div className="msg msg--nota">
        Mandó {TIPO[item.type] ?? `un mensaje de tipo «${item.type}»`}. Broker OS por ahora sólo muestra texto.
        <span className="msg__meta">{instante(item.at)}</span>
      </div>
    )
  }
  if (item.kind === 'attempt') {
    return (
      <div className="msg msg--sale msg--duda">
        <strong>{item.state === 'sending' ? 'Enviando…' : 'Sin confirmar: puede haber salido.'}</strong>
        <div>{item.body ?? '(texto borrado a los 30 días)'}</div>
        <span className="msg__meta">
          {instante(item.at)}
          {item.reason === null ? null : ` · ${item.reason}`}
        </span>
      </div>
    )
  }
  const saliente = item.direction === 'outbound'
  return (
    <div className={saliente ? 'msg msg--sale' : 'msg msg--entra'}>
      {item.body}
      <span className="msg__meta">
        {instante(item.at)}
        {saliente && item.sentBy !== null ? ` · por ${item.sentBy}` : null}
        {saliente ? ` · ${item.status === null ? 'Enviado' : (ESTADO[item.status] ?? item.status)}` : null}
        {item.status === 'failed' ? ` · ${[item.errorCode === null ? null : String(item.errorCode), item.errorTitle].filter((x) => x !== null).join(' ')}` : null}
      </span>
    </div>
  )
}
