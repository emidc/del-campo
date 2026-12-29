// Los correos vinculados a una gestión o un siniestro: un renglón plegado por hilo, con el
// asunto, quién escribió último y cuándo. Al abrirlo se lee la conversación.

import type { CorreoDeTema } from '@del-campo/api'
import Link from 'next/link'

import { Conversacion } from '@/app/_componentes/Conversacion'
import { instante } from '@/lib/formato'

interface HiloVinculado {
  readonly id: string
  readonly titulo: string
  readonly ultimo: Date
  readonly correos: number
}

export function CorreosVinculados({
  hilos,
  correos,
  cuenta,
  comoSumar,
}: {
  /** Del más reciente al más viejo. */
  readonly hilos: readonly HiloVinculado[]
  readonly correos: readonly CorreoDeTema[]
  /** El correo de quien mira: el enlace abre Gmail en esa cuenta. */
  readonly cuenta: string
  /** Cómo se vincula un hilo, para cuando no hay ninguno. */
  readonly comoSumar: string
}) {
  if (hilos.length === 0) {
    return (
      <details className="tarjeta" id="correos">
        <summary>
          <h2 style={{ display: 'inline' }}>Correos</h2> <span className="meta">ninguno</span>
        </summary>
        <p className="meta">{comoSumar}</p>
      </details>
    )
  }
  return (
    <section className="tarjeta" id="correos" aria-labelledby="titulo-correos">
      <div className="encabezado-tarjeta">
        <h2 id="titulo-correos">Correos</h2>
        <span className="meta">
          {hilos.length} {hilos.length === 1 ? 'hilo vinculado' : 'hilos vinculados'}
        </span>
      </div>
      <ul className="hilos-vinculados">
        {hilos.map((h) => {
          const suyos = correos.filter((c) => c.hiloId === h.id)
          const ultimo = suyos.at(-1)
          const cantidad = suyos.length > 0 ? suyos.length : h.correos
          return (
            <li key={h.id}>
              <details className="hilo-vinculado">
                <summary>
                  <span className="hilo-vinculado__asunto">{h.titulo}</span>
                  <span className="hilo-vinculado__meta">
                    {ultimo === undefined ? null : `${ultimo.de.nombre ?? ultimo.de.direccion} · `}
                    {cantidad} {cantidad === 1 ? 'correo' : 'correos'} · {instante(ultimo?.enviado ?? h.ultimo)}
                  </span>
                </summary>
                <div className="hilo-vinculado__cuerpo">
                  <Conversacion correos={suyos} cuenta={cuenta} />
                  <p className="hilo-vinculado__abrir">
                    <Link href={`/correos/${h.id}`}>Abrir el hilo</Link>
                  </p>
                </div>
              </details>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
