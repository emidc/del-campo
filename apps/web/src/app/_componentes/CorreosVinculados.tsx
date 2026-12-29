// Los correos vinculados a una gestión, un siniestro o una oportunidad: un renglón plegado por hilo, con el
// asunto, quién escribió último y cuándo. Al abrirlo se lee la conversación, el correo más nuevo arriba. Con «+» se
// busca y se vincula otro.

import type { CorreoDeTema } from '@del-campo/api'
import Link from 'next/link'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import { Conversacion } from '@/app/_componentes/Conversacion'
import { VincularCorreos } from '@/app/_componentes/VincularCorreos'
import { quitarDeGestion } from '@/app/correos/vincular-acciones'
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
  gestion,
}: {
  /** Del más reciente al más viejo. */
  readonly hilos: readonly HiloVinculado[]
  readonly correos: readonly CorreoDeTema[]
  /** El correo de quien mira: el enlace abre Gmail en esa cuenta. */
  readonly cuenta: string
  /** La gestión a la que se vinculan; un siniestro y una oportunidad también lo son. */
  readonly gestion: string
}) {
  return (
    <section className="tarjeta" id="correos" aria-labelledby="titulo-correos">
      <div className="encabezado-tarjeta">
        <h2 id="titulo-correos">Correos</h2>
        <div className="actividad__controles">
          <span className="meta">
            {hilos.length === 0 ? 'Ninguno' : `${String(hilos.length)} ${hilos.length === 1 ? 'hilo vinculado' : 'hilos vinculados'}`}
          </span>
          <VincularCorreos gestion={gestion} />
        </div>
      </div>
      {hilos.length === 0 ? null : (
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
                    <Conversacion correos={suyos} cuenta={cuenta} recientesArriba />
                    <form action={quitarDeGestion} className="hilo-vinculado__abrir fila">
                      <Link href={`/correos/${h.id}`}>Abrir el hilo</Link>
                      <input type="hidden" name="hilo" value={h.id} />
                      <BotonEnviar className="boton-texto">Quitar de esta gestión</BotonEnviar>
                    </form>
                  </div>
                </details>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
