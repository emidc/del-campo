'use client'

// Barra de filtros de Tareas. Cada cambio reescribe la dirección (sin sumar al historial)
// y la página vuelve a filtrar en el servidor; el texto espera a que se deje de escribir.

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'

import { PARAMETROS_DE_FILTRO } from './filtros'

interface Opcion {
  readonly valor: string
  readonly etiqueta: string
}

export function BarraDeFiltros({
  integrantes,
  prioridades,
  estados,
  conEstado,
  conVencimiento = true,
}: {
  readonly integrantes: readonly Opcion[]
  readonly prioridades: readonly Opcion[]
  readonly estados: readonly Opcion[]
  /** En el tablero el estado ya son las columnas. */
  readonly conEstado: boolean
  /** En Hechas el vencimiento ya no dice nada. */
  readonly conVencimiento?: boolean
}) {
  const router = useRouter()
  const ruta = usePathname()
  const parametros = useSearchParams()
  const [texto, setTexto] = useState(parametros.get('q') ?? '')
  const ultimoTexto = useRef(texto)

  const aplicar = (cambios: Readonly<Record<string, string>>) => {
    const nuevos = new URLSearchParams(parametros.toString())
    // Otro filtro, otra lista: se vuelve a la primera página.
    nuevos.delete('pagina')
    for (const [clave, valor] of Object.entries(cambios)) {
      if (valor === '') nuevos.delete(clave)
      else nuevos.set(clave, valor)
    }
    const consulta = nuevos.toString()
    router.replace(consulta === '' ? ruta : `${ruta}?${consulta}`, { scroll: false })
  }

  useEffect(() => {
    if (texto === ultimoTexto.current) return
    const espera = setTimeout(() => {
      ultimoTexto.current = texto
      aplicar({ q: texto.trim() })
    }, 300)
    return () => {
      clearTimeout(espera)
    }
  })

  const hay = PARAMETROS_DE_FILTRO.some((p) => (parametros.get(p) ?? '') !== '')

  const selector = (nombre: string, etiqueta: string, todas: string, opciones: readonly Opcion[]) => (
    <label className="filtros__campo">
      <span>{etiqueta}</span>
      <select
        value={parametros.get(nombre) ?? ''}
        onChange={(e) => {
          aplicar({ [nombre]: e.target.value })
        }}
      >
        <option value="">{todas}</option>
        {opciones.map((o) => (
          <option key={o.valor} value={o.valor}>
            {o.etiqueta}
          </option>
        ))}
      </select>
    </label>
  )

  return (
    <div className="filtros" role="search" aria-label="Filtrar tareas">
      <label className="filtros__campo filtros__campo--texto">
        <span>Buscar</span>
        <input
          type="search"
          value={texto}
          placeholder="Tarea, cliente, gestión o póliza"
          maxLength={80}
          onChange={(e) => {
            setTexto(e.target.value)
          }}
        />
      </label>
      {selector('resp', 'Responsable', 'Todos', [{ valor: 'nadie', etiqueta: 'Sin responsable' }, ...integrantes])}
      {selector('prio', 'Prioridad', 'Todas', [...prioridades, { valor: 'sin', etiqueta: 'Sin prioridad' }])}
      {conVencimiento
        ? selector('vence', 'Vencimiento', 'Cualquiera', [
            { valor: 'vencidas', etiqueta: 'Vencidas' },
            { valor: 'semana', etiqueta: 'Próximos 7 días' },
            { valor: 'sin', etiqueta: 'Sin fecha' },
          ])
        : null}
      {conEstado ? selector('est', 'Estado', 'Todos', estados) : null}
      {hay ? (
        <button
          type="button"
          className="boton boton--secundario filtros__limpiar"
          onClick={() => {
            setTexto('')
            ultimoTexto.current = ''
            aplicar(Object.fromEntries(PARAMETROS_DE_FILTRO.map((p) => [p, ''])))
          }}
        >
          Limpiar filtros
        </button>
      ) : null}
    </div>
  )
}
