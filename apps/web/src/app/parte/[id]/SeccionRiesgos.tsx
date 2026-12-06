import type { Principal, RiskItem, RiskList, RiskListColumn, RiskVersion, RiesgosDeEmpresa } from '@del-campo/api'
import { MAX_FIELD_LENGTH, RISK_LIST_COLUMNS, RISK_LIST_PREFIX, accesosDeEmpresa, historialDeRiesgos, listasDeRiesgos } from '@del-campo/api'
import Link from 'next/link'

import type { Opcion } from '@/app/_componentes/Edicion'
import { CampoEditable } from '@/app/_componentes/Edicion'
import { IconoCruz } from '@/app/_componentes/Iconos'
import { CerrarConEscape } from '@/app/tareas/CerrarConEscape'

import { fecha, instante } from '@/lib/formato'
import { consultar } from '@/lib/sesion'

import { InvitarAlPortal, QuitarDelPortal } from './AccesoAlPortal'
import { CalculadoraDePerdida } from './CalculadoraDePerdida'
import { evolucionDeExposicion } from './evolucion'
import { GraficoDeExposicion } from './GraficoDeExposicion'
import { editarCampoDeItem } from './acciones-riesgos'
import { BajaDeItem, ComentarItem, NuevoItem } from './ItemDeRiesgo'
import { FiltrosDeLaLista, IconoCatastrofico, MapaDeCalor, MarcaDeBanda, direccionDeRiesgos } from './MapaDeRiesgos'
import type { Alerta, FiltrosDeRiesgos, Pestana, Subseccion, TipoDeAlerta } from './riesgos'
import { BANDAS_CON_SIN_VALORAR, LISTAS_DEL_PORTAL, NOMBRE_DE_BANDA, SIN_FILTROS, banda, esCatastrofico, estaVencida, filtrarRiesgos, resumirRiesgos, alertas, buscarCobertura, palabrasDe, PESTANAS, pestanaDe, ASPECTO, ESTADO_DE_CONDICION, NIVEL, NOMBRE_DE_LISTA, PRIORIDAD, RESULTADO, atributo, codigoSiguiente } from './riesgos'

const cuando = (iso: string): string => instante(new Date(iso))

/** Lo que muestra una celda: las fechas como 31/12/2026; un plazo viejo en texto, tal cual. */
const cantidad = (n: number, uno: string, varios: string): string => `${String(n)} ${n === 1 ? uno : varios}`

const corto = (texto: string | undefined, largo: number): string => {
  const t = (texto ?? '').trim()
  return t.length > largo ? `${t.slice(0, largo - 1)}…` : t
}

/** Los estados de una acción, en el orden de la columna: son las columnas del tablero del Plan. */
const ESTADOS_DE_ACCION = RISK_LIST_COLUMNS.ACCION.find((c) => c.key === 'estado')?.options ?? []

/** Hoy en Argentina (AAAA-MM-DD): después de las 21 h la fecha UTC ya es mañana. */
const hoyEnArgentina = (): string => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires' })

const valorDe = (columna: RiskListColumn, valor: string | undefined): string =>
  columna.kind === 'fecha' ? fecha(valor) : (valor ?? '—')

/** Cómo se edita cada tipo de columna en el panel; las de texto, en una línea o en varias. */
const TIPO_DE_EDICION: Readonly<Record<NonNullable<RiskListColumn['kind']>, 'date' | 'select' | 'casillas'>> = {
  fecha: 'date',
  nivel: 'select',
  opcion: 'select',
  etiquetas: 'casillas',
}

/** Las opciones de una columna con opciones; un valor viejo que no es opción se ofrece igual, marcado. */
const opcionesDe = (columna: RiskListColumn, actual: string): readonly Opcion[] => {
  if (columna.kind === 'etiquetas') return (columna.options ?? []).map((o) => ({ valor: o, etiqueta: o }))
  if (columna.kind !== 'nivel' && columna.kind !== 'opcion') return []
  const opciones = columna.kind === 'nivel' ? ['1', '2', '3', '4', '5'] : (columna.options ?? [])
  return [
    { valor: '', etiqueta: '—' },
    ...(actual !== '' && !opciones.includes(actual) ? [{ valor: actual, etiqueta: `${actual} (valor anterior)` }] : []),
    ...opciones.map((o) => ({ valor: o, etiqueta: o })),
  ]
}

/**
 * La sección Riesgos de una empresa (T-0061): las listas de la planilla de inspección y lo que
 * guardó el modelo de riesgos, todo de la base de Broker OS. Sólo la ve el equipo.
 */
