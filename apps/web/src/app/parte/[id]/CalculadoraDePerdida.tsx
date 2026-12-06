'use client'

// Calculadora de pérdida retenida: para un siniestro, cuánto paga la aseguradora y cuánto queda
// en la empresa según la suma asegurada, la prorrata, el sublímite y el deducible. Es una
// estimación: no guarda nada.

import { useState } from 'react'

import type { Escenario } from './riesgos'
import { repartir } from './riesgos'

const INICIAL: Escenario = {
  perdida: 300_000,
  valor: 2_600_000,
  sumaAsegurada: 2_600_000,
  sublimite: 0,
  deduciblePct: 10,
  deducibleMinimo: 5_000,
  prorrata: true,
}

const monto = (n: number): string => Math.round(n).toLocaleString('es-AR')

const CAMPOS: readonly (readonly [keyof Omit<Escenario, 'prorrata'>, string])[] = [
  ['perdida', 'Pérdida estimada'],
  ['valor', 'Valor real de los bienes'],
  ['sumaAsegurada', 'Suma asegurada'],
  ['sublimite', 'Sublímite (0 = sin sublímite)'],
  ['deduciblePct', 'Deducible (% del siniestro)'],
  ['deducibleMinimo', 'Deducible mínimo'],
]

export function CalculadoraDePerdida() {
  const [e, setE] = useState<Escenario>(INICIAL)
  const r = repartir(e)
  const total = e.perdida > 0 ? e.perdida : 1
  const tramo = (valor: number, clase: string, nombre: string) =>
    valor > 0 ? (
      <div className={`calculadora__tramo ${clase}`} style={{ width: `${String((100 * valor) / total)}%` }} title={`${nombre}: ${monto(valor)}`}>
        {valor / total > 0.14 ? nombre : ''}
      </div>
    ) : null

  return (
    <div className="calculadora">
      <p className="meta">Valores de ejemplo: cambialos por los del siniestro que quieras analizar.</p>
      <div className="calculadora__campos">
        {CAMPOS.map(([clave, etiqueta]) => (
          <label key={clave}>
            {etiqueta}
            <input
              type="number"
              min={0}
              inputMode="decimal"
              value={e[clave]}
              onChange={(ev) => {
                setE({ ...e, [clave]: Math.max(0, Number(ev.target.value) || 0) })
              }}
            />
            {clave === 'deduciblePct' ? null : <span className="calculadora__monto">{monto(e[clave])}</span>}
          </label>
        ))}
        <label className="calculadora__casilla">
          <input
            type="checkbox"
            checked={e.prorrata}
            onChange={(ev) => {
              setE({ ...e, prorrata: ev.target.checked })
            }}
          />
          A prorrata (si no, a primer riesgo absoluto)
        </label>
      </div>
      <div className="calculadora__barra" role="img" aria-label={`Paga la aseguradora ${monto(r.indemnizacion)}; queda en la empresa ${monto(r.retenido)}`}>
        {tramo(r.indemnizacion, 'banda--bajo', 'Aseguradora')}
        {tramo(r.deducible, 'banda--medio', 'Deducible')}
        {tramo(r.sobreLimite, 'banda--alto', 'Sobre el límite')}
        {tramo(r.infraseguro, 'banda--critico', 'Infraseguro')}
      </div>
      <dl className="calculadora__resultado" aria-live="polite">
        <div>
          <dt>Paga la aseguradora</dt>
          <dd>{monto(r.indemnizacion)}</dd>
        </div>
        <div className="calculadora__retenido">
          <dt>Queda en la empresa</dt>
          <dd>
            {monto(r.retenido)} <span className="meta">({Math.round((100 * r.retenido) / total)}%)</span>
          </dd>
        </div>
        <div>
          <dt>Deducible</dt>
          <dd>{monto(r.deducible)}</dd>
        </div>
        <div>
          <dt>Sobre el límite e infraseguro</dt>
          <dd>{monto(r.sobreLimite + r.infraseguro)}</dd>
        </div>
      </dl>
      <p className="meta">
        Estimación: aplica la prorrata, después el deducible y por último el límite. La liquidación real depende de las condiciones de la póliza.
      </p>
    </div>
  )
}
