'use client'

// Tres pasos: elegir los PDF, revisar a qué compañía y titular va cada concepto, e importar.
// Los archivos se leen en el navegador; al servidor llegan sólo los cobros de comisiones.

import type { CuentaDeConcepto } from '@del-campo/api'
import Link from 'next/link'
import { useMemo, useState } from 'react'

import { fecha } from '@/lib/formato'

import type { RespuestaDeImportacion } from '../acciones'
import { importar } from '../acciones'
import type { GrupoDeConcepto, Lectura } from '../contamoney'
import { agrupar, juntar, leerMovimientos, repetidos } from '../contamoney'

import { textoDePdf } from './pdf'

const PESOS = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 })
const TITULARES = ['Jimena', 'Josefina', 'Manuel', 'Victoria']

export function Importador({ conocidos }: { readonly conocidos: readonly CuentaDeConcepto[] }) {
  const [avance, setAvance] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [lectura, setLectura] = useState<Lectura | null>(null)
  const [grupos, setGrupos] = useState<readonly GrupoDeConcepto[]>([])
  const [resultado, setResultado] = useState<Extract<RespuestaDeImportacion, { ok: true }> | null>(null)
  const [guardando, setGuardando] = useState(false)

  const dobles = useMemo(() => (lectura === null ? [] : repetidos(lectura.cobros)), [lectura])
  const companias = useMemo(() => [...new Set(grupos.map((g) => g.compania))].sort((a, b) => a.localeCompare(b, 'es')), [grupos])

  const leer = async (archivos: readonly File[]): Promise<void> => {
    setError(null)
    setLectura(null)
    try {
      const lecturas: Lectura[] = []
      for (const a of archivos) {
        setAvance(`Leyendo ${a.name}…`)
        const texto = a.name.toLowerCase().endsWith('.pdf')
          ? await textoDePdf(a, (n, total) => { setAvance(`Leyendo ${a.name}: página ${String(n)} de ${String(total)}`) })
          : await a.text()
        lecturas.push(leerMovimientos(texto))
      }
      const l = juntar(lecturas)
      if (l.cobros.length === 0) setError('No se encontraron ingresos por comisiones. Tiene que ser el PDF de Movimientos de ContaMoney.')
      else {
        setLectura(l)
        setGrupos(agrupar(l.cobros, conocidos))
      }
    } catch {
      setError('No se pudo leer el archivo. Probá de nuevo o elegí otro.')
    }
    setAvance(null)
  }

  const cambiar = (concepto: string, cambio: Partial<Pick<GrupoDeConcepto, 'compania' | 'titular'>>): void => {
    setGrupos((g) => g.map((x) => (x.concepto === concepto ? { ...x, ...cambio } : x)))
  }

  const guardar = async (): Promise<void> => {
    if (lectura === null) return
    const cuenta = new Map(grupos.map((g) => [g.concepto, g]))
    if (grupos.some((g) => g.compania.trim() === '')) {
      setError('Hay conceptos sin compañía.')
      return
    }
    setGuardando(true)
    setError(null)
    try {
      const r = await importar(lectura.cobros.map((c) => ({ ...c, compania: cuenta.get(c.concepto)?.compania ?? '', titular: cuenta.get(c.concepto)?.titular ?? '' })))
      if (r.ok) setResultado(r)
      else setError(r.error)
    } catch {
      setError('No se pudo importar. Probá de nuevo en un momento.')
    }
    setGuardando(false)
  }

  if (resultado !== null)
    return (
      <div className="estado" role="status">
        <p>
          Se importaron {PESOS.format(resultado.nuevos)} cobros.
          {resultado.salteados > 0 ? ` ${PESOS.format(resultado.salteados)} ya estaban cargados y no se repitieron.` : ''}
        </p>
        <Link className="boton" href="/comisiones?vista=historia">
          Ver la historia
        </Link>
      </div>
    )

  const fechas = lectura?.cobros.map((c) => c.fecha).sort() ?? []
  const revisar = grupos.filter((g) => g.revisar).length
  return (
    <>
      <section className="tarjeta">
        <p>
          Elegí los PDF de Movimientos, todos juntos. Se leen en esta computadora: a Broker OS llegan sólo los «Ingresos por Comisiones», nunca los demás
          movimientos.
        </p>
        <label className="campo">
          <span>Archivos PDF</span>
          <input type="file" accept=".pdf,.txt,.csv" multiple disabled={avance !== null || guardando} onChange={(e) => void leer([...(e.target.files ?? [])])} />
        </label>
        {avance === null ? null : (
          <p className="meta" role="status">
            {avance}
          </p>
        )}
      </section>

      {lectura === null ? null : (
        <>
          <section className="tarjeta">
            <h2>Qué se encontró</h2>
            <p>
              {PESOS.format(lectura.cobros.length)} cobros de comisiones, del {fecha(fechas[0])} al {fecha(fechas.at(-1))}, entre {PESOS.format(lectura.movimientos)} movimientos leídos.
            </p>
            <ul>
              {lectura.sinLeer > 0 ? <li>{PESOS.format(lectura.sinLeer)} renglones no se pudieron leer y quedan afuera.</li> : null}
              {lectura.otraMoneda > 0 ? <li>{PESOS.format(lectura.otraMoneda)} cobros están en otra moneda y quedan afuera.</li> : null}
              {lectura.otrasComisiones > 0 ? <li>{PESOS.format(lectura.otrasComisiones)} movimientos de otras categorías de comisiones, como las pagadas a productores, quedan afuera.</li> : null}
            </ul>
            {dobles.length === 0 ? null : (
              <details>
                <summary>{PESOS.format(dobles.length)} figuran más de una vez el mismo día, con el mismo concepto e importe. Se importan todos.</summary>
                <ul>
                  {dobles.map((c) => (
                    <li key={c.clave}>
                      {fecha(c.fecha)} · {c.concepto} · $ {PESOS.format(Number(c.importe))}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>

          <section className="tarjeta">
            <h2>Compañía y titular de cada concepto</h2>
            <p className="meta">
              Revisá que estén bien antes de importar{revisar > 0 ? `: los primeros ${String(revisar)} no se pudieron reconocer del todo` : ''}. Broker OS los recuerda para la próxima.
            </p>
            <datalist id="companias-de-comisiones">
              {companias.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
            <datalist id="titulares-de-comisiones">
              {TITULARES.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
            <div className="desborde">
              <table className="tabla-comisiones">
                <thead>
                  <tr>
                    <th>En ContaMoney</th>
                    <th>Compañía</th>
                    <th>Titular</th>
                    <th className="numero">Cobros</th>
                    <th>Desde y hasta</th>
                  </tr>
                </thead>
                <tbody>
                  {grupos.map((g) => (
                    <tr key={g.concepto}>
                      <td>
                        {g.concepto}
                        {g.revisar ? <span className="chip chip--alerta comision-revisar">Revisar</span> : null}
                      </td>
                      <td>
                        <input aria-label={`Compañía de ${g.concepto}`} list="companias-de-comisiones" value={g.compania} maxLength={100} onChange={(e) => { cambiar(g.concepto, { compania: e.target.value }) }} />
                      </td>
                      <td>
                        <input aria-label={`Titular de ${g.concepto}`} list="titulares-de-comisiones" value={g.titular} maxLength={100} placeholder="Sin titular" onChange={(e) => { cambiar(g.concepto, { titular: e.target.value }) }} />
                      </td>
                      <td className="numero">{PESOS.format(g.cantidad)}</td>
                      <td>
                        {fecha(g.desde)} – {fecha(g.hasta)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="fila fila--fin">
              <button type="button" className="boton" disabled={guardando} onClick={() => void guardar()}>
                {guardando ? 'Importando…' : `Importar ${PESOS.format(lectura.cobros.length)} cobros`}
              </button>
            </div>
          </section>
        </>
      )}
      {error === null ? null : (
        <p className="estado estado--aviso" role="alert">
          {error}
        </p>
      )}
    </>
  )
}
