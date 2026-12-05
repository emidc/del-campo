import type { TaskSummary } from '@del-campo/api'
import {
  ESTADOS_DE_TAREA,
  ORIGENES_DE_PROSPECTO,
  PRIORIDADES_DE_TAREA,
  PROSPECT_ORIGINS,
  TASK_PRIORITIES,
  TASK_STATUSES,
  conteoDeTareas,
  esUuid,
  gestiones,
  integrantesDelEquipo,
  latestBatch,
  responsablesPosibles,
  tarea,
  tareas,
} from '@del-campo/api'
import Link from 'next/link'

import { Cabecera } from '@/app/_componentes/Cabecera'
import { PersonaEnLista, etiquetasDeIntegrantes } from '@/app/_componentes/Retrato'
import { fechaDeHoy } from '@/lib/criterios'
import { fecha } from '@/lib/formato'
import { consultar, requireAdmitted } from '@/lib/sesion'

import { BarraDeFiltros } from './BarraDeFiltros'
import { CasillaSemanal } from './CasillaSemanal'
import { PARAMETROS_DE_FILTRO, enlaceDeTareas, filtrarTareas, hayFiltros, leerFiltros } from './filtros'
import { NuevaTarea } from './NuevaTarea'
import { PanelDeTarea } from './PanelDeTarea'
import { Tablero } from './Tablero'

export const dynamic = 'force-dynamic'

const uno = (valor: string | string[] | undefined): string | undefined => (Array.isArray(valor) ? valor[0] : valor)

type Pestana = 'todas' | 'mias' | 'asignaciones' | 'bloqueadas' | 'semana'

