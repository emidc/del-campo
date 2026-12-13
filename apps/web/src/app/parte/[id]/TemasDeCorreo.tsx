'use client'

// Los temas de los correos del cliente en la pestaña Comunicación: un buscador por título y
// la lista desplegable. Elegir uno filtra la pestaña por ese tema. La lista llega entera del
// servidor; buscar sólo filtra lo que ya está en la página.

import Link from 'next/link'
import { useState } from 'react'

export interface TemaEnLista {
  readonly clave: string
  readonly titulo: string
  /** Gestión o hilo, cuántos correos y la fecha del último. */
  readonly detalle: string
  readonly href: string
}

/** Sin mayúsculas ni tildes: «poliza» encuentra «Póliza». */
const normal = (texto: string): string => texto.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim()

export function TemasDeCorreo({ temas }: { readonly temas: readonly TemaEnLista[] }) {
  const [busqueda, setBusqueda] = useState('')
  const [abierto, setAbierto] = useState(false)
  const buscado = normal(busqueda)
  const visibles = buscado === '' ? temas : temas.filter((t) => normal(t.titulo).includes(buscado))

  return (
    <div className="temas-de-correo">
      <input
        type="search"
        value={busqueda}
        onChange={(e) => {
          setBusqueda(e.target.value)
          if (normal(e.target.value) !== '') setAbierto(true)
        }}
        placeholder="Buscar por tema"
        aria-label="Buscar por tema"
      />
      <details
        open={abierto}
        onToggle={(e) => {
          setAbierto(e.currentTarget.open)
        }}
      >
        <summary>
          Temas ({temas.length}){buscado === '' ? null : ` · ${String(visibles.length)} con «${busqueda.trim()}»`}
        </summary>
        {visibles.length === 0 ? (
          <p className="meta">Ningún tema tiene «{busqueda.trim()}» en el título.</p>
        ) : (
          <ul className="lista-temas">
            {visibles.map((t) => (
              <li key={t.clave}>
                <Link href={t.href}>{t.titulo}</Link>
                <span className="meta">{t.detalle}</span>
              </li>
            ))}
          </ul>
        )}
      </details>
    </div>
  )
}
