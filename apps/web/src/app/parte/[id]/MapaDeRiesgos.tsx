// La cabecera de la lista Riesgos: el mapa de calor con su leyenda por banda, la barra de filtros
// y las marcas de banda e impacto catastrófico. Todo filtra por la dirección, así un filtro se
// puede compartir.

import type { RiskItem } from '@del-campo/api'
import Link from 'next/link'

import { Filtro } from '@/app/renovaciones/Filtro'

import type { Banda, FiltrosDeRiesgos } from './riesgos'
import { BANDAS, BANDAS_CON_SIN_VALORAR, NOMBRE_DE_BANDA, SIN_TRATAMIENTO, TRAMOS_PV, banda, bandaMasGrave, celdaDe } from './riesgos'

/** La dirección de la lista Riesgos con estos filtros (y, si se pide, un ítem abierto). */
export const direccionDeRiesgos = (partyId: string, f: FiltrosDeRiesgos, item?: string): string => {
  const p = new URLSearchParams({ seccion: 'riesgos', lista: 'riesgos' })
  if (f.banda !== null) p.set('banda', f.banda)
  if (f.tratamiento !== null) p.set('tratamiento', f.tratamiento)
  if (f.celda !== null) p.set('celda', f.celda)
  if (f.buscar !== '') p.set('q', f.buscar)
  if (item !== undefined) p.set('item', item)
  return `/parte/${partyId}?${p.toString()}`
}

export function IconoCatastrofico() {
  return (
    <svg className="icono-catastrofico" viewBox="0 0 16 16" role="img" aria-label="Consecuencia catastrófica (impacto 5)">
      <title>Consecuencia catastrófica (impacto 5)</title>
      <path d="M8 1.6 15 14H1L8 1.6Z" fill="currentColor" opacity=".14" />
      <path d="M8 1.6 15 14H1L8 1.6Z" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M8 6v3.6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="8" cy="11.7" r=".95" fill="currentColor" />
    </svg>
  )
}

export function MarcaDeBanda({ b }: { readonly b: Banda }) {
  return <span className={`banda banda--${b}`}>{NOMBRE_DE_BANDA[b]}</span>
}

/** «9 riesgos · 5 críticos · 4 altos»: lo que hay en una celda, de la banda más grave a la menos. */
const desglose = (bandas: readonly Banda[]): string => {
  const partes = BANDAS.map((b) => [b.nombre.toLowerCase(), bandas.filter((x) => x === b.clave).length] as const).filter(([, n]) => n > 0)
  const total = `${String(bandas.length)} ${bandas.length === 1 ? 'riesgo' : 'riesgos'}`
  if (partes.length < 2) return `${total}, ${bandas.length === 1 ? (partes[0]?.[0] ?? '') : `${partes[0]?.[0] ?? ''}s`}`
  return `${total}: ${partes.map(([nombre, n]) => `${String(n)} ${n === 1 ? nombre : `${nombre}s`}`).join(', ')}`
}

const RANGO_DE_BANDA: Readonly<Record<Banda, string>> = {
  critico: '45 o más',
  alto: '30 a 44',
  medio: '15 a 29',
  bajo: 'menos de 15',
  sin_valorar: 'falta P, I o V',
}

/**
 * El mapa de calor (impacto por tramo de probabilidad × vulnerabilidad) y, al lado, la leyenda
 * por banda con las cantidades, que también filtra. Sólo se pintan las celdas con riesgos, con
 * la banda más grave de los que tienen; siempre cuentan todos los riesgos, no los filtrados.
 */