export default async function TareasPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const principal = await requireAdmitted()
  const parametros = await searchParams
  const parte = uno(parametros.parte)
  const pestana: Pestana =
    uno(parametros.semana) === '1'
      ? 'semana'
      : uno(parametros.mias) === '1'
        ? 'mias'
        : uno(parametros.asignaciones) === '1'
          ? 'asignaciones'
          : uno(parametros.estado) === 'TRABADA'
          ? 'bloqueadas'
          : 'todas'
  // En el tablero, «Mis tareas» es el filtro por defecto; «Todas» muestra las de todo el equipo.
  const semanaDeTodos = pestana === 'semana' && uno(parametros.todas) === '1'
  // La semana se ve como tablero; las demás pestañas, como lista, salvo que se elija otra vista.
  const vista = (uno(parametros.vista) ?? (pestana === 'semana' ? 'tablero' : 'lista')) === 'tablero' ? 'tablero' : 'lista'
  const filtros = leerFiltros(parametros)
  const abierta = uno(parametros.tarea)
  const [lote, delaPestana, integrantes, conteo, detalle] = await consultar(
    Promise.all([
      latestBatch(principal),
      tareas(principal, {
        onlyMine: pestana === 'mias' || (pestana === 'semana' && !semanaDeTodos),
        includeDone: pestana === 'todas',
        ...(pestana === 'asignaciones' ? { involved: true } : {}),
        ...(pestana === 'semana' ? { weekly: true } : {}),
        ...(pestana === 'bloqueadas' ? { status: 'TRABADA' as const } : {}),
        ...(parte === undefined ? {} : { partyId: parte }),
      }),
      integrantesDelEquipo(principal),
      conteoDeTareas(principal),
      abierta !== undefined && esUuid(abierta) ? tarea(principal, abierta) : Promise.resolve(null),
    ]),
  )
  const [responsablesDelPanel, gestionesDelPanel] =
    detalle === null
      ? [[], []]
      : await consultar(
          Promise.all([
            responsablesPosibles(principal, detalle.partyId),
            gestiones(principal, { partyId: detalle.partyId, includeClosed: true }),
          ]),
        )
  const hoy = fechaDeHoy()
  const lista = filtrarTareas(delaPestana, filtros, hoy)
  const filtrando = hayFiltros(filtros)
  const abrir = (id: string) => enlaceDeTareas(parametros, { tarea: id })
  const cerrar = enlaceDeTareas(parametros, { tarea: null })
  // Las pestañas cambian qué tareas se traen; la vista y los filtros se conservan.
  const conservados = Object.fromEntries(['vista', ...PARAMETROS_DE_FILTRO].map((p) => [p, uno(parametros[p]) ?? null]))
  const pestanaHref = (base: Readonly<Record<string, string>>) => enlaceDeTareas({}, { ...conservados, ...base })
  const etiquetas = etiquetasDeIntegrantes(integrantes)
  const porId = new Map(integrantes.map((i) => [i.userId, i]))

  const enlace = (etiqueta: string, activo: boolean, href: string) => (
    <Link key={href} href={href} aria-current={activo ? 'page' : undefined}>
      {etiqueta}
    </Link>
  )
  const vistaHref = (v: 'lista' | 'tablero') => enlaceDeTareas(parametros, { vista: v, tarea: null })

  return (
    <main
      className={[
        pestana === 'semana' || vista === 'tablero' ? 'envoltorio envoltorio--ancho' : 'envoltorio',
        detalle === null ? '' : 'con-panel',
      ].join(' ').trim()}
    >
      <Cabecera lote={lote} email={principal.email} />

      <header className="encabezado">
        <div>
          <p className="antetitulo">Tareas</p>
          <h1>
            {pestana === 'semana' ? 'Tareas de la semana' : 'Tareas'} (
            {filtrando ? `${String(lista.length)} de ${String(delaPestana.length)}` : lista.length})
          </h1>
        </div>
        <div className="fila">
          <NuevaTarea
            origenes={PROSPECT_ORIGINS.map((o) => ({ valor: o, etiqueta: ORIGENES_DE_PROSPECTO[o] }))}
            integrantes={integrantes
              .filter((i) => i.email !== principal.email)
              .map((i) => ({ userId: i.userId, etiqueta: etiquetas.get(i) ?? i.name }))}
          />
        </div>
      </header>
      <nav className="pestanas" aria-label="Pestañas de tareas">
        {enlace(`Todas (${String(conteo.todas)})`, pestana === 'todas' && parte === undefined, pestanaHref({}))}
        {enlace(`Mis tareas (${String(conteo.mias)})`, pestana === 'mias', pestanaHref({ mias: '1' }))}
        {enlace(`Asignaciones (${String(conteo.asignaciones)})`, pestana === 'asignaciones', pestanaHref({ asignaciones: '1' }))}
        {enlace(`Bloqueadas (${String(conteo.bloqueadas)})`, pestana === 'bloqueadas', pestanaHref({ estado: 'TRABADA' }))}
        {enlace(`Tareas de la semana (${String(conteo.semana)})`, pestana === 'semana', pestanaHref({ semana: '1' }))}
      </nav>

      <div className="barra-tareas">
        <BarraDeFiltros
          integrantes={integrantes.map((i) => ({ valor: i.userId, etiqueta: etiquetas.get(i) ?? i.name }))}
          prioridades={TASK_PRIORITIES.map((p) => ({ valor: p, etiqueta: PRIORIDADES_DE_TAREA[p] }))}
          estados={TASK_STATUSES.map((e) => ({ valor: e, etiqueta: ESTADOS_DE_TAREA[e] }))}
          conEstado={vista === 'lista'}
        />
        <nav className="vistas" aria-label="Cómo ver las tareas">
          <Link href={vistaHref('lista')} aria-current={vista === 'lista' ? 'page' : undefined}>
            Lista
          </Link>
          <Link href={vistaHref('tablero')} aria-current={vista === 'tablero' ? 'page' : undefined}>
            Tablero
          </Link>
        </nav>
      </div>

      {pestana === 'semana' ? (
        <nav className="chips" aria-label="Qué tareas de la semana mostrar" style={{ margin: '0 0 14px' }}>
          <Link
            href={enlaceDeTareas(parametros, { todas: null, tarea: null })}
            className={semanaDeTodos ? 'chip' : 'chip chip--activo'}
            aria-current={semanaDeTodos ? undefined : 'page'}
          >
            Mis tareas
          </Link>
          <Link
            href={enlaceDeTareas(parametros, { todas: '1', tarea: null })}
            className={semanaDeTodos ? 'chip chip--activo' : 'chip'}
            aria-current={semanaDeTodos ? 'page' : undefined}
          >
            Todas
          </Link>
        </nav>
      ) : null}
      {parte === undefined ? null : <p className="meta">Mostrando las tareas de un cliente.</p>}

      {lista.length === 0 ? (
        <p className="estado">
          {filtrando
            ? 'Ninguna tarea coincide con los filtros.'
            : pestana === 'semana'
              ? 'No hay tareas de la semana. Tildá «Tarea de la semana» en Mis tareas o en el panel de una tarea.'
              : pestana === 'asignaciones'
                ? 'No tenés acciones pendientes en tareas de otros.'
                : 'No hay tareas para mostrar.'}
        </p>
      ) : vista === 'tablero' ? (
        <Tablero
          key={lista.map((t) => `${t.id}:${t.status}`).join(',')}
          tareas={lista}
          nombres={ESTADOS_DE_TAREA}
          prioridades={PRIORIDADES_DE_TAREA}
          hoy={hoy}
          integrantes={Object.fromEntries(integrantes.map((i) => [i.userId, i]))}
          enlaces={Object.fromEntries(lista.map((t) => [t.id, abrir(t.id)]))}
          abierta={detalle?.id ?? null}
        />
      ) : (
        <div className="desborde">
          <table className="tabla-tareas">
            <thead>
              <tr>
                <th>Tarea</th>
                {pestana === 'asignaciones' ? <th>Qué tenés que hacer</th> : null}
                <th>Cliente</th>
                <th>Estado</th>
                <th>Prioridad</th>
                <th>Responsable</th>
                <th>Vence</th>
                {pestana === 'mias' ? <th>Tarea de la semana</th> : null}
              </tr>
            </thead>
            <tbody>
              {lista.map((t: TaskSummary) => (
                <tr key={t.id} className={detalle?.id === t.id ? 'fila--abierta' : undefined}>
                  <td>
                    <Link href={abrir(t.id)} scroll={false} aria-current={detalle?.id === t.id ? 'true' : undefined}>
                      {t.title}
                    </Link>
                    {t.serviceCaseTitle === null ? null : <span className="meta"> · {t.serviceCaseTitle}</span>}
                  </td>
                  {pestana === 'asignaciones' ? <td style={{ whiteSpace: 'pre-wrap' }}>{t.myPendingActions}</td> : null}
                  <td>
                    <Link href={`/parte/${t.partyId}`}>{t.partyName ?? 'sin nombre'}</Link>
                  </td>
                  <td className={t.status === 'TRABADA' ? 'pendiente' : undefined}>{ESTADOS_DE_TAREA[t.status]}</td>
                  <td>{t.priority === null ? '—' : PRIORIDADES_DE_TAREA[t.priority]}</td>
                  <td>
                    {t.assignedUserId === null ? (
                      '—'
                    ) : (
                      <PersonaEnLista integrante={porId.get(t.assignedUserId)} reemplazo={t.assignedName ?? 'integrante dado de baja'} />
                    )}
                  </td>
                  <td className={t.dueDate !== null && t.dueDate < hoy && t.status !== 'HECHA' ? 'pendiente' : undefined}>
                    {fecha(t.dueDate)}
                  </td>
                  {pestana === 'mias' ? (
                    <td>
                      <CasillaSemanal key={String(t.weekly)} tarea={t.id} semanal={t.weekly} />
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {detalle === null ? null : (
        <PanelDeTarea
          key={detalle.id}
          tarea={detalle}
          integrantes={responsablesDelPanel}
          gestiones={gestionesDelPanel}
          cerrar={cerrar}
        />
      )}
    </main>
  )
}
