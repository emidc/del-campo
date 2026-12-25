'use client'

// Bajo el riesgo: por qué conviene llamar a este cliente, con el cálculo al pasar el mouse o al
// llegar con el teclado. El globo va en posición fija: la tabla recorta lo que se le sale.

import type { LlamadoPorAumento, MotivoDeLlamado } from '@del-campo/api'
import { useId, useState } from 'react'

const ANCHO = 280

const pesos = (n: number, moneda: string): string =>
  `${moneda === 'USD' ? 'USD' : '$'} ${n.toLocaleString('es-AR', { maximumFractionDigits: 0 })}`
const uno = (n: number): string => n.toLocaleString('es-AR', { maximumFractionDigits: 1 })
const mesesDe = (n: number): string => (n === 1 ? '1 mes' : `${String(n)} meses`)

function Calculo({ m }: { readonly m: LlamadoPorAumento }) {
  return (
    <>
      <strong>
        De {pesos(m.antes, m.moneda)} a {pesos(m.ahora, m.moneda)}
      </strong>
      <dl>
        <dt>Aumento</dt>
        <dd>{uno(m.pct)} %</dd>
        {m.inflacion === null ? null : (
          <>
            <dt>Inflación en {mesesDe(m.meses)}</dt>
            <dd>≈ {Math.round(m.inflacion.delPeriodo)} %</dd>
          </>
        )}
        <dt>Se marca desde</dt>
        <dd>{m.umbral} %</dd>
      </dl>
      <p>
        La vigencia anterior fue de {mesesDe(m.meses)}.
        {m.inflacion === null ? null : ` Inflación calculada con la interanual de ${m.inflacion.mes}: ${uno(m.inflacion.anual)} %.`}
        {m.mismaVigencia ? null : ' La nueva dura distinto: se compara el precio por día.'}
      </p>
    </>
  )
}

export function EtiquetaDeLlamado({ m }: { readonly m: MotivoDeLlamado | undefined }) {
  const id = useId()
  const [lugar, setLugar] = useState<{ readonly left: number; readonly top?: number; readonly bottom?: number } | null>(null)
  if (m === undefined) return null
  const abrir = (chip: HTMLElement) => {
    const r = chip.getBoundingClientRect()
    const left = Math.max(8, Math.min(r.left, window.innerWidth - ANCHO - 8))
    // Abajo de la etiqueta, para no tapar su fila; si no entra, arriba.
    setLugar(window.innerHeight - r.bottom > 200 ? { left, top: r.bottom + 6 } : { left, bottom: window.innerHeight - r.top + 6 })
  }
  const cerrar = () => {
    setLugar(null)
  }
  return (
    <div className="etiqueta-llamado">
      <span
        className={`chip chip--plazo ${m.motivo === 'AUMENTO' ? 'chip--vencido' : 'chip--por-vencer'}`}
        tabIndex={0}
        aria-describedby={lugar === null ? undefined : id}
        onMouseEnter={(e) => {
          abrir(e.currentTarget)
        }}
        onMouseLeave={cerrar}
        onFocus={(e) => {
          abrir(e.currentTarget)
        }}
        onBlur={cerrar}
        onKeyDown={(e) => {
          if (e.key === 'Escape') cerrar()
        }}
      >
        {m.motivo === 'AUMENTO' ? `Aumento ${String(Math.floor(m.pct))} %` : 'Siniestro abierto'}
      </span>
      {lugar === null ? null : (
        <div id={id} role="tooltip" className="etiqueta-llamado__globo" style={{ ...lugar, width: ANCHO }}>
          {m.motivo === 'AUMENTO' ? <Calculo m={m} /> : <p>Tiene un siniestro abierto y todavía no se renovó: conviene llamar antes de que venza.</p>}
        </div>
      )}
    </div>
  )
}