export async function SeccionRiesgos({
  principal,
  partyId,
  sub,
  itemId,
  filtros,
  tablero,
  pregunta,
}: {
  readonly principal: Principal
  readonly partyId: string
  readonly sub: Subseccion
  readonly itemId: string | null
  readonly filtros: FiltrosDeRiesgos
  /** El Plan como tablero por estado en vez de tabla. */
  readonly tablero: boolean
  /** Lo que se busca en «¿Estoy cubierto si…?». */
  readonly pregunta: string
}) {
  const pestana = pestanaDe(sub)
  const [datos, historial] = await Promise.all([
    consultar(listasDeRiesgos(principal, partyId)),
    pestana === 'resumen' ? consultar(historialDeRiesgos(principal, partyId)) : [],
  ])
  const activos = (lista: RiskList) => datos.items.filter((i) => i.list === lista && !i.retired).length
  const titulos: Readonly<Record<Pestana, string>> = {
    resumen: 'Resumen',
    riesgos: `Riesgos (${String(activos('RIESGO'))})`,
    plan: `Plan (${String(activos('ACCION'))})`,
    polizas: `Pólizas (${String(activos('TRANSFERENCIA') + activos('RETENCION'))})`,
    evidencia: `Evidencia (${String(activos('FALTANTE') + activos('FUENTE') + datos.relevamientos.length)})`,
  }
  const enlace = (s: Subseccion, item?: string) =>
    `/parte/${partyId}?seccion=riesgos&lista=${s}${item === undefined ? '' : `&item=${item}`}`
  const lista = (s: Subseccion, l: RiskList, titulo?: string) => (
    <section key={s} className="lista-de-riesgos">
      {titulo === undefined ? null : <h3>{titulo}</h3>}
      <Lista
        partyId={partyId}
        lista={l}
        items={datos.items.filter((i) => i.list === l)}
        itemId={pestanaDe(sub) === pestanaDe(s) ? itemId : null}
        enlace={l === 'RIESGO' ? (id) => direccionDeRiesgos(partyId, filtros, id) : (id) => enlace(s, id)}
        filtros={l === 'RIESGO' ? filtros : null}
      />
    </section>
  )

  return (
    <>
      <nav className="chips chips--riesgos" aria-label="Pantallas de riesgos">
        {PESTANAS.map((p) => (
          <Link key={p} href={enlace(p)} className={p === pestana ? 'chip chip--activo' : 'chip'} aria-current={p === pestana ? 'page' : undefined}>
            {titulos[p]}
          </Link>
        ))}
      </nav>
      {pestana === 'resumen' ? (
        <>
          <Resumen partyId={partyId} items={datos.items} historial={historial} enlace={enlace} />
          <AccesoDeLaEmpresa principal={principal} partyId={partyId} />
        </>
      ) : null}
      {pestana === 'riesgos' ? lista('riesgos', 'RIESGO') : null}
      {pestana === 'plan' ? (
        <>
          <nav className="vistas vistas--plan" aria-label="Ver el plan como">
            <Link href={enlace('acciones')} aria-current={tablero ? undefined : 'page'}>
              Tabla
            </Link>
            <Link href={`${enlace('acciones')}&vista=tablero`} aria-current={tablero ? 'page' : undefined}>
              Tablero
            </Link>
          </nav>
          {tablero ? (
            <TableroDeAcciones partyId={partyId} items={datos.items.filter((i) => i.list === 'ACCION' && !i.retired)} itemId={itemId} enlace={(id) => `${enlace('acciones', id)}&vista=tablero`} />
          ) : (
            lista('acciones', 'ACCION')
          )}
        </>
      ) : null}
      {pestana === 'polizas' ? (
        <>
          {lista('transferencia', 'TRANSFERENCIA', 'Coberturas: qué se transfiere y qué falta')}
          {lista('retenciones', 'RETENCION', 'Retenciones: lo que queda en la empresa')}
          <div className="grid-2 grid-2--par herramientas-polizas">
            <section className="tarjeta-herramienta" id="cubierto">
              <h3>¿Estoy cubierto si…?</h3>
              <Cubierto partyId={partyId} items={datos.items} pregunta={pregunta} enlace={enlace} />
            </section>
            <section className="tarjeta-herramienta">
              <h3>Calculadora de pérdida retenida</h3>
              <CalculadoraDePerdida />
            </section>
          </div>
        </>
      ) : null}
      {pestana === 'evidencia' ? (
        <>
          {lista('faltantes', 'FALTANTE', 'Información faltante')}
          {lista('fuentes', 'FUENTE', 'Fuentes')}
          <Relevamientos datos={datos} />
          <h3>Conclusiones del agente</h3>
          <Conclusiones datos={datos} />
        </>
      ) : null}
    </>
  )
}

