'use client'

// El gráfico de la evolución de la exposición del Resumen de riesgos: un escalón por cada día
// con cambios (la exposición se mantiene hasta el cambio siguiente), la línea punteada de la
// carga y, sombreado, cuánto bajó desde ahí. Al pasar el cursor o con las flechas se recorre
// cada día con cambios y el globo dice qué riesgo cambió.

import { useState } from 'react'

import { fecha } from '@/lib/formato'

export interface PuntoDelGrafico {
  /** AAAA-MM-DD. */
  readonly dia: string
  readonly exposicion: number
  /** Una línea por riesgo que cambió ese día, ya escrita. */
  readonly cambios: readonly string[]
}

const dias = (dia: string): number => Date.parse(`${dia}T00:00:00Z`) / 86_400_000

const PASOS = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]

/** Un techo redondo con aire arriba: 1,1 × el máximo, llevado a 1, 1,5, 2, 2,5, 3, 4, 5, 6 u 8 por una potencia de diez. */
export const techoDelEje = (maximo: number): number => {
  if (maximo <= 0) return 10
  const buscado = maximo * 1.1
  const base = 10 ** Math.floor(Math.log10(buscado))
  return (PASOS.map((m) => m * base).find((t) => t >= buscado) ?? 10 * base)
}

const conSigno = (n: number): string => (n > 0 ? `+${String(n)}` : n < 0 ? `−${String(-n)}` : '0')

/** Cuántas líneas de cambios entran en el globo. */
const LINEAS_DEL_GLOBO = 4

