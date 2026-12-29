import { enlaceAGmail, type CorreoDeTema } from '@del-campo/api'
import Link from 'next/link'

import { instante } from '@/lib/formato'

const tamano = (bytes: number): string =>
  bytes < 1024 ? `${String(bytes)} B` : bytes < 1024 * 1024 ? `${String(Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`

/**
 * T-0073 — Los correos de un tema como una conversación, del más viejo al más nuevo (o al
 * revés, con `recientesArriba`). Cada correo se guardó una vez, así que lo que cita de los
 * anteriores queda plegado. El texto se muestra como texto: el HTML de un correo nunca se
 * inserta en la página. Los adjuntos quedan en Gmail: se listan y se abren con «Abrir en Gmail».
 */
export function Conversacion({
  correos,
  hilos,
  cuenta,
  recientesArriba = false,
}: {
  readonly correos: readonly CorreoDeTema[]
  /** El correo de quien mira: el enlace abre Gmail en esa cuenta. */
  readonly cuenta: string
  /** Con varios hilos (una gestión), el título de cada uno, para mostrar de cuál es cada correo. */
  readonly hilos?: ReadonlyMap<string, string>
  /** El más nuevo primero, como en la ficha de una gestión. */
  readonly recientesArriba?: boolean
}) {
  if (correos.length === 0) return <p className="meta">No hay correos guardados.</p>
  return (
    <ol className="correos">
      {(recientesArriba ? [...correos].reverse() : correos).map((c) => {
        const enGmail = enlaceAGmail(c.messageId, cuenta)
        return (
          <li key={c.id} className="correo">
            <p className="correo__de">
              <span className="nombre">{c.de.nombre ?? c.de.direccion}</span>
              <span className="meta">
                {c.de.nombre === null ? '' : ` ${c.de.direccion} · `}
                {instante(c.enviado)}
              </span>
              {enGmail === null ? null : (
                <>
                  {' · '}
                  <a href={enGmail} target="_blank" rel="noreferrer">
                    Abrir en Gmail
                  </a>
                </>
              )}
            </p>
            <p className="meta correo__para">
              Para: {c.para.length === 0 ? '—' : c.para.join(', ')}
              {c.cc.length === 0 ? null : ` · CC: ${c.cc.join(', ')}`}
              {hilos === undefined ? null : (
                <>
                  {' · '}
                  <Link href={`/correos/${c.hiloId}`}>{hilos.get(c.hiloId) ?? c.asunto}</Link>
                </>
              )}
            </p>
            <div className="correo__texto">{c.propio === '' ? <span className="meta">Sin texto.</span> : c.propio}</div>
            {c.citado === null ? null : (
              <details className="correo__citado">
                <summary>Ver texto citado</summary>
                <div className="correo__texto">{c.citado}</div>
              </details>
            )}
            {c.adjuntos.length === 0 ? null : (
              <>
                <ul className="correo__adjuntos" aria-label="Adjuntos">
                  {c.adjuntos.map((a) => (
                    <li key={a.id}>
                      {a.nombre} <span className="meta">{tamano(a.tamano)}</span>
                    </li>
                  ))}
                </ul>
                <p className="meta">Los adjuntos se abren en Gmail, si el correo está en tu casilla.</p>
              </>
            )}
          </li>
        )
      })}
    </ol>
  )
}