export function MapaDeCalor({ riesgos, f, partyId }: { readonly riesgos: readonly RiskItem[]; readonly f: FiltrosDeRiesgos; readonly partyId: string }) {
  const porCelda = new Map<string, Banda[]>()
  for (const r of riesgos) {
    const c = celdaDe(r.fields)
    if (c !== null) porCelda.set(c, [...(porCelda.get(c) ?? []), banda(r.score)])
  }
  const valorados = [...porCelda.values()].reduce((s, l) => s + l.length, 0)
  const sinValorar = riesgos.length - valorados
  const impactos = [5, 4, 3, 2, 1]
  return (
    <div className="mapa-y-bandas">
      <div className="mapa-y-bandas__fila">
        {valorados === 0 ? (
          <p className="meta mapa-calor__vacio">Ningún riesgo tiene probabilidad, impacto y vulnerabilidad cargados: el mapa aparece con el primero valorado.</p>
        ) : (
          <div className="mapa-calor">
            <p className="mapa-calor__eje-y" aria-hidden="true">
              Impacto ↑
            </p>
            <table className="mapa-calor__tabla">
              <caption className="solo-lectores">
                Mapa de calor: cantidad de riesgos por impacto (filas) y por probabilidad × vulnerabilidad (columnas). Cada celda con riesgos filtra la lista.
              </caption>
              <thead>
                <tr>
                  <td />
                  {TRAMOS_PV.map(([desde, hasta]) => (
                    <th key={desde} scope="col" aria-label={`Probabilidad × vulnerabilidad de ${String(desde)} a ${String(hasta)}`}>
                      {desde}–{hasta}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {impactos.map((i) => (
                  <tr key={i}>
                    <th scope="row" aria-label={`Impacto ${String(i)}`}>
                      {i === 5 ? <IconoCatastrofico /> : null}
                      {i}
                    </th>
                    {TRAMOS_PV.map(([desde, hasta], t) => {
                      const clave = `${String(i)}-${String(t)}`
                      const bandas = porCelda.get(clave) ?? []
                      const elegida = f.celda === clave
                      if (bandas.length === 0)
                        return (
                          <td key={t}>
                            <span className="mapa-calor__celda mapa-calor__celda--vacia">
                              <span className="solo-lectores">Sin riesgos</span>
                            </span>
                          </td>
                        )
                      const texto = desglose(bandas)
                      return (
                        <td key={t}>
                          <Link
                            className={`mapa-calor__celda banda--${bandaMasGrave(bandas)}${elegida ? ' mapa-calor__celda--elegida' : ''}${t >= 3 ? ' mapa-calor__celda--globo-izquierda' : ''}`}
                            aria-label={`Impacto ${String(i)}, probabilidad × vulnerabilidad de ${String(desde)} a ${String(hasta)}: ${texto}. ${elegida ? 'Quitar el filtro' : 'Filtrar la lista'}.`}
                            aria-current={elegida ? 'true' : undefined}
                            data-desglose={texto}
                            href={direccionDeRiesgos(partyId, { ...f, celda: elegida ? null : clave })}
                            scroll={false}
                          >
                            {bandas.length}
                          </Link>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mapa-calor__eje-x" aria-hidden="true">
              Probabilidad × vulnerabilidad →
            </p>
          </div>
        )}
        <LeyendaDeBandas riesgos={riesgos} f={f} partyId={partyId} />
      </div>
      {sinValorar > 0 && valorados > 0 ? (
        <p className="meta">
          <Link href={direccionDeRiesgos(partyId, { ...f, banda: 'sin_valorar' })} scroll={false}>
            {sinValorar} sin valorar
          </Link>{' '}
          no {sinValorar === 1 ? 'aparece' : 'aparecen'} en el mapa.
        </p>
      ) : null}
    </div>
  )
}

/** La leyenda del mapa: una fila por banda con su cantidad; tocarla filtra la lista por esa banda. */
function LeyendaDeBandas({ riesgos, f, partyId }: { readonly riesgos: readonly RiskItem[]; readonly f: FiltrosDeRiesgos; readonly partyId: string }) {
  const catastroficos = riesgos.filter((r) => r.fields.impacto === '5').length
  return (
    <nav className="leyenda-bandas" aria-labelledby="titulo-por-banda">
      <p className="antetitulo" id="titulo-por-banda">
        Por banda
      </p>
      <ul>
        {BANDAS_CON_SIN_VALORAR.map((b) => {
          const n = riesgos.filter((r) => banda(r.score) === b).length
          const activa = f.banda === b
          const contenido = (
            <>
              <i className={`leyenda-bandas__muestra banda--${b}`} aria-hidden="true" />
              <span className="leyenda-bandas__nombre">{NOMBRE_DE_BANDA[b]}</span>
              <span className="leyenda-bandas__rango">{RANGO_DE_BANDA[b]}</span>
              <span className="leyenda-bandas__cuenta">{n}</span>
              {activa ? (
                <span className="leyenda-bandas__quitar" aria-hidden="true">
                  ✕
                </span>
              ) : null}
            </>
          )
          return (
            <li key={b}>
              {n === 0 && !activa ? (
                <span className="leyenda-bandas__fila leyenda-bandas__fila--vacia">{contenido}</span>
              ) : (
                <Link
                  className={activa ? 'leyenda-bandas__fila leyenda-bandas__fila--activa' : 'leyenda-bandas__fila'}
                  href={direccionDeRiesgos(partyId, { ...f, banda: activa ? null : b })}
                  aria-current={activa ? 'true' : undefined}
                  aria-label={`${NOMBRE_DE_BANDA[b]}, ${RANGO_DE_BANDA[b]}: ${String(n)} ${n === 1 ? 'riesgo' : 'riesgos'}. ${activa ? 'Quitar el filtro' : 'Filtrar la lista'}.`}
                  scroll={false}
                >
                  {contenido}
                </Link>
              )}
            </li>
          )
        })}
      </ul>
      {catastroficos === 0 ? null : (
        <p className="meta">
          <IconoCatastrofico /> {catastroficos} con impacto 5
        </p>
      )}
    </nav>
  )
}

export function FiltrosDeLaLista({
  riesgos,
  f,
  partyId,
  tratamientos,
  mostrados,
}: {
  readonly riesgos: readonly RiskItem[]
  readonly f: FiltrosDeRiesgos
  readonly partyId: string
  readonly tratamientos: readonly string[]
  readonly mostrados: number
}) {
  // Las opciones de la columna más los valores viejos que haya en los datos; «Sin cargar» sólo si
  // hay riesgos sin tratamiento, así las cantidades suman el total.
  const enDatos = riesgos.map((r) => r.fields.tratamiento ?? SIN_TRATAMIENTO)
  const opcionesTratamiento = [...new Set([...tratamientos, ...enDatos.filter((t) => t !== SIN_TRATAMIENTO)]), ...(enDatos.includes(SIN_TRATAMIENTO) ? [SIN_TRATAMIENTO] : [])]
  const hayFiltros = f.banda !== null || f.tratamiento !== null || f.celda !== null || f.buscar !== ''
  return (
    <div className="filtros filtros--riesgos" id="lista-riesgos">
      <form method="get" action={`/parte/${partyId}#lista-riesgos`} className="filtros__buscar" role="search">
        <input type="hidden" name="seccion" value="riesgos" />
        <input type="hidden" name="lista" value="riesgos" />
        {f.banda === null ? null : <input type="hidden" name="banda" value={f.banda} />}
        {f.tratamiento === null ? null : <input type="hidden" name="tratamiento" value={f.tratamiento} />}
        {f.celda === null ? null : <input type="hidden" name="celda" value={f.celda} />}
        <input type="search" name="q" defaultValue={f.buscar} placeholder="Buscar por nombre del riesgo" aria-label="Buscar por nombre del riesgo" />
      </form>
      <Filtro
        etiqueta="Tratamiento"
        limpiar={direccionDeRiesgos(partyId, { ...f, tratamiento: null })}
        opciones={opcionesTratamiento.map((t) => ({
          valor: t,
          etiqueta: t,
          href: direccionDeRiesgos(partyId, { ...f, tratamiento: t }),
          activa: f.tratamiento === t,
          cuenta: riesgos.filter((r) => (r.fields.tratamiento ?? SIN_TRATAMIENTO) === t).length,
        }))}
      />
      {f.banda === null ? null : (
        <Link className="chip chip--activo" href={direccionDeRiesgos(partyId, { ...f, banda: null })} scroll={false} aria-label="Quitar el filtro de la banda">
          {NOMBRE_DE_BANDA[f.banda]} ✕
        </Link>
      )}
      {f.celda === null ? null : (
        <Link className="chip chip--activo" href={direccionDeRiesgos(partyId, { ...f, celda: null })} scroll={false} aria-label="Quitar el filtro de la celda del mapa">
          Impacto {f.celda.split('-')[0]} · P×V {TRAMOS_PV[Number(f.celda.split('-')[1])]?.join('–')} ✕
        </Link>
      )}
      {hayFiltros ? (
        <Link className="filtros__limpiar" href={direccionDeRiesgos(partyId, { banda: null, tratamiento: null, celda: null, buscar: '' })} scroll={false}>
          Limpiar
        </Link>
      ) : null}
      <span className="meta filtros__cuenta">
        {mostrados} de {riesgos.length} riesgos
      </span>
    </div>
  )
}
