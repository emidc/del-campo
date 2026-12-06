// El Resumen de la sección Riesgos de la ficha: tres cifras, la evolución de la exposición, los
// riesgos por banda al cargar y hoy, lo que hay que atender, el avance del plan y los riesgos
// principales. Todo en la escala azul de las bandas: sin rojos.

import type { RiskItem, RiskVersion } from '@del-campo/api'
import Link from 'next/link'

import { fecha } from '@/lib/formato'

import type { CambioDeRiesgo, Evolucion } from './evolucion'
import { evolucionDeExposicion } from './evolucion'
import type { PuntoDelGrafico } from './GraficoDeExposicion'
import { GraficoDeExposicion } from './GraficoDeExposicion'
import { IconoCatastrofico, MarcaDeBanda, direccionDeRiesgos } from './MapaDeRiesgos'
import type { Alerta, Banda, Subseccion, TipoDeAlerta } from './riesgos'
import { BANDAS, BANDAS_CON_SIN_VALORAR, NOMBRE_DE_BANDA, SIN_FILTROS, alertas, banda, esCatastrofico, estaAbierta, estaVencida, resumirRiesgos } from './riesgos'

const cantidad = (n: number, uno: string, varios: string): string => `${String(n)} ${n === 1 ? uno : varios}`

const corto = (texto: string | undefined, largo: number): string => {
  const t = (texto ?? '').trim()
  return t.length > largo ? `${t.slice(0, largo - 1)}…` : t
}

/** 17/11 en vez de 17/11/2026, para los rótulos chicos. */
const diaCorto = (dia: string): string => fecha(dia).slice(0, 5)

const RANGO: Readonly<Record<Banda, string>> = {
  ...Object.fromEntries(BANDAS.map((b) => [b.clave, b.rango])),
  sin_valorar: 'falta P, I o V',
} as Record<Banda, string>

/** Una línea del globo del gráfico: «R01 Incendio en la nave · 60 → 45». */
const textoDeCambio = (c: CambioDeRiesgo, item: RiskItem | undefined): string => {
  const nombre = `${item?.code ?? '—'} ${corto(item?.fields.riesgo, 38)}`.trim()
  const valor = (p: number | null) => (p === null ? 'sin valorar' : String(p))
  if (c.tipo === 'nuevo') return `${nombre} · nuevo, ${valor(c.despues)}`
  if (c.tipo === 'baja') return `${nombre} · dado de baja${c.antes === null ? '' : ` (−${String(c.antes)})`}`
  return `${nombre} · ${valor(c.antes)} → ${valor(c.despues)}`
}

