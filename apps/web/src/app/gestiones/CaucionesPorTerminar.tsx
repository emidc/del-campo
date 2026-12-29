// El aviso de las cauciones entregadas cuya obligación terminó o está por terminar: hay que
// iniciar la baja, o correr la fecha si se prorrogó. Hasta la baja, la compañía sigue facturando.

import type { EndingSurety } from '@del-campo/api'
import Link from 'next/link'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import { fecha } from '@/lib/formato'

import { iniciarBaja, prorrogar } from './acciones'

export function CaucionesPorTerminar({ cauciones, hoy }: { readonly cauciones: readonly EndingSurety[]; readonly hoy: string }) {
  if (cauciones.length === 0) return null
  return (
    <section className="tarjeta" aria-labelledby="titulo-por-terminar">
      <h2 id="titulo-por-terminar">Cauciones por terminar</h2>
      <p className="meta">Iniciá la baja o, si la obra o el contrato se prorrogó, cambiá la fecha.</p>
      <ul className="lista-gestiones">
        {cauciones.map((c) => (
          <li key={c.id} className="fila-gestion fila-gestion--con-accion" data-urgencia={c.endsOn < hoy ? 'VENCIDO' : 'POR_VENCER'}>
            <div className="fila-gestion__texto">
              <Link href={`/gestiones/${c.id}`} className="fila-gestion__titulo">
                {c.title}
              </Link>
              <p className="fila-gestion__detalle">{[c.partyName ?? 'Sin nombre', c.beneficiary].filter((x) => x !== null).join(' · ')}</p>
              <details className="agregar-requisito">
                <summary>Se prorrogó</summary>
                <form action={prorrogar} className="formulario-compacto formulario-compacto--dos">
                  <input type="hidden" name="id" value={c.id} />
                  <label className="sr" htmlFor={`fin-${c.id}`}>
                    Nuevo fin estimado
                  </label>
                  <input id={`fin-${c.id}`} name="fin" type="date" required defaultValue={c.endsOn} />
                  <BotonEnviar className="boton--secundario boton--chico">Guardar</BotonEnviar>
                </form>
              </details>
            </div>
            <p className="fila-gestion__chips">
              <span className={c.endsOn < hoy ? 'chip chip--plazo chip--vencido' : 'chip chip--plazo chip--por-vencer'}>
                {c.endsOn < hoy ? 'Terminó' : 'Termina'} el {fecha(c.endsOn)}
              </span>
            </p>
            <form action={iniciarBaja}>
              <input type="hidden" name="id" value={c.id} />
              <BotonEnviar className="boton--secundario boton--chico">Iniciar la baja</BotonEnviar>
            </form>
          </li>
        ))}
      </ul>
    </section>
  )
}
