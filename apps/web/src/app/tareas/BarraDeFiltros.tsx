'use client'

// El buscador de Tareas y, en Equipo, el responsable. Cada cambio reescribe la dirección (sin
// sumar al historial) y la página vuelve a filtrar en el servidor; el texto espera a que se
// deje de escribir.

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'

export function BarraDeFiltros({
  integrantes,
}: {
  /** Para filtrar por responsable; `null` donde no corresponde. */
  readonly integrantes: readonly { readonly valor: string; readonly etiqueta: string }[] | null
}) {
  const router = useRouter()
  const ruta = usePathname()
  const parametros = useSearchParams()
  const [texto, setTexto] = useState(parametros.get('q') ?? '')
  const ultimoTexto = useRef(texto)

  const aplicar = (clave: string, valor: string) => {
    const nuevos = new URLSearchParams(parametros.toString())
    // Otro filtro, otra lista: se vuelve a la primera página.
    nuevos.delete('pagina')
    if (valor === '') nuevos.delete(clave)
    else nuevos.set(clave, valor)
    const consulta = nuevos.toString()
    router.replace(consulta === '' ? ruta : `${ruta}?${consulta}`, { scroll: false })
  }

  useEffect(() => {
    if (texto === ultimoTexto.current) return
    const espera = setTimeout(() => {
      ultimoTexto.current = texto
      aplicar('q', texto.trim())
    }, 300)
    return () => {
      clearTimeout(espera)
    }
  })

  return (
    <div className="buscador-tablero" role="search" aria-label="Filtrar tareas">
      {integrantes === null ? null : (
        <select
          className="pastilla"
          aria-label="Responsable"
          value={parametros.get('resp') ?? ''}
          onChange={(e) => {
            aplicar('resp', e.target.value)
          }}
        >
          <option value="">Responsable: todos</option>
          {integrantes.map((o) => (
            <option key={o.valor} value={o.valor}>
              {o.etiqueta}
            </option>
          ))}
        </select>
      )}
      <input
        type="search"
        value={texto}
        aria-label="Buscar tareas"
        placeholder="Buscar tarea, cliente o póliza"
        maxLength={80}
        onChange={(e) => {
          setTexto(e.target.value)
        }}
      />
    </div>
  )
}
