// La cabecera de la lista Riesgos: el mapa de calor, la barra de filtros y las marcas de banda
// e impacto catastrófico. Todo filtra por la dirección, así un filtro se puede compartir.

import type { RiskItem } from '@del-campo/api'
import Link from 'next/link'

import { Filtro } from '@/app/renovaciones/Filtro'

import type { Banda, FiltrosDeRiesgos } from './riesgos'
import { BANDAS, NOMBRE_DE_BANDA, SIN_TRATAMIENTO, TRAMOS_PV, banda, bandaDeCelda, bandaMasGrave, celdaDe } from './riesgos'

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

export function MapaDeCalor({ riesgos, f, partyId }: { readonly riesgos: readonly RiskItem[]; readonly f: FiltrosDeRiesgos; readonly partyId: string }) {
  const porCelda = new Map<string, Banda[]>()
  for (const r of riesgos) {
    const c = celdaDe(r.fields)
    if (c !== null) porCelda.set(c, [...(porCelda.get(c) ?? []), banda(r.score)])
  }
  const impactos = [5, 4, 3, 2, 1]
  return (
    <div className="mapa-calor">
      <div className="mapa-calor__eje-y">Impacto (5 = peor)</div>
      <div className="mapa-calor__grilla" aria-label="Mapa de calor de riesgos">
        {impactos.map((i) => (
          <div key={i} style={{ display: 'contents' }}>
            <div className="mapa-calor__fila">
              {i === 5 ? <IconoCatastrofico /> : null}
              {i}
            </div>
            {TRAMOS_PV.map(([desde, hasta], t) => {
              const clave = `${String(i)}-${String(t)}`
              const bandas = porCelda.get(clave) ?? []
              const n = bandas.length
              const color = n === 0 ? bandaDeCelda(i, t) : bandaMasGrave(bandas)
              const elegida = f.celda === clave
              const clase = `mapa-calor__celda banda--${color}${n === 0 ? ' mapa-calor__celda--vacia' : ''}${elegida ? ' mapa-calor__celda--elegida' : ''}`
              const etiqueta = `Impacto ${String(i)}, probabilidad × vulnerabilidad de ${String(desde)} a ${String(hasta)}: ${n === 0 ? 'sin riesgos' : `${String(n)} ${n === 1 ? 'riesgo' : 'riesgos'}, el más grave ${NOMBRE_DE_BANDA[color].toLowerCase()}`}`
              return n === 0 ? (
                <span key={t} className={clase} aria-label={etiqueta} />
              ) : (
                <Link
                  key={t}
                  className={clase}
                  aria-label={etiqueta}
                  aria-current={elegida ? 'true' : undefined}
                  href={direccionDeRiesgos(partyId, { ...f, celda: elegida ? null : clave })}
                  scroll={false}
                >
                  {n}
                </Link>
              )
            })}
          </div>
        ))}
        <div />
        {TRAMOS_PV.map(([desde, hasta]) => (
          <div key={desde} className="mapa-calor__columna">
            {desde}–{hasta}
          </div>
        ))}
        <div />
        <div className="mapa-calor__eje-x">Probabilidad × vulnerabilidad →</div>
      </div>
      <ul className="mapa-calor__leyenda" aria-label="Bandas">
        {BANDAS.map((b) => (
          <li key={b.clave}>
            <i className={`banda--${b.clave}`} />
            {b.nombre} <span className="meta">{b.rango}</span>
          </li>
        ))}
      </ul>
    </div>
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
  const bandas: Banda[] = [...BANDAS.map((b) => b.clave), 'sin_valorar']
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
        etiqueta="Banda"
        limpiar={direccionDeRiesgos(partyId, { ...f, banda: null })}
        opciones={bandas.map((b) => ({
          valor: b,
          etiqueta: NOMBRE_DE_BANDA[b],
          href: direccionDeRiesgos(partyId, { ...f, banda: b }),
          activa: f.banda === b,
          cuenta: riesgos.filter((r) => banda(r.score) === b).length,
        }))}
      />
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
