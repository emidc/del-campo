import {
  AVISOS_DE_AGENDA,
  ETIQUETAS_DE_AVISO,
  TEAM_EVENT_KINDS,
  TIPOS_DE_EVENTO,
  calendario,
  integrantesDelEquipo,
  latestBatch,
} from '@del-campo/api'
import Link from 'next/link'

import { Cabecera } from '@/app/_componentes/Cabecera'
import { fechaLarga } from '@/lib/formato'
import { consultar, requireAdmitted } from '@/lib/sesion'

import { Calendario } from './Calendario'
import { hoyEnMendoza } from './hoy'
import { grillaDelMes, mesDe, moverMes, nombreDelMes } from './mes'

export const dynamic = 'force-dynamic'

const uno = (valor: string | string[] | undefined): string | undefined => (Array.isArray(valor) ? valor[0] : valor)

/** Calendario interno: los eventos del equipo y las tareas sin hacer de quien mira, por mes. */
export default async function CalendarioPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const principal = await requireAdmitted()
  const parametros = await searchParams
  const hoy = hoyEnMendoza()
  const mes = mesDe(uno(parametros.mes), hoy)
  const semanas = grillaDelMes(mes)
  const dias = semanas.flat()
  const desde = dias[0]?.fecha ?? `${mes}-01`
  const hasta = dias.at(-1)?.fecha ?? `${mes}-28`
  const [lote, datos, equipo] = await consultar(Promise.all([latestBatch(principal), calendario(principal, desde, hasta), integrantesDelEquipo(principal)]))
  const esteMes = mes === hoy.slice(0, 7)

  return (
    <main className="envoltorio envoltorio--ancho">
      <Cabecera lote={lote} email={principal.email} />
      <header className="calendario__encabezado">
        <div>
          <p className="antetitulo">Calendario</p>
          <h1>{nombreDelMes(mes)}</h1>
        </div>
        <nav className="calendario__navegacion" aria-label="Meses">
          <Link className="boton boton--secundario boton--chico" href={`/calendario?mes=${moverMes(mes, -1)}`} aria-label="Mes anterior" title="Mes anterior">
            ←
          </Link>
          <Link
            className="boton boton--secundario boton--chico"
            href="/calendario"
            aria-current={esteMes ? 'date' : undefined}
            aria-disabled={esteMes ? true : undefined}
          >
            Hoy
          </Link>
          <Link className="boton boton--secundario boton--chico" href={`/calendario?mes=${moverMes(mes, 1)}`} aria-label="Mes siguiente" title="Mes siguiente">
            →
          </Link>
        </nav>
      </header>
      <p className="meta calendario__ayuda">
        Los eventos los ve y los edita todo el equipo. De las tareas, ves sólo las tuyas sin hacer. <span className="ayuda--mouse">Pasá el mouse sobre un día y tocá «+» para agregar un evento.</span>
        <span className="ayuda--tactil">Tocá «+» en un día para agregar un evento.</span>
      </p>

      <Calendario
        key={mes}
        semanas={semanas}
        hoy={hoy}
        eventos={datos.eventos}
        tareas={datos.tareas.flatMap((t) => (t.dueDate === null ? [] : [{ id: t.id, titulo: t.title, vence: t.dueDate }]))}
        tipos={TEAM_EVENT_KINDS.map((t) => ({ valor: t, etiqueta: TIPOS_DE_EVENTO[t] }))}
        etiquetasDeTipo={TIPOS_DE_EVENTO}
        integrantes={equipo.map((i) => ({ userId: i.userId, nombre: i.name === '' ? i.email : i.name }))}
        avisos={['', ...AVISOS_DE_AGENDA.map(String)].map((valor) => ({ valor, etiqueta: ETIQUETAS_DE_AVISO[valor] ?? valor }))}
        diasLargos={Object.fromEntries(dias.map((d) => [d.fecha, fechaLarga(d.fecha)]))}
        eventoInicial={uno(parametros.evento) ?? null}
      />

      <ul className="calendario__leyenda" aria-label="Referencias">
        {TEAM_EVENT_KINDS.map((tipo) => (
          <li key={tipo}>
            <span className={`calendario__muestra calendario__evento--${tipo.toLowerCase()}`} aria-hidden="true" />
            {TIPOS_DE_EVENTO[tipo]}
          </li>
        ))}
        <li>
          <span className="calendario__casilla" aria-hidden="true" />
          Tu tarea
        </li>
      </ul>
    </main>
  )
}