export function ResumenDeRiesgos({
  partyId,
  items,
  historial,
  hoy,
  enlace,
}: {
  readonly partyId: string
  readonly items: readonly RiskItem[]
  readonly historial: readonly RiskVersion[]
  /** AAAA-MM-DD en Argentina. */
  readonly hoy: string
  readonly enlace: (s: Subseccion, item?: string) => string
}) {
  const riesgos = items.filter((i) => i.list === 'RIESGO' && !i.retired)
  if (riesgos.length === 0)
    return (
      <p className="meta">
        Todavía no hay riesgos cargados para esta empresa. <Link href={enlace('riesgos')}>Cargar el primero</Link>
      </p>
    )
  const r = resumirRiesgos(items, hoy)
  const evolucion = evolucionDeExposicion(historial, hoy)
  const porId = new Map(items.map((i) => [i.id, i]))
  return (
    <div className="resumen-riesgos">
      <Cifras riesgos={riesgos} r={r} evolucion={evolucion} />
      {evolucion.hayCambios && evolucion.base !== null ? (
        <div className="resumen-riesgos__graficos">
          <section className="panel-resumen" aria-labelledby="titulo-evolucion">
            <p className="antetitulo" id="titulo-evolucion">
              Evolución de la exposición
            </p>
            <GraficoDeExposicion
              base={{ dia: evolucion.base.dia, exposicion: evolucion.base.exposicion }}
              puntos={evolucion.puntos.map(
                (p): PuntoDelGrafico => ({ dia: p.dia, exposicion: p.exposicion, cambios: p.cambios.map((c) => textoDeCambio(c, porId.get(c.itemId))) }),
              )}
            />
            <CambiosPorDia evolucion={evolucion} porId={porId} />
          </section>
          <section className="panel-resumen" aria-labelledby="titulo-bandas">
            <p className="antetitulo" id="titulo-bandas">
              Riesgos por banda
            </p>
            <div className="barras-bandas">
              <BarraDeBandas rotulo={`Carga ${diaCorto(evolucion.base.dia)}`} porBanda={evolucion.base.porBanda} escala={Math.max(total(evolucion.base.porBanda), riesgos.length)} />
              <BarraDeBandas rotulo="Hoy" porBanda={r.porBanda} escala={Math.max(total(evolucion.base.porBanda), riesgos.length)} />
            </div>
            <LeyendaDeBandas partyId={partyId} porBanda={r.porBanda} antes={evolucion.base.porBanda} />
            <Catastroficos n={r.catastroficos} />
          </section>
        </div>
      ) : (
        <section className="panel-resumen panel-resumen--hoy" aria-labelledby="titulo-hoy">
          <p className="antetitulo" id="titulo-hoy">
            Cómo está hoy
          </p>
          <BarraDeBandas rotulo="Riesgos por banda" porBanda={r.porBanda} escala={riesgos.length} oculto />
          <LeyendaDeBandas partyId={partyId} porBanda={r.porBanda} antes={null} enFila />
          <p className="meta">
            <Catastroficos n={r.catastroficos} enLinea />
            {evolucion.base === null
              ? null
              : ` Línea de base: ${String(evolucion.base.exposicion)} al ${fecha(evolucion.base.dia)}. La evolución aparece con el primer cambio: cada riesgo que se mitiga, se transfiere o se da de baja la hace bajar.`}
          </p>
        </section>
      )}
      <div className="grid-2 grid-2--par">
        <ParaAtender avisos={alertas(items, hoy)} enlace={enlace} />
        <AvanceDelPlan items={items} r={r} hoy={hoy} enlace={enlace} />
      </div>
      <Principales partyId={partyId} riesgos={riesgos} evolucion={evolucion} />
    </div>
  )
}

const total = (porBanda: Readonly<Record<Banda, number>>): number => BANDAS_CON_SIN_VALORAR.reduce((s, b) => s + porBanda[b], 0)

function Cifras({ riesgos, r, evolucion }: { readonly riesgos: readonly RiskItem[]; readonly r: ReturnType<typeof resumirRiesgos>; readonly evolucion: Evolucion }) {
  const exposicion = riesgos.reduce((suma, i) => suma + (i.score ?? 0), 0)
  const base = evolucion.hayCambios ? evolucion.base : null
  const variacion = base === null || base.exposicion === 0 ? null : Math.round(((exposicion - base.exposicion) / base.exposicion) * 100)
  const nuevos = base === null ? 0 : riesgos.filter((i) => !evolucion.puntajesEnBase.has(i.id)).length
  const graves = r.porBanda.critico + r.porBanda.alto
  const gravesAntes = base === null ? null : base.porBanda.critico + base.porBanda.alto
  const enPlan = r.acciones.pendientes + r.acciones.enCurso + r.acciones.porVerificar + r.acciones.verificadas
  return (
    <div className="cifras-riesgos">
      <section className="cifra" aria-labelledby="cifra-exposicion">
        <h3 id="cifra-exposicion">Exposición</h3>
        <p className="cifra__valor">{exposicion}</p>
        {base === null || variacion === null ? (
          <p className="cifra__detalle">{evolucion.base === null ? 'Suma de P × I × V de los riesgos vigentes' : `Primera medición · ${fecha(evolucion.base.dia)}`}</p>
        ) : variacion < 0 ? (
          <p className="cifra__detalle cifra__detalle--mejora">
            ↓ {-variacion} % desde la carga ({diaCorto(base.dia)})
          </p>
        ) : (
          <p className="cifra__detalle">
            {variacion === 0 ? 'Igual que en la carga' : `↑ ${String(variacion)} % desde la carga`} ({diaCorto(base.dia)})
            {nuevos > 0 ? ` · incluye ${cantidad(nuevos, 'riesgo nuevo', 'riesgos nuevos')}` : ''}
          </p>
        )}
      </section>
      <section className="cifra" aria-labelledby="cifra-graves">
        <h3 id="cifra-graves">Altos o críticos</h3>
        <p className="cifra__valor">
          {graves} <span className="cifra__de">de {riesgos.length}</span>
        </p>
        <p className="cifra__detalle">
          {cantidad(r.porBanda.critico, 'crítico', 'críticos')} · {cantidad(r.porBanda.alto, 'alto', 'altos')}
          {gravesAntes === null || gravesAntes === graves ? '' : ` · ${String(Math.abs(gravesAntes - graves))} ${gravesAntes > graves ? 'menos' : 'más'} que al cargar`}
        </p>
      </section>
      <section className="cifra" aria-labelledby="cifra-plan">
        <h3 id="cifra-plan">Plan</h3>
        {enPlan === 0 ? (
          <>
            <p className="cifra__valor">—</p>
            <p className="cifra__detalle">Sin acciones cargadas</p>
          </>
        ) : (
          <>
            <p className="cifra__valor">
              {r.acciones.verificadas} <span className="cifra__de">de {enPlan} verificadas</span>
            </p>
            <p className={r.acciones.vencidas === 0 ? 'cifra__detalle' : 'cifra__detalle cifra__detalle--alerta'}>
              {r.acciones.vencidas === 0 ? (
                'Ninguna vencida'
              ) : (
                <>
                  <IconoReloj /> {cantidad(r.acciones.vencidas, 'vencida', 'vencidas')}
                </>
              )}
            </p>
          </>
        )}
      </section>
    </div>
  )
}