export function GraficoDeExposicion({ puntos, base }: { readonly puntos: readonly PuntoDelGrafico[]; readonly base: { readonly dia: string; readonly exposicion: number } }) {
  const [elegido, setElegido] = useState<number | null>(null)
  const [primero] = puntos
  const ultimo = puntos.at(-1)
  if (primero === undefined || ultimo === undefined) return null

  const inicio = dias(primero.dia)
  const largo = Math.max(dias(ultimo.dia) - inicio, 1)
  const techo = techoDelEje(Math.max(base.exposicion, ...puntos.map((p) => p.exposicion)))
  const x = (dia: string) => ((dias(dia) - inicio) / largo) * 100
  const y = (valor: number) => 100 - (valor / techo) * 100
  const escalones = (valores: readonly number[]) =>
    valores.map((v, n) => (n === 0 ? `M${String(x(puntos[0]?.dia ?? primero.dia))} ${String(y(v))}` : `H${String(x(puntos[n]?.dia ?? primero.dia))} V${String(y(v))}`)).join(' ')
  const linea = escalones(puntos.map((p) => p.exposicion))
  // La sombra: entre la línea de la carga y la curva, sólo donde la curva está por debajo.
  const desde = Math.max(0, puntos.findIndex((p) => p.dia === base.dia))
  const tramo = puntos.slice(desde)
  const sombra = `M${String(x(base.dia))} ${String(y(base.exposicion))} ${tramo
    .map((p, n) => `${n === 0 ? '' : `H${String(x(p.dia))} `}V${String(y(Math.min(p.exposicion, base.exposicion)))}`)
    .join(' ')} H100 V${String(y(base.exposicion))} Z`
  // Con la curva apenas debajo de la línea de la carga, el rótulo de hoy la taparía.
  const pegadoALaCarga = y(ultimo.exposicion) - y(base.exposicion) >= 0 && y(ultimo.exposicion) - y(base.exposicion) < 10
  // Los días que se pueden recorrer: los que tuvieron cambios.
  const hitos = puntos.flatMap((p, n) => (p.cambios.length > 0 ? [n] : []))
  const punto = elegido === null ? null : (puntos[elegido] ?? null)
  const anterior = elegido === null || elegido === 0 ? null : (puntos[elegido - 1] ?? null)

  const elegirEn = (fraccion: number) => {
    const objetivo = fraccion * 100
    const cercano = hitos.reduce<number | null>((mejor, n) => {
      const p = puntos[n]
      const m = mejor === null ? undefined : puntos[mejor]
      if (p === undefined) return mejor
      return m === undefined || Math.abs(x(p.dia) - objetivo) < Math.abs(x(m.dia) - objetivo) ? n : mejor
    }, null)
    setElegido(cercano)
  }

  return (
    <div className="grafico-exposicion">
      <div className="grafico-exposicion__eje" aria-hidden="true">
        <span style={{ top: '0%' }}>{techo}</span>
        <span style={{ top: '50%' }}>{techo / 2}</span>
        <span style={{ top: '100%' }}>0</span>
      </div>
      <div
        className="grafico-exposicion__area"
        role="group"
        tabIndex={0}
        aria-label={`Exposición del ${fecha(primero.dia)} a hoy: de ${String(base.exposicion)} en la carga a ${String(ultimo.exposicion)}. Con las flechas se recorre cada día con cambios.`}
        onPointerMove={(e) => {
          const caja = e.currentTarget.getBoundingClientRect()
          elegirEn(Math.min(Math.max((e.clientX - caja.left) / caja.width, 0), 1))
        }}
        onPointerLeave={() => { setElegido(null) }}
        onBlur={() => { setElegido(null) }}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
          e.preventDefault()
          const actual = elegido === null ? (e.key === 'ArrowLeft' ? hitos.length : -1) : hitos.indexOf(elegido)
          const siguiente = Math.min(Math.max(actual + (e.key === 'ArrowRight' ? 1 : -1), 0), hitos.length - 1)
          setElegido(hitos[siguiente] ?? null)
        }}
      >
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <line className="grafico-exposicion__grilla" x1="0" x2="100" y1="0" y2="0" vectorEffect="non-scaling-stroke" />
          <line className="grafico-exposicion__grilla" x1="0" x2="100" y1="50" y2="50" vectorEffect="non-scaling-stroke" />
          <line className="grafico-exposicion__base" x1="0" x2="100" y1="100" y2="100" vectorEffect="non-scaling-stroke" />
          <path className="grafico-exposicion__sombra" d={sombra} />
          <line
            className="grafico-exposicion__carga"
            x1={x(base.dia)}
            x2="100"
            y1={y(base.exposicion)}
            y2={y(base.exposicion)}
            vectorEffect="non-scaling-stroke"
          />
          <path className="grafico-exposicion__linea" d={`${linea} H100`} vectorEffect="non-scaling-stroke" />
          {punto === null ? null : <line className="grafico-exposicion__cruz" x1={x(punto.dia)} x2={x(punto.dia)} y1="0" y2="100" vectorEffect="non-scaling-stroke" />}
        </svg>
        <span className="grafico-exposicion__rotulo-carga" style={{ left: `${String(x(base.dia))}%`, top: `${String(y(base.exposicion))}%` }} aria-hidden="true">
          Carga · {base.exposicion}
        </span>
        {hitos.slice(1).map((n) => {
          const p = puntos[n]
          return p === undefined ? null : (
            <span key={p.dia} className="grafico-exposicion__hito" style={{ left: `${String(x(p.dia))}%`, top: `${String(y(p.exposicion))}%` }} aria-hidden="true" />
          )
        })}
        <span className="grafico-exposicion__hoy" style={{ top: `${String(y(ultimo.exposicion))}%` }} aria-hidden="true" />
        <span
          className={`grafico-exposicion__rotulo-hoy${pegadoALaCarga ? ' grafico-exposicion__rotulo-hoy--abajo' : ''}`}
          style={{ top: `${String(y(ultimo.exposicion))}%` }}
          aria-hidden="true"
        >
          {ultimo.exposicion} hoy
        </span>
        {punto === null ? null : (
          <>
            <span className="grafico-exposicion__marca" style={{ left: `${String(x(punto.dia))}%`, top: `${String(y(punto.exposicion))}%` }} aria-hidden="true" />
            <div className={`grafico-exposicion__globo${x(punto.dia) > 55 ? ' grafico-exposicion__globo--izquierda' : ''}`} style={{ left: `${String(x(punto.dia))}%` }} role="status">
              <span className="meta">{fecha(punto.dia)}</span>
              <strong>Exposición {punto.exposicion}</strong>
              <span className="meta">{anterior === null ? 'Carga inicial' : `${conSigno(punto.exposicion - anterior.exposicion)} en el día`}</span>
              <ul>
                {punto.cambios.slice(0, LINEAS_DEL_GLOBO).map((c) => (
                  <li key={c}>{c}</li>
                ))}
                {punto.cambios.length > LINEAS_DEL_GLOBO ? <li className="meta">y {punto.cambios.length - LINEAS_DEL_GLOBO} más</li> : null}
              </ul>
            </div>
          </>
        )}
      </div>
      <div className="grafico-exposicion__fechas" aria-hidden="true">
        <span>{fecha(primero.dia)}</span>
        <span>Hoy</span>
      </div>
    </div>
  )
}
