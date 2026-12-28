// La historia de la tarea como línea de tiempo, igual que en Gestiones: lo más nuevo arriba.

import { Retrato } from '@/app/_componentes/Retrato'
import { TextoConEnlaces } from '@/app/_componentes/TextoConEnlaces'

import type { RenglonDeHistoria } from '../historia'

export function Historia({ eventos }: { readonly eventos: readonly RenglonDeHistoria[] }) {
  return (
    <ol className="actividad">
      {eventos.map((e) => (
        <li key={e.id} className="actividad__hecho">
          {e.cuerpo === null ? (
            <span className="actividad__punto" aria-hidden="true" />
          ) : (
            <Retrato usuario={e.integrante?.userId ?? e.autor} nombre={e.integrante?.name ?? e.autor} conFoto={e.integrante?.hasPhoto ?? false} />
          )}
          <div>
            <p className="actividad__linea">
              <strong>{e.autor}</strong> {e.que === '' ? null : `${e.que} `}· <span className="actividad__cuando">{e.cuando}</span>
            </p>
            {e.cuerpo === null ? null : (
              <p className="actividad__cuerpo">
                <TextoConEnlaces texto={e.cuerpo} />
              </p>
            )}
          </div>
        </li>
      ))}
    </ol>
  )
}