function TableroDeAcciones({
  partyId,
  items,
  itemId,
  enlace,
}: {
  readonly partyId: string
  readonly items: readonly RiskItem[]
  readonly itemId: string | null
  readonly enlace: (id?: string) => string
}) {
  const hoy = hoyEnArgentina()
  const elegido = items.find((i) => i.id === itemId) ?? null
  return (
    <div>
      {elegido === null ? null : <Detalle partyId={partyId} item={elegido} cerrar={enlace()} />}
      <div className="tablero tablero--acciones">
        {ESTADOS_DE_ACCION.map((e) => {
          const columna = items.filter((a) => (a.fields.estado ?? 'Pendiente') === e)
          return (
            <section key={e} className="tablero__columna" aria-label={e}>
              <h4 className="tablero__titulo">
                {e} <span className="meta">{columna.length}</span>
              </h4>
              {columna.map((a) => (
                <article key={a.id} className={`tarjeta-tarea tarjeta-accion${a.id === itemId ? ' tarjeta-tarea--abierta' : ''}`}>
                  <Link className="tarjeta-tarea__titulo" href={a.id === itemId ? enlace() : enlace(a.id)} scroll={false}>
                    {a.code}
                  </Link>
                  <p className="tarjeta-accion__texto">{corto(a.fields.accion, 140)}</p>
                  <p className="meta">
                    {estaVencida(a.fields, hoy) ? <span className="pendiente">Vencida · </span> : null}
                    {[a.fields.prioridad, a.fields.a_cargo_de, a.fields.fecha_objetivo === undefined ? undefined : fecha(a.fields.fecha_objetivo)]
                      .filter((x) => x !== undefined)
                      .join(' · ')}
                  </p>
                </article>
              ))}
            </section>
          )
        })}
      </div>
    </div>
  )
}

