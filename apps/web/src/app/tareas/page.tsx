import type { TaskSummary } from '@del-campo/api'
import {
  AVISOS_DE_AGENDA,
  ESTADOS_DE_TAREA,
  ETIQUETAS_DE_AVISO,
  ORIGENES_DE_PROSPECTO,
  PRIORIDADES_DE_TAREA,
  PROSPECT_ORIGINS,
  SEGUIMIENTOS_DE_TAREA,
  TASK_FOLLOW_UPS,
  TASK_PRIORITIES,
  TASK_STATUSES,
  asignacionesPropias,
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
import { Paginacion } from '@/app/_componentes/Paginacion'
import { etiquetasDeIntegrantes } from '@/app/_componentes/Retrato'
import { vencimientoDeFecha } from '@/app/gestiones/senales'
import { paginar } from '@/app/renovaciones/filtros'
import { fechaDeHoy } from '@/lib/criterios'
import { consultar, requireAdmitted } from '@/lib/sesion'

import { AltaRapida } from './AltaRapida'
import { GRUPOS_DE_ASIGNACIONES, filtrarAsignaciones, leerGrupo, type GrupoDeAsignaciones } from './grupos-de-asignaciones'
import { AvisosDeTareas } from './AvisosDeTareas'
import { BarraDeFiltros } from './BarraDeFiltros'
import { chipDeVencimiento } from './ChipDeVencimiento'
import { FilaDeAsignacion } from './FilaDeAsignacion'
import { FilaDeTarea } from './FilaDeTarea'
import { agruparPorMesDeCierre, enlaceDeTareas, filtrarTareas, leerFiltros } from './filtros'
import { NuevaTarea } from './NuevaTarea'
import { PanelDeTarea } from './PanelDeTarea'
import { SEGMENTOS, agruparPorFecha, atajosDeFecha, type Ver } from './senales'
import { Tablero } from './Tablero'

export const dynamic = 'force-dynamic'

const uno = (valor: string | string[] | undefined): string | undefined => (Array.isArray(valor) ? valor[0] : valor)

/** Las hechas sólo crecen: se traen las últimas cerradas, y si hay más se avisa. */
const TOPE_DE_HECHAS = 2000

type Pestana = 'mias' | 'asignaciones' | 'equipo' | 'hechas'

export default async function TareasPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const principal = await requireAdmitted()
  const parametros = await searchParams
  const parte = uno(parametros.parte)
  const pestana: Pestana =
    uno(parametros.hechas) === '1'
      ? 'hechas'
      : uno(parametros.asignaciones) === '1'
        ? 'asignaciones'
        : uno(parametros.equipo) === '1' || parte !== undefined
          ? 'equipo'
          : 'mias'
  const abiertas = pestana === 'mias' || pestana === 'equipo'
  const vista = abiertas && uno(parametros.vista) === 'tablero' ? 'tablero' : 'lista'
  const leidos = leerFiltros(parametros)
  // El responsable se elige sólo en Equipo; los filtros con número, donde se ven.
  const filtros = {
    ...leidos,
    resp: pestana === 'equipo' ? leidos.resp : null,
    ver: abiertas && !(pestana === 'mias' && leidos.ver === 'sin') ? leidos.ver : null,
  }
  const alcance = { onlyMine: pestana === 'mias', ...(parte === undefined ? {} : { partyId: parte }) }
  const abierta = uno(parametros.tarea)
  const [lote, delaPestana, propias, semanaHechas, integrantes, conteo, detalle] = await consultar(
    Promise.all([
      latestBatch(principal),
      pestana === 'asignaciones' ? Promise.resolve([]) : tareas(principal, {
        ...alcance,
        ...(pestana === 'hechas' ? { onlyDone: true, limit: TOPE_DE_HECHAS } : {}),
      }),
      pestana === 'asignaciones' ? asignacionesPropias(principal) : Promise.resolve([]),
      // El tablero de la semana muestra también lo que ya se hizo.
      vista === 'tablero' && filtros.ver === 'semana' ? tareas(principal, { ...alcance, weekly: true, status: 'HECHA' }) : Promise.resolve([]),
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
            detalle.partyId === null ? Promise.resolve([]) : gestiones(principal, { partyId: detalle.partyId, includeClosed: true }),
          ]),
        )
  const hoy = fechaDeHoy()
  const buscadas = filtrarTareas(delaPestana, filtros)
  const cuantas = (ver: Ver): number => buscadas.filter((t) => SEGMENTOS[ver].entra(t, hoy)).length
  const { ver } = filtros
  const lista = [
    ...(ver === null ? buscadas : buscadas.filter((t) => SEGMENTOS[ver].entra(t, hoy))),
    ...filtrarTareas(semanaHechas, filtros),
  ]
  const pedida = Number(uno(parametros.pagina) ?? '1')
  const pagina = paginar(lista, Number.isInteger(pedida) && pedida > 0 ? pedida : 1)
  const enlaceDePagina = (n: number) => enlaceDeTareas(parametros, { pagina: n === 1 ? null : String(n), tarea: null })
  const abrir = (id: string) => enlaceDeTareas(parametros, { tarea: id })
  const cerrar = enlaceDeTareas(parametros, { tarea: null })
  // Al cambiar de pestaña se conservan la vista y lo buscado.
  const pestanaHref = (base: Readonly<Record<string, string>>) =>
    enlaceDeTareas({}, { vista: uno(parametros.vista) ?? null, q: filtros.q, ...base })
  const etiquetas = etiquetasDeIntegrantes(integrantes)

  const enlace = (etiqueta: string, activo: boolean, href: string) => (
    <Link key={href} href={href} aria-current={activo ? 'page' : undefined}>
      {etiqueta}
    </Link>
  )
  const segmento = (etiqueta: string, cuenta: number, activo: boolean, valor: Ver | null) => (
    <Link
      key={etiqueta}
      href={enlaceDeTareas(parametros, { ver: activo ? null : valor, tarea: null })}
      scroll={false}
      className={['segmento', activo ? 'segmento--activo' : '', cuenta === 0 && !activo ? 'segmento--cero' : ''].join(' ').trim()}
      aria-current={activo ? 'true' : undefined}
    >
      {etiqueta} <span className="segmento__cuenta">{cuenta}</span>
    </Link>
  )
  const fila = (t: TaskSummary) => (
    <FilaDeTarea
      key={t.id}
      t={t}
      hoy={hoy}
      equipo={integrantes}
      href={abrir(t.id)}
      abierta={detalle?.id === t.id}
    />
  )
  const grupo = leerGrupo(uno(parametros.grupo))
  const asignaciones = filtrarAsignaciones(propias, filtros.q)
  const delGrupo = asignaciones.filter(GRUPOS_DE_ASIGNACIONES[grupo].entra)
  const segmentos: readonly Ver[] = [
    'hoy',
    'alta',
    'semana',
    ...(pestana === 'equipo' ? ['sin' as const] : []),
    ...(ver === 'bloqueadas' || cuantas('bloqueadas') > 0 ? ['bloqueadas' as const] : []),
  ]
  const resumen =
    pestana === 'hechas'
      ? `${String(lista.length)} ${lista.length === 1 ? 'hecha' : 'hechas'}`
      : pestana === 'asignaciones'
        ? `${String(asignaciones.filter(GRUPOS_DE_ASIGNACIONES.mias.entra).length)} para vos · ${String(asignaciones.filter(GRUPOS_DE_ASIGNACIONES.pedidas.entra).length)} que pediste`
        : `${String(buscadas.length)} ${buscadas.length === 1 ? 'abierta' : 'abiertas'} · ${String(cuantas('hoy'))} para hoy`

  return (
    <main className={`envoltorio envoltorio--ancho gestiones tareas${detalle === null ? '' : ' con-panel'}`}>
      <AvisosDeTareas>
        <Cabecera lote={lote} email={principal.email} />

        <header className="encabezado">
          <div>
            <p className="antetitulo">Tareas</p>
            <h1>Tareas</h1>
            <p className="meta">{resumen}</p>
          </div>
          <div className="fila">
            <NuevaTarea
              origenes={PROSPECT_ORIGINS.map((o) => ({ valor: o, etiqueta: ORIGENES_DE_PROSPECTO[o] }))}
              estados={TASK_STATUSES.map((e) => ({ valor: e, etiqueta: ESTADOS_DE_TAREA[e] }))}
              prioridades={TASK_PRIORITIES.map((p) => ({ valor: p, etiqueta: PRIORIDADES_DE_TAREA[p] }))}
              seguimientos={TASK_FOLLOW_UPS.map((f) => ({ valor: f, etiqueta: SEGUIMIENTOS_DE_TAREA[f] }))}
              avisos={['', ...AVISOS_DE_AGENDA.map(String)].map((valor) => ({ valor, etiqueta: ETIQUETAS_DE_AVISO[valor] ?? valor }))}
              integrantes={integrantes
                .filter((i) => i.email !== principal.email)
                .map((i) => ({ userId: i.userId, etiqueta: etiquetas.get(i) ?? i.name }))}
            />
          </div>
        </header>

        <nav className="pestanas" aria-label="Tareas">
          {enlace(`Mis tareas (${String(conteo.mias)})`, pestana === 'mias', pestanaHref({}))}
          {enlace(`Asignaciones (${String(conteo.asignaciones)})`, pestana === 'asignaciones', pestanaHref({ asignaciones: '1' }))}
          {enlace(`Equipo (${String(conteo.todas)})`, pestana === 'equipo' && parte === undefined, pestanaHref({ equipo: '1' }))}
          {enlace(`Hechas (${String(conteo.hechas)})`, pestana === 'hechas', pestanaHref({ hechas: '1' }))}
        </nav>

        <div className="barra-tablero">
          {abiertas ? (
            <nav className="segmentos" aria-label="Para atender">
              {segmento('Todas', buscadas.length, ver === null, null)}
              {segmentos.map((s) => segmento(SEGMENTOS[s].etiqueta, cuantas(s), ver === s, s))}
            </nav>
          ) : pestana === 'asignaciones' ? (
            <nav className="segmentos" aria-label="Asignaciones">
              {(Object.keys(GRUPOS_DE_ASIGNACIONES) as GrupoDeAsignaciones[]).map((g) => (
                <Link
                  key={g}
                  href={enlaceDeTareas(parametros, { grupo: g === 'mias' ? null : g, tarea: null })}
                  scroll={false}
                  className={grupo === g ? 'segmento segmento--activo' : 'segmento'}
                  aria-current={grupo === g ? 'true' : undefined}
                >
                  {GRUPOS_DE_ASIGNACIONES[g].etiqueta}{' '}
                  <span className="segmento__cuenta">{asignaciones.filter(GRUPOS_DE_ASIGNACIONES[g].entra).length}</span>
                </Link>
              ))}
            </nav>
          ) : null}
          <div className="barra-siniestro__grupo">
            <BarraDeFiltros
              integrantes={pestana === 'equipo' ? integrantes.map((i) => ({ valor: i.userId, etiqueta: etiquetas.get(i) ?? i.name })) : null}
            />
            {abiertas ? (
              <nav className="segmentos" aria-label="Cómo ver las tareas">
                {(['lista', 'tablero'] as const).map((v) => (
                  <Link
                    key={v}
                    href={enlaceDeTareas(parametros, { vista: v === 'lista' ? null : v, tarea: null })}
                    className={vista === v ? 'segmento segmento--activo' : 'segmento'}
                    aria-current={vista === v ? 'true' : undefined}
                  >
                    {v === 'lista' ? 'Lista' : 'Tablero'}
                  </Link>
                ))}
              </nav>
            ) : null}
          </div>
        </div>

        {abiertas && parte === undefined ? (
          <AltaRapida atajos={atajosDeFecha(hoy)} abrir={enlaceDeTareas(parametros, { tarea: 'ID' }).replace(/ID$/, '')} />
        ) : null}
        {parte === undefined ? null : (
          <p className="meta">
            Mostrando las tareas de un cliente. <Link href="/tareas?equipo=1">Ver todas</Link>
          </p>
        )}
        {pestana === 'hechas' && conteo.hechas > delaPestana.length ? (
          <p className="meta">
            Se muestran las últimas {delaPestana.length} tareas cerradas de {conteo.hechas}.
          </p>
        ) : null}

        {pestana === 'asignaciones' ? (
          delGrupo.length === 0 ? (
            <p className="estado">{filtros.q === '' ? GRUPOS_DE_ASIGNACIONES[grupo].vacio : `Ninguna asignación con «${filtros.q}».`}</p>
          ) : (
            <ul className="lista-gestiones">
              {delGrupo.map((a) => (
                <FilaDeAsignacion key={a.id} a={a} hoy={hoy} equipo={integrantes} hrefDeTarea={abrir(a.origin.id)} abierta={detalle?.id === a.origin.id} />
              ))}
            </ul>
          )
        ) : lista.length === 0 ? (
          <p className="estado">
            {filtros.q !== ''
              ? `Ninguna tarea con «${filtros.q}».`
              : ver === 'semana'
                ? 'No hay tareas de la semana. Se marcan en los datos de cada tarea.'
                : ver !== null || filtros.resp !== null
                  ? 'Ninguna tarea con este filtro.'
                  : pestana === 'hechas'
                    ? 'Todavía no hay tareas hechas.'
                    : pestana === 'mias'
                      ? 'No tenés tareas abiertas.'
                      : 'No hay tareas abiertas.'}
          </p>
        ) : vista === 'tablero' ? (
          <Tablero
            key={lista.map((t) => `${t.id}:${t.status}`).join(',')}
            tareas={lista}
            nombres={ESTADOS_DE_TAREA}
            vencimientos={Object.fromEntries(
              lista.flatMap((t) => (t.dueDate === null ? [] : [[t.id, chipDeVencimiento(vencimientoDeFecha(t.dueDate, hoy))]])),
            )}
            integrantes={Object.fromEntries(integrantes.map((i) => [i.userId, i]))}
            enlaces={Object.fromEntries(lista.map((t) => [t.id, abrir(t.id)]))}
            abierta={detalle?.id ?? null}
          />
        ) : pestana === 'hechas' ? (
          <>
            {agruparPorMesDeCierre(pagina.filas).map((mes) => (
              <section key={mes.clave}>
                <h2 className="grupo-de-tareas">
                  {mes.etiqueta} <span>{mes.tareas.length}</span>
                </h2>
                <ul className="lista-gestiones">{mes.tareas.map(fila)}</ul>
              </section>
            ))}
            <Paginacion {...pagina} total={lista.length} enlace={enlaceDePagina} />
          </>
        ) : (
          agruparPorFecha(lista, hoy).map((g) =>
            g.clave === 'DESPUES' ? (
              <details key={g.clave} className="grupo-plegado">
                <summary className="grupo-de-tareas">
                  {g.etiqueta} <span>{g.tareas.length}</span>
                </summary>
                <ul className="lista-gestiones">{g.tareas.map(fila)}</ul>
              </details>
            ) : (
              <section key={g.clave}>
                <h2 className="grupo-de-tareas">
                  {g.etiqueta} <span>{g.tareas.length}</span>
                </h2>
                <ul className="lista-gestiones">{g.tareas.map(fila)}</ul>
              </section>
            ),
          )
        )}

        {detalle === null ? null : (
          <PanelDeTarea
            key={detalle.id}
            tarea={detalle}
            equipo={integrantes}
            integrantes={responsablesDelPanel}
            gestiones={gestionesDelPanel}
            hoy={hoy}
            yo={principal.email}
            cerrar={cerrar}
          />
        )}
      </AvisosDeTareas>
    </main>
  )
}