function IconoReloj() {
  return (
    <svg className="icono-reloj" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path d="M8 4.6V8l2.4 1.6" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function Catastroficos({ n, enLinea = false }: { readonly n: number; readonly enLinea?: boolean }) {
  if (n === 0) return enLinea ? <>Ningún riesgo con impacto 5.</> : <p className="meta">Ningún riesgo con impacto 5.</p>
  const texto = (
    <>
      <IconoCatastrofico /> {n} con impacto 5 (consecuencia catastrófica).
    </>
  )
  return enLinea ? texto : <p className="meta">{texto}</p>
}

/** Una barra apilada por banda, de crítico a sin valorar; `escala` es la cantidad que ocupa todo el ancho. */
function BarraDeBandas({
  rotulo,
  porBanda,
  escala,
  oculto = false,
}: {
  readonly rotulo: string
  readonly porBanda: Readonly<Record<Banda, number>>
  readonly escala: number
  /** El rótulo sólo para lectores de pantalla. */
  readonly oculto?: boolean
}) {
  const n = total(porBanda)
  const descripcion = BANDAS_CON_SIN_VALORAR.filter((b) => porBanda[b] > 0)
    .map((b) => `${String(porBanda[b])} ${NOMBRE_DE_BANDA[b].toLowerCase()}`)
    .join(', ')
  return (
    <div className="barra-bandas">
      <span className={oculto ? 'solo-lectores' : 'barra-bandas__rotulo'}>{rotulo}</span>
      <span className="barra-bandas__pista" role="img" aria-label={`${rotulo}: ${descripcion}`}>
        <span className="barra-bandas__relleno" style={{ width: `${String((n / Math.max(escala, 1)) * 100)}%` }}>
          {BANDAS_CON_SIN_VALORAR.filter((b) => porBanda[b] > 0).map((b) => (
            <span key={b} className={`barra-bandas__tramo banda--${b}`} style={{ flexGrow: porBanda[b] }} />
          ))}
        </span>
      </span>
    </div>
  )
}

function LeyendaDeBandas({
  partyId,
  porBanda,
  antes,
  enFila = false,
}: {
  readonly partyId: string
  readonly porBanda: Readonly<Record<Banda, number>>
  readonly antes: Readonly<Record<Banda, number>> | null
  readonly enFila?: boolean
}) {
  return (
    <ul className={enFila ? 'leyenda-resumen leyenda-resumen--fila' : 'leyenda-resumen'}>
      {BANDAS_CON_SIN_VALORAR.filter((b) => b !== 'sin_valorar' || porBanda[b] > 0 || (antes?.[b] ?? 0) > 0).map((b) => {
        const diferencia = antes === null ? 0 : porBanda[b] - antes[b]
        const contenido = (
          <>
            <i className={`leyenda-resumen__muestra banda--${b}`} aria-hidden="true" />
            <span className="leyenda-resumen__nombre">{NOMBRE_DE_BANDA[b]}</span>
            {enFila ? null : <span className="leyenda-resumen__rango">{RANGO[b]}</span>}
            <span className="leyenda-resumen__cuenta">{porBanda[b]}</span>
            {antes === null ? null : (
              <span className="leyenda-resumen__diferencia" title="Frente a la carga">
                {diferencia === 0 ? '' : diferencia > 0 ? `+${String(diferencia)}` : `−${String(-diferencia)}`}
              </span>
            )}
          </>
        )
        return (
          <li key={b}>
            {porBanda[b] === 0 ? (
              <span className="leyenda-resumen__fila leyenda-resumen__fila--vacia">{contenido}</span>
            ) : (
              <Link className="leyenda-resumen__fila" href={direccionDeRiesgos(partyId, { ...SIN_FILTROS, banda: b })}>
                {contenido}
              </Link>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** La versión en tabla del gráfico: cada día con cambios y qué cambió. */
function CambiosPorDia({ evolucion, porId }: { readonly evolucion: Evolucion; readonly porId: ReadonlyMap<string, RiskItem> }) {
  const dias = evolucion.puntos.filter((p, n) => n > 0 && p.cambios.length > 0).reverse()
  return (
    <details className="cambios-por-dia">
      <summary>Ver cambios por día</summary>
      <table>
        <thead>
          <tr>
            <th scope="col">Día</th>
            <th scope="col">Exposición</th>
            <th scope="col">Qué cambió</th>
          </tr>
        </thead>
        <tbody>
          {dias.map((p) => (
            <tr key={p.dia}>
              <td>{fecha(p.dia)}</td>
              <td>{p.exposicion}</td>
              <td>
                {p.cambios.map((c) => (
                  <span key={c.itemId} className="cambios-por-dia__cambio">
                    {textoDeCambio(c, porId.get(c.itemId))}
                  </span>
                ))}
              </td>
            </tr>
          ))}
          {evolucion.base === null ? null : (
            <tr>
              <td>{fecha(evolucion.base.dia)}</td>
              <td>{evolucion.base.exposicion}</td>
              <td className="meta">Carga ({cantidad(total(evolucion.base.porBanda), 'riesgo', 'riesgos')})</td>
            </tr>
          )}
        </tbody>
      </table>
    </details>
  )
}

/** Cómo se nombra cada tipo de alerta, en singular y plural. */
const ALERTA: Readonly<Record<TipoDeAlerta, readonly [string, string]>> = {
  consulta: ['comentario de la empresa sin responder', 'comentarios de la empresa sin responder'],
  vencida: ['acción vencida', 'acciones vencidas'],
  brecha: ['brecha de cobertura comprobada', 'brechas de cobertura comprobadas'],
  sin_decision: ['riesgo crítico o alto sin decisión', 'riesgos críticos o altos sin decisión'],
  por_verificar: ['acción ejecutada por verificar', 'acciones ejecutadas por verificar'],
  sin_valorar: ['riesgo sin valorar', 'riesgos sin valorar'],
}

function ParaAtender({ avisos, enlace }: { readonly avisos: readonly Alerta[]; readonly enlace: (s: Subseccion, item?: string) => string }) {
  // Los tipos en el orden en que llegan, que ya es el de urgencia.
  const tipos = [...new Set(avisos.map((a) => a.tipo))]
  return (
    <section className="panel-resumen" aria-labelledby="titulo-atender">
      <h3 id="titulo-atender">Para atender</h3>
      {tipos.length === 0 ? (
        <p className="meta">Nada vencido ni pendiente de decisión.</p>
      ) : (
        <ul className="para-atender">
          {tipos.map((t) => {
            const delTipo = avisos.filter((a) => a.tipo === t)
            const [uno, varios] = ALERTA[t]
            return (
              <li key={t}>
                <details>
                  <summary className={t === 'vencida' ? 'para-atender__tipo para-atender__tipo--vencida' : 'para-atender__tipo'}>
                    {t === 'vencida' ? <IconoReloj /> : null}
                    <strong>{delTipo.length}</strong> {delTipo.length === 1 ? uno : varios}
                  </summary>
                  <ul className="para-atender__items">
                    {delTipo.map((a) => (
                      <li key={a.itemId}>
                        <Link href={enlace(a.lista, a.itemId)} scroll={false}>
                          {a.codigo}
                        </Link>{' '}
                        {corto(a.texto, 90)}
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function AvanceDelPlan({
  items,
  r,
  hoy,
  enlace,
}: {
  readonly items: readonly RiskItem[]
  readonly r: ReturnType<typeof resumirRiesgos>
  readonly hoy: string
  readonly enlace: (s: Subseccion, item?: string) => string
}) {
  const a = r.acciones
  const enPlan = a.pendientes + a.enCurso + a.porVerificar + a.verificadas
  const proximas = items
    .filter((i) => i.list === 'ACCION' && !i.retired && estaAbierta(i.fields) && !estaVencida(i.fields, hoy) && /^\d{4}-\d{2}-\d{2}$/.test(i.fields.fecha_objetivo ?? ''))
    .sort((x, y) => (x.fields.fecha_objetivo ?? '').localeCompare(y.fields.fecha_objetivo ?? ''))
    .slice(0, 3)
  const partes = [
    [a.verificadas, 'verificada', 'verificadas'],
    [a.porVerificar, 'por verificar', 'por verificar'],
    [a.enCurso, 'en curso', 'en curso'],
    [a.pendientes, 'pendiente', 'pendientes'],
    [a.descartadas, 'descartada', 'descartadas'],
  ] as const
  return (
    <section className="panel-resumen" aria-labelledby="titulo-plan">
      <h3 id="titulo-plan">Avance del plan</h3>
      {enPlan === 0 && a.descartadas === 0 ? (
        <p className="meta">
          Todavía no hay acciones en el plan. <Link href={enlace('acciones')}>Ir al plan</Link>
        </p>
      ) : (
        <>
          <div className="medidor" role="meter" aria-valuemin={0} aria-valuemax={enPlan} aria-valuenow={a.verificadas} aria-label="Acciones verificadas">
            <span style={{ width: `${String(enPlan === 0 ? 0 : (a.verificadas / enPlan) * 100)}%` }} />
          </div>
          <p className="meta">
            {partes
              .filter(([n]) => n > 0)
              .map(([n, uno, varios]) => cantidad(n, uno, varios))
              .join(' · ')}
          </p>
          <h4 className="plan-proximas__titulo">Próximas</h4>
          {proximas.length === 0 ? (
            <p className="meta">Ninguna acción abierta tiene fecha objetivo por delante.</p>
          ) : (
            <ul className="plan-proximas">
              {proximas.map((p) => (
                <li key={p.id}>
                  <Link href={enlace('acciones', p.id)} scroll={false}>
                    {p.code}
                  </Link>{' '}
                  {corto(p.fields.accion, 80)}
                  <span className="meta">
                    {' '}
                    · {fecha(p.fields.fecha_objetivo)}
                    {p.fields.a_cargo_de === undefined ? '' : ` · ${p.fields.a_cargo_de}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  )
}

function Principales({ partyId, riesgos, evolucion }: { readonly partyId: string; readonly riesgos: readonly RiskItem[]; readonly evolucion: Evolucion }) {
  const principales = [...riesgos]
    .filter((i) => i.score !== null)
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
    .slice(0, 5)
  if (principales.length === 0) return null
  return (
    <section className="panel-resumen principales" aria-labelledby="titulo-principales">
      <h3 id="titulo-principales">Riesgos principales</h3>
      <table className="tabla-principales">
        <thead>
          <tr>
            <th scope="col">Código</th>
            <th scope="col">Riesgo</th>
            <th scope="col">Banda</th>
            <th scope="col" className="tabla-principales__numero">
              Puntaje
            </th>
            <th scope="col">Tratamiento</th>
          </tr>
        </thead>
        <tbody>
          {principales.map((i) => {
            const antes = evolucion.hayCambios ? evolucion.puntajesEnBase.get(i.id) : undefined
            return (
              <tr key={i.id}>
                <td>
                  <Link href={direccionDeRiesgos(partyId, SIN_FILTROS, i.id)}>{i.code}</Link>
                </td>
                <td>{i.fields.riesgo ?? '—'}</td>
                <td className="sin-corte">
                  <MarcaDeBanda b={banda(i.score)} />
                  {esCatastrofico(i.fields) ? <IconoCatastrofico /> : null}
                </td>
                <td className="tabla-principales__numero">
                  <strong>{i.score}</strong>
                  {antes === undefined || antes === null || antes === i.score ? null : <span className="meta"> (antes {antes})</span>}
                </td>
                <td className={i.fields.tratamiento === undefined || i.fields.tratamiento === 'Sin decidir' ? 'meta' : undefined}>{i.fields.tratamiento ?? 'Sin decidir'}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </section>
  )
}