function Lista({
  partyId,
  lista,
  items,
  itemId,
  enlace,
  filtros,
}: {
  readonly partyId: string
  readonly lista: RiskList
  readonly items: readonly RiskItem[]
  readonly itemId: string | null
  readonly enlace: (id?: string) => string
  /** Sólo en Riesgos: los filtros de la dirección; las demás listas no filtran. */
  readonly filtros: FiltrosDeRiesgos | null
}) {
  const columnas = RISK_LIST_COLUMNS[lista]
  const resumen = columnas.filter((c) => c.summary === true)
  const conPuntaje = lista === 'RIESGO'
  const todos = items.filter((i) => !i.retired)
  const vigentes = filtros === null ? todos : filtrarRiesgos(todos, filtros)
  const tratamientos = columnas.find((c) => c.key === 'tratamiento')?.options ?? []
  const bajas = items.filter((i) => i.retired)
  const elegido = items.find((i) => i.id === itemId) ?? null
  const filas = (lista: readonly RiskItem[]) =>
    lista.map((i) => (
      <tr key={i.id} className={i.id === itemId ? 'fila--elegida' : undefined}>
        <td className="nombre">
          {/* El detalle se abre en el panel lateral, sin mover la lista.
              larga parecía que el ítem no abría). */}
          <Link href={i.id === itemId ? enlace() : enlace(i.id)} scroll={false}>
            {i.code}
          </Link>
        </td>
        {resumen.map((c) => (
          <td key={c.key}>{valorDe(c, i.fields[c.key])}</td>
        ))}
        {conPuntaje ? <td>{i.score === null ? '—' : <strong>{i.score}</strong>}</td> : null}
        {conPuntaje ? (
          <td className="celda-banda">
            {i.retired ? null : (
              <>
                <MarcaDeBanda b={banda(i.score)} />
                {esCatastrofico(i.fields) ? <IconoCatastrofico /> : null}
              </>
            )}
          </td>
        ) : null}
        <td>{i.comments.length === 0 ? '' : String(i.comments.length)}</td>
      </tr>
    ))

  return (
    <div>
      {elegido === null ? null : <Detalle partyId={partyId} item={elegido} cerrar={enlace()} />}
      <div className="encabezado-tarjeta">
        <p className="meta">Tocá el código para ver el ítem completo, editarlo o comentarlo.</p>
        <NuevoItem
          parte={partyId}
          lista={lista}
          nombre={NOMBRE_DE_LISTA[lista]}
          codigoSugerido={codigoSiguiente(RISK_LIST_PREFIX[lista], items.map((i) => i.code))}
          columnas={columnas}
        />
      </div>
      {filtros === null || todos.length === 0 ? null : (
        <>
          <MapaDeCalor riesgos={todos} f={filtros} partyId={partyId} />
          <FiltrosDeLaLista riesgos={todos} f={filtros} partyId={partyId} tratamientos={tratamientos} mostrados={vigentes.length} />
        </>
      )}
      {todos.length === 0 ? (
        <p className="meta">Todavía no hay ítems en {NOMBRE_DE_LISTA[lista]}.</p>
      ) : vigentes.length === 0 ? (
        <p className="meta">Ningún riesgo coincide con los filtros.</p>
      ) : (
        <div className="desborde">
          <table className="tabla-riesgos">
            <thead>
              <tr>
                <th>ID</th>
                {resumen.map((c) => (
                  <th key={c.key}>{c.label}</th>
                ))}
                {conPuntaje ? <th title="Probabilidad × impacto × vulnerabilidad">Puntaje</th> : null}
                {conPuntaje ? <th>Banda</th> : null}
                <th aria-label="Comentarios">💬</th>
              </tr>
            </thead>
            <tbody>{filas(vigentes)}</tbody>
          </table>
        </div>
      )}
      {bajas.length === 0 ? null : (
        <details className="bajas">
          <summary>Dados de baja ({bajas.length})</summary>
          <div className="desborde">
            <table className="tabla-riesgos">
              <tbody>{filas(bajas)}</tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  )
}

function Detalle({ partyId, item, cerrar }: { readonly partyId: string; readonly item: RiskItem; readonly cerrar: string }) {
  const columnas = RISK_LIST_COLUMNS[item.list].filter((c) => c.legacy !== true || item.fields[c.key] !== undefined)
  return (
    <aside className="panel-tarea panel-riesgo" id="item" aria-label={`${NOMBRE_DE_LISTA[item.list]}: ${item.code}`}>
      <CerrarConEscape href={cerrar} />
      <header className="panel-tarea__cabecera">
        <div>
          <p className="antetitulo">
            {NOMBRE_DE_LISTA[item.list]}
            {item.retired ? ' · dado de baja' : ''}
          </p>
          <h1>
            {item.code}
            {item.fields.riesgo === undefined ? '' : ` · ${item.fields.riesgo}`}
          </h1>
          {item.list === 'RIESGO' ? (
            <p className="meta">
              <MarcaDeBanda b={banda(item.score)} />
              {esCatastrofico(item.fields) ? <IconoCatastrofico /> : null}
            </p>
          ) : null}
        </div>
        <Link href={cerrar} scroll={false} className="boton-icono" aria-label="Cerrar panel" title="Cerrar (Esc)">
          <IconoCruz />
        </Link>
      </header>
      <div className="panel-tarea__cuerpo">
        <dl className="kv kv--panel">
          {item.list === 'RIESGO' ? (
            <>
              <dt>Puntaje (P × I × V)</dt>
              <dd>{item.score === null ? 'Falta algún factor' : <strong>{item.score}</strong>}</dd>
            </>
          ) : null}
          {columnas.map((c) => {
            const muestra = (
              <span className="texto-largo">
                {c.key === 'enlace' && item.fields[c.key]?.startsWith('https://') === true ? (
                  <a href={item.fields[c.key]} target="_blank" rel="noreferrer">
                    Abrir
                  </a>
                ) : (
                  valorDe(c, item.fields[c.key])
                )}
                {c.key === 'estado' && item.statusSince !== null ? <span className="meta"> · desde el {fecha(item.statusSince)}</span> : null}
              </span>
            )
            if (item.retired)
              return (
                <div key={c.key} style={{ display: 'contents' }}>
                  <dt>{c.label}</dt>
                  <dd>{muestra}</dd>
                </div>
              )
            const actual = item.fields[c.key] ?? ''
            return (
              <CampoEditable
                // Con la clave del ítem, una edición abierta no pasa al ítem siguiente.
                key={`${item.id}:${c.key}`}
                etiqueta={c.label}
                valor={c.kind === 'fecha' && !/^\d{4}-\d{2}-\d{2}$/.test(actual) ? '' : actual}
                tipo={c.kind === undefined ? (c.long === true ? 'texto-largo' : 'text') : TIPO_DE_EDICION[c.kind]}
                opciones={opcionesDe(c, actual)}
                largo={MAX_FIELD_LENGTH}
                accion={editarCampoDeItem}
                ocultos={{ parte: partyId, item: item.id, lista: item.list, campo: c.key }}
              >
                {muestra}
              </CampoEditable>
            )
          })}
        </dl>
        <div className="fila panel-riesgo__acciones">
          <BajaDeItem parte={partyId} item={item.id} dadoDeBaja={item.retired} />
        </div>
        <p className="meta">
          Cargado por {item.createdByName ?? 'alguien del equipo'} el {cuando(item.createdAt)}
          {item.versions > 1 ? ` · Último cambio de ${item.updatedByName ?? 'alguien del equipo'} el ${cuando(item.updatedAt)}` : ''}
          {item.updatedByAgent === null ? '' : ` (agente ${item.updatedByAgent})`}
        </p>
        <h4>Comentarios</h4>
        {item.comments.length === 0 ? (
          <p className="meta">Sin comentarios.</p>
        ) : (
          <ul className="lista">
            {item.comments.map((m) => (
              <li key={m.id}>
                <p className="texto-largo">{m.body}</p>
                <p className="meta">
                  {m.fromClient ? <span className="etiqueta-portal etiqueta-portal--empresa">De la empresa</span> : null}
                  {!m.fromClient && m.forClient ? <span className="etiqueta-portal">Para la empresa</span> : null}{' '}
                  {m.authorName ?? 'Alguien del equipo'}
                  {m.agent === null ? '' : ` (agente ${m.agent})`} · {cuando(m.createdAt)}
                </p>
              </li>
            ))}
          </ul>
        )}
        <ComentarItem parte={partyId} item={item.id} conPortal={!item.retired && LISTAS_DEL_PORTAL.has(item.list) && !(item.list === 'ACCION' && item.fields.vista_cliente === 'No')} />
      </div>
    </aside>
  )
}

function Relevamientos({ datos }: { readonly datos: RiesgosDeEmpresa }) {
  return (
    <>
      <h3>Ubicaciones</h3>
      {datos.ubicaciones.length === 0 ? (
        <p className="meta">Sin ubicaciones cargadas.</p>
      ) : (
        <ul className="lista">
          {datos.ubicaciones.map((u) => {
            const condiciones = datos.condiciones.filter((c) => c.locationId === u.id)
            return (
              <li key={u.id}>
                <p className="nombre">{u.name}</p>
                <p className="meta">{[u.address, u.locality, u.province].filter((d) => d !== null).join(', ')}</p>
                {condiciones.length === 0 ? null : (
                  <ul className="condiciones">
                    {condiciones.map((c) => (
                      <li key={c.id}>
                        {atributo(c.attribute)}: {c.value ?? '—'}{' '}
                        <span className="meta">
                          · {ESTADO_DE_CONDICION[c.status] ?? c.status}
                          {c.sourceReference === null ? '' : ` · ${c.sourceReference}`}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {datos.condiciones.some((c) => c.locationId === null) ? (
        <>
          <h3>Condiciones de toda la empresa</h3>
          <ul className="condiciones">
            {datos.condiciones
              .filter((c) => c.locationId === null)
              .map((c) => (
                <li key={c.id}>
                  {atributo(c.attribute)}: {c.value ?? '—'} <span className="meta">· {ESTADO_DE_CONDICION[c.status] ?? c.status}</span>
                </li>
              ))}
          </ul>
        </>
      ) : null}
      <h3>Relevamientos</h3>
      {datos.relevamientos.length === 0 ? <p className="meta">Sin relevamientos cargados.</p> : null}
      {datos.relevamientos.map((s) => (
        <details key={s.id} className="relevamiento">
          <summary>
            <span className="nombre">{fecha(s.visitedOn)}</span> · {s.performedBy}
            {s.locationName === null ? '' : ` · ${s.locationName}`} · {s.findings.length} hallazgos
          </summary>
          {s.summary === null ? null : <p className="texto-largo">{s.summary}</p>}
          {s.sourceDocument === null ? null : <p className="meta">Fuente: {s.sourceDocument}</p>}
          <div className="desborde">
            <table className="tabla-riesgos">
              <thead>
                <tr>
                  <th>Prioridad</th>
                  <th>Sector</th>
                  <th>Aspecto</th>
                  <th>Resultado</th>
                  <th>Hallazgo</th>
                  <th>Recomendación</th>
                </tr>
              </thead>
              <tbody>
                {s.findings.map((h) => (
                  <tr key={h.id}>
                    <td>{h.priority === null ? '—' : (PRIORIDAD[h.priority] ?? h.priority)}</td>
                    <td>{h.area ?? '—'}</td>
                    <td>{ASPECTO[h.aspect] ?? h.aspect}</td>
                    <td>{RESULTADO[h.result] ?? h.result}</td>
                    <td>{h.description}</td>
                    <td>{h.recommendation ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ))}
    </>
  )
}

function Conclusiones({ datos }: { readonly datos: RiesgosDeEmpresa }) {
  if (datos.conclusiones.length === 0) return <p className="meta">El agente todavía no guardó conclusiones para esta empresa.</p>
  const ubicacion = (id: string | null) => (id === null ? null : (datos.ubicaciones.find((u) => u.id === id)?.name ?? null))
  return (
    <div className="desborde">
      <table className="tabla-riesgos">
        <thead>
          <tr>
            <th>Nivel</th>
            <th>Conclusión</th>
            <th>Nota</th>
            <th>Estado</th>
            <th>Revisión</th>
          </tr>
        </thead>
        <tbody>
          {datos.conclusiones.map((c) => (
            <tr key={c.id}>
              <td>{NIVEL[c.level] ?? String(c.level)}</td>
              <td>
                {c.statement}
                {ubicacion(c.locationId) === null ? null : <p className="meta">{ubicacion(c.locationId)}</p>}
                <p className="meta">{c.evidenceCount} evidencias</p>
              </td>
              <td>
                {c.noteId}
                {c.noteVersion === null ? '' : ` · ${c.noteVersion}`}
              </td>
              <td className={c.status === 'PENDIENTE' ? 'pendiente' : undefined}>
                {c.status === 'PENDIENTE' ? `Pendiente: falta ${c.missingDocument ?? 'un documento'}` : 'Respaldada'}
              </td>
              <td>{c.review === null ? 'Sin revisar' : c.review === 'ACEPTADA' ? 'Aceptada' : 'Rechazada'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}


function Resumen({
  partyId,
  items,
  historial,
  enlace,
}: {
  readonly partyId: string
  readonly items: readonly RiskItem[]
  readonly historial: readonly RiskVersion[]
  readonly enlace: (s: Subseccion, item?: string) => string
}) {
  const hoy = hoyEnArgentina()
  const r = resumirRiesgos(items, hoy)
  const riesgos = items.filter((i) => i.list === 'RIESGO' && !i.retired)
  const prioritarios = riesgos.filter((i) => ['critico', 'alto'].includes(banda(i.score))).slice(0, 6)
  const acciones = items.filter((i) => i.list === 'ACCION' && !i.retired)
  // Las vencidas ya están en «Para atender»: acá van las que están en curso y en fecha.
  const enCurso = acciones.filter((a) => a.fields.estado === 'En curso' && !estaVencida(a.fields, hoy)).slice(0, 5)
  const avisos = alertas(items, hoy)
  const evolucion = evolucionDeExposicion(historial, hoy)
  const exposicion = riesgos.reduce((suma, i) => suma + (i.score ?? 0), 0)
  const masNumerosa = Math.max(1, ...BANDAS_CON_SIN_VALORAR.map((b) => r.porBanda[b]))
  return (
    <div className="resumen-riesgos">
      {riesgos.length === 0 ? (
        <p className="meta">
          Todavía no hay riesgos cargados para esta empresa. <Link href={enlace('riesgos')}>Cargar el primero</Link>
        </p>
      ) : null}
      <div className="resumen-riesgos__cabecera">
        <section className="panel-resumen" aria-labelledby="titulo-exposicion">
          <p className="antetitulo" id="titulo-exposicion">
            Exposición a riesgos
          </p>
          <p className="exposicion">
            <span className="exposicion__valor">{exposicion}</span>
            <span className="exposicion__variacion">
              {evolucion.puntos.length < 2 || evolucion.maximo === null
                ? null
                : evolucion.reduccion > 0
                  ? `${String(evolucion.reduccion)} % menos que el máximo del ${fecha(evolucion.maximo.dia)}`
                  : 'Todavía sin reducción desde la carga'}
            </span>
          </p>
          <GraficoDeExposicion puntos={evolucion.puntos} />
          <p className="meta">Suma de P × I × V de los riesgos vigentes. Baja cada vez que un riesgo se mitiga, se transfiere o se da de baja.</p>
        </section>
        <section className="panel-resumen" aria-labelledby="titulo-bandas">
          <p className="antetitulo" id="titulo-bandas">
            Riesgos por banda
          </p>
          <ul className="bandas-resumen">
            {BANDAS_CON_SIN_VALORAR.map((b) => (
              <li key={b}>
                <Link href={direccionDeRiesgos(partyId, { ...SIN_FILTROS, banda: b })} className={r.porBanda[b] === 0 ? 'bandas-resumen__fila bandas-resumen__fila--vacia' : 'bandas-resumen__fila'}>
                  <span className="bandas-resumen__nombre">{NOMBRE_DE_BANDA[b]}</span>
                  <span className="bandas-resumen__barra" aria-hidden="true">
                    <span className={`bandas-resumen__relleno bandas-resumen__relleno--${b}`} style={{ width: `${String((r.porBanda[b] / masNumerosa) * 100)}%` }} />
                  </span>
                  <span className="bandas-resumen__cuenta">{r.porBanda[b]}</span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="meta">
            {r.catastroficos === 0 ? 'Ningún riesgo con impacto 5.' : (
              <>
                <IconoCatastrofico /> {cantidad(r.catastroficos, 'riesgo', 'riesgos')} con consecuencia catastrófica (impacto 5).
              </>
            )}{' '}
            {r.sinTratamiento} sin decisión de tratamiento.
          </p>
        </section>
      </div>
      <Alertas avisos={avisos} enlace={enlace} />
      <div className="grid-2 grid-2--par">
        <section className="panel-resumen">
          <h3>Riesgos a atender primero</h3>
          {prioritarios.length === 0 ? (
            <p className="meta">No hay riesgos críticos ni altos.</p>
          ) : (
            <ul className="lista lista--riesgos">
              {prioritarios.map((i) => (
                <li key={i.id}>
                  <Link href={direccionDeRiesgos(partyId, SIN_FILTROS, i.id)}>{i.code}</Link> {i.fields.riesgo ?? ''}
                  <p className="meta">
                    <MarcaDeBanda b={banda(i.score)} />
                    {esCatastrofico(i.fields) ? <IconoCatastrofico /> : null} · puntaje {i.score} · {i.fields.tratamiento ?? 'Sin decidir'}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="panel-resumen">
          <h3>Acciones</h3>
          <p>
            {cantidad(r.acciones.vencidas, 'vencida', 'vencidas')} · {r.acciones.enCurso} en curso · {cantidad(r.acciones.pendientes, 'pendiente', 'pendientes')} ·{' '}
            {r.acciones.porVerificar} por verificar · {cantidad(r.acciones.cerradas, 'cerrada', 'cerradas')}
          </p>
          {enCurso.length === 0 ? null : (
            <ul className="lista lista--riesgos">
              {enCurso.map((a) => (
                <li key={a.id}>
                  <Link href={enlace('acciones', a.id)} scroll={false}>
                    {a.code}
                  </Link>{' '}
                  {corto(a.fields.accion, 120)}
                  <p className="meta">
                    {a.fields.estado ?? 'Pendiente'}
                    {a.fields.a_cargo_de === undefined ? '' : ` · a cargo de ${a.fields.a_cargo_de}`}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}

const ESTADO_EN_EL_PORTAL = { INVITED: 'Invitada, todavía no entró', ACTIVE: 'Con acceso', INACTIVE: 'Sin acceso' } as const

/** T-0064: quién de la empresa entra a su portal de riesgos. */
async function AccesoDeLaEmpresa({ principal, partyId }: { readonly principal: Principal; readonly partyId: string }) {
  const { administro, usuarios } = await consultar(accesosDeEmpresa(principal, partyId))
  const vigentes = usuarios.filter((u) => u.status !== 'INACTIVE')
  return (
    <section className="acceso-portal" aria-labelledby="titulo-portal">
      <h3 id="titulo-portal">Portal de la empresa</h3>
      <p className="meta">
        Quien tenga acceso ve, con su cuenta de Google, los riesgos, el plan y los seguros de esta empresa (no las listas
        internas), y comenta cada ítem. Los comentarios del equipo le llegan sólo si se marcan «Para la empresa».
      </p>
      {vigentes.length === 0 ? (
        <p className="meta">Nadie de la empresa tiene acceso todavía.</p>
      ) : (
        <ul className="lista">
          {vigentes.map((u) => (
            <li key={u.id} className="fila">
              <span>
                {u.name ?? u.email} {u.name === null ? null : <span className="meta">{u.email}</span>} · <span className="meta">{ESTADO_EN_EL_PORTAL[u.status]}</span>
              </span>
              {administro ? <QuitarDelPortal parte={partyId} usuario={u.id} email={u.email} /> : null}
            </li>
          ))}
        </ul>
      )}
      {administro ? <InvitarAlPortal parte={partyId} /> : <p className="meta">Para dar acceso a alguien de la empresa, pedíselo a un administrador.</p>}
    </section>
  )
}

const NOMBRE_DE_ALERTA: Readonly<Record<TipoDeAlerta, string>> = {
  consulta: 'Comentario de la empresa sin responder',
  vencida: 'Acción vencida',
  brecha: 'Brecha de cobertura comprobada',
  sin_decision: 'Riesgo crítico o alto sin decisión',
  por_verificar: 'Acción ejecutada, falta verificar',
  sin_valorar: 'Riesgo sin valorar',
}

function Alertas({ avisos, enlace }: { readonly avisos: readonly Alerta[]; readonly enlace: (s: Subseccion, item?: string) => string }) {
  if (avisos.length === 0) return <p className="aviso-ok">Nada vencido ni pendiente de decisión.</p>
  const visibles = avisos.slice(0, 6)
  return (
    <section className="alertas" aria-label="Alertas">
      <h3>
        Para atender <span className="meta">{avisos.length}</span>
      </h3>
      <ul className="alertas__lista">
        {visibles.map((a) => (
          <li key={`${a.tipo}-${a.itemId}`} className={`alerta alerta--${a.tipo}`}>
            <span className="alerta__tipo">{NOMBRE_DE_ALERTA[a.tipo]}</span>
            <Link href={enlace(a.lista, a.itemId)} scroll={false}>{a.codigo}</Link> {a.texto}
          </li>
        ))}
      </ul>
      {avisos.length > visibles.length ? (
        <details className="alertas__mas">
          <summary>Ver {avisos.length - visibles.length} más</summary>
          <ul className="alertas__lista">
            {avisos.slice(visibles.length).map((a) => (
              <li key={`${a.tipo}-${a.itemId}`} className={`alerta alerta--${a.tipo}`}>
                <span className="alerta__tipo">{NOMBRE_DE_ALERTA[a.tipo]}</span>
                <Link href={enlace(a.lista, a.itemId)} scroll={false}>
                  {a.codigo}
                </Link>{' '}
                {a.texto}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  )
}

const CLASE_DE_ESTADO: Readonly<Record<string, string>> = {
  Cubierto: 'si',
  'Cubierto con límite': 'parcial',
  'No cubierto': 'no',
  'Sin póliza': 'no',
}

function Cubierto({
  partyId,
  items,
  pregunta,
  enlace,
}: {
  readonly partyId: string
  readonly items: readonly RiskItem[]
  readonly pregunta: string
  readonly enlace: (s: Subseccion, item?: string) => string
}) {
  const hay = palabrasDe(pregunta).length > 0
  const escribio = pregunta.trim() !== ''
  const resultado = hay ? buscarCobertura(items, pregunta) : []
  return (
    <>
      <form method="get" action={`/parte/${partyId}#cubierto`} className="cubierto__form" role="search">
        <input type="hidden" name="seccion" value="riesgos" />
        <input type="hidden" name="lista" value="polizas" />
        <input type="search" name="cubierto" defaultValue={pregunta} placeholder="Ej.: se inunda el depósito" aria-label="¿Estoy cubierto si…?" />
        <button className="boton boton--chico" type="submit">
          Buscar
        </button>
      </form>
      {!hay ? (
        <p className="meta">
          {escribio ? 'Escribí una palabra más específica (por ejemplo «incendio», «robo» o «inundación»).' : 'Busca en las coberturas cargadas qué dicen sobre lo que pasó. No reemplaza leer la póliza.'}
        </p>
      ) : resultado.length === 0 ? (
        <p className="meta">Ninguna cobertura cargada lo menciona. Conviene revisarlo con la póliza o la aseguradora.</p>
      ) : (
        <ul className="lista lista--riesgos">
          {resultado.map(({ item: t, enCobertura, enExclusiones }) => (
            <li key={t.id}>
              <Link href={enlace('transferencia', t.id)} scroll={false}>{t.code}</Link> {t.fields.cobertura ?? t.fields.poliza ?? ''}
              <p className="meta">
                <span className={`estado-cobertura estado-cobertura--${CLASE_DE_ESTADO[t.fields.estado ?? ''] ?? 'neutro'}`}>
                  {t.fields.estado ?? 'Sin estado'}
                </span>
                {enCobertura > 0 ? ' · Lo menciona en lo que cubre' : null}
                {enExclusiones > 0 ? <span className="pendiente"> · Lo menciona en exclusiones, límites o cargas</span> : null}
                {t.fields.limite === undefined ? '' : ` · Límite: ${t.fields.limite.slice(0, 80)}`}
              </p>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
