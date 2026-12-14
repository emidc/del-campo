import { TIPOS_DE_EVENTO, calendario, latestBatch } from '@del-campo/api'
import Link from 'next/link'

import { Cabecera } from '@/app/_componentes/Cabecera'
import { fechaLarga } from '@/lib/formato'
import { consultar, requireAdmitted } from '@/lib/sesion'

import { hoyEnMendoza } from './hoy'
import { grillaDelMes, mesDe, moverMes, nombreDelMes, ocupa } from './mes'

export const dynamic = 'force-dynamic'

const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']

/** Calendario interno: los eventos del equipo y las tareas sin hacer de quien mira, por mes. */
export default async function CalendarioPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const principal = await requireAdmitted()
  const pedido = (await searchParams).mes
  const hoy = hoyEnMendoza()
  const mes = mesDe(typeof pedido === 'string' ? pedido : undefined, hoy)
  const semanas = grillaDelMes(mes)
  const desde = semanas[0]?.[0]?.fecha ?? `${mes}-01`
  const hasta = semanas.at(-1)?.at(-1)?.fecha ?? `${mes}-28`
  const [lote, datos] = await consultar(Promise.all([latestBatch(principal), calendario(principal, desde, hasta)]))

  return (
    <main className="envoltorio envoltorio--ancho">
      <Cabecera lote={lote} email={principal.email} />
      <header className="encabezado">
        <div>
          <p className="antetitulo">Calendario</p>
          <h1 className="calendario__mes">{nombreDelMes(mes)}</h1>
          <p className="meta">Los eventos los ve todo el equipo. De las tareas, sólo ves las tuyas sin hacer.</p>
        </div>
        <div className="fila">
          <Link className="boton boton--secundario boton--chico" href={`/calendario?mes=${moverMes(mes, -1)}`} aria-label="Mes anterior">
            ←
          </Link>
          <Link className="boton boton--secundario boton--chico" href="/calendario">
            Hoy
          </Link>
          <Link className="boton boton--secundario boton--chico" href={`/calendario?mes=${moverMes(mes, 1)}`} aria-label="Mes siguiente">
            →
          </Link>
          <Link className="boton" href={`/calendario/nuevo?fecha=${mes === hoy.slice(0, 7) ? hoy : `${mes}-01`}`}>
            Nuevo evento
          </Link>
        </div>
      </header>

      <div className="desborde">
        <table className="calendario" aria-label={`Calendario de ${nombreDelMes(mes)}`}>
          <thead>
            <tr>
              {DIAS.map((d) => (
                <th key={d} scope="col">
                  {d}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {semanas.map((semana) => (
              <tr key={semana[0]?.fecha}>
                {semana.map((dia) => {
                  const eventos = datos.eventos.filter((e) => ocupa(e.startsOn, e.endsOn, dia.fecha))
                  const tareas = datos.tareas.filter((t) => t.dueDate === dia.fecha)
                  const clases = ['calendario__dia', dia.delMes ? null : 'calendario__dia--fuera', dia.fecha === hoy ? 'calendario__dia--hoy' : null]
                    .filter((c) => c !== null)
                    .join(' ')
                  return (
                    <td key={dia.fecha} className={clases} aria-current={dia.fecha === hoy ? 'date' : undefined}>
                      <Link
                        className="calendario__numero"
                        href={`/calendario/nuevo?fecha=${dia.fecha}`}
                        aria-label={`Nuevo evento el ${fechaLarga(dia.fecha)}`}
                        title="Nuevo evento este día"
                      >
                        {Number(dia.fecha.slice(8, 10))}
                      </Link>
                      <ul className="calendario__items">
                        {eventos.map((e) => (
                          <li key={e.id}>
                            <Link className={`calendario__evento calendario__evento--${e.kind.toLowerCase()}`} href={`/calendario/${e.id}`}>
                              {e.startsAt === null ? null : <span className="calendario__hora">{e.startsAt} </span>}
                              {e.title}
                              <span className="sr"> · {TIPOS_DE_EVENTO[e.kind]}</span>
                            </Link>
                          </li>
                        ))}
                        {tareas.map((t) => (
                          <li key={t.id}>
                            <Link className="calendario__tarea" href={`/tareas/${t.id}`}>
                              <span aria-hidden="true">☐ </span>
                              <span className="sr">Tarea: </span>
                              {t.title}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="calendario__leyenda" aria-label="Tipos de evento">
        {Object.entries(TIPOS_DE_EVENTO).map(([tipo, etiqueta]) => (
          <li key={tipo}>
            <span className={`calendario__evento calendario__evento--${tipo.toLowerCase()}`}>{etiqueta}</span>
          </li>
        ))}
        <li>
          <span className="calendario__tarea">☐ Tu tarea</span>
        </li>
      </ul>
    </main>
  )
}
