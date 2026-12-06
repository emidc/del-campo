'use client'

// El gráfico de la evolución de la exposición del Resumen de riesgos: un escalón por cada día
// con cambios (la exposición se mantiene hasta el cambio siguiente), con cruz y globo al pasar
// el cursor o al recorrerlo con las flechas.

import { useState } from 'react'

import { fecha } from '@/lib/formato'

import type { PuntoDeExposicion } from './evolucion'

const dias = (dia: string): number => Date.parse(`${dia}T00:00:00Z`) / 86_400_000

/** Un tope redondo para el eje: 1, 2 o 5 por una potencia de diez. */
const tope = (maximo: number): number => {
  if (maximo <= 0) return 10
  const base = 10 ** Math.floor(Math.log10(maximo))
  return ([1, 2, 5, 10].map((m) => m * base).find((t) => t >= maximo) ?? 10 * base)
}

export function GraficoDeExposicion({ puntos }: { readonly puntos: readonly PuntoDeExposicion[] }) {
  const [elegido, setElegido] = useState<number | null>(null)
  const [primero] = puntos
  const ultimo = puntos.at(-1)
  if (primero === undefined || ultimo === undefined || puntos.length < 2)
    return <p className="meta grafico-exposicion__vacio">La evolución aparece cuando haya cambios en más de un día.</p>

  const inicio = dias(primero.dia)
  const largo = Math.max(dias(ultimo.dia) - inicio, 1)
  const techo = tope(Math.max(...puntos.map((p) => p.exposicion)))
  const x = (p: PuntoDeExposicion) => ((dias(p.dia) - inicio) / largo) * 100
  const y = (p: PuntoDeExposicion) => 100 - (p.exposicion / techo) * 100
  const linea = puntos.map((p, n) => (n === 0 ? `M0 ${String(y(p))}` : `H${String(x(p))} V${String(y(p))}`)).join(' ')
  const punto = elegido === null ? null : puntos[elegido]

  const elegirEn = (fraccion: number) => {
    const n = puntos.findLastIndex((p) => x(p) <= fraccion * 100 + 1e-9)
    setElegido(Math.max(n, 0))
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
        aria-label={`Exposición del ${fecha(primero.dia)} al ${fecha(ultimo.dia)}: de ${String(primero.exposicion)} a ${String(ultimo.exposicion)}. Con las flechas se recorre cada cambio.`}
        onPointerMove={(e) => {
          const caja = e.currentTarget.getBoundingClientRect()
          elegirEn(Math.min(Math.max((e.clientX - caja.left) / caja.width, 0), 1))
        }}
        onPointerLeave={() => { setElegido(null) }}
        onBlur={() => { setElegido(null) }}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
          e.preventDefault()
          const actual = elegido ?? (e.key === 'ArrowLeft' ? puntos.length : -1)
          setElegido(Math.min(Math.max(actual + (e.key === 'ArrowRight' ? 1 : -1), 0), puntos.length - 1))
        }}
      >
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <line className="grafico-exposicion__guia" x1="0" x2="100" y1="50" y2="50" vectorEffect="non-scaling-stroke" />
          <line className="grafico-exposicion__base" x1="0" x2="100" y1="100" y2="100" vectorEffect="non-scaling-stroke" />
          <path className="grafico-exposicion__relleno" d={`${linea} H100 V100 H0 Z`} />
          <path className="grafico-exposicion__linea" d={linea} vectorEffect="non-scaling-stroke" />
          {punto === null || punto === undefined ? null : (
            <line className="grafico-exposicion__cruz" x1={x(punto)} x2={x(punto)} y1="0" y2="100" vectorEffect="non-scaling-stroke" />
          )}
        </svg>
        <span className="grafico-exposicion__hoy" style={{ top: `${String(y(ultimo))}%` }} aria-hidden="true" />
        {punto === null || punto === undefined ? null : (
          <>
            <span className="grafico-exposicion__marca" style={{ left: `${String(x(punto))}%`, top: `${String(y(punto))}%` }} aria-hidden="true" />
            <div
              className={`grafico-exposicion__globo${x(punto) > 60 ? ' grafico-exposicion__globo--izquierda' : ''}`}
              style={{ left: `${String(x(punto))}%` }}
              role="status"
            >
              <strong>{fecha(punto.dia)}</strong>
              <span>Exposición {punto.exposicion}</span>
              <span className="meta">
                {punto.graves === 0 ? 'Ningún riesgo alto ni crítico' : `${String(punto.graves)} ${punto.graves === 1 ? 'riesgo alto o crítico' : 'riesgos altos o críticos'}`}
              </span>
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
