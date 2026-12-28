'use client'

// Le carga el cliente a una tarea que se creó sin uno, con el mismo buscador de «Nueva tarea».

import { useEffect, useState, useTransition } from 'react'

import { clientesQueCoinciden, sumarCliente, type ClienteSugerido } from '@/app/tareas/acciones'

export function SumarCliente({ id }: { readonly id: string }) {
  const [abierto, setAbierto] = useState(false)
  const [texto, setTexto] = useState('')
  const [opciones, setOpciones] = useState<readonly ClienteSugerido[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [enCurso, iniciar] = useTransition()

  useEffect(() => {
    if (texto.trim().length < 2) {
      setOpciones(null)
      return
    }
    let vigente = true
    const espera = setTimeout(() => {
      void clientesQueCoinciden(texto).then((resultado) => {
        if (vigente) setOpciones(resultado)
      })
    }, 250)
    return () => {
      vigente = false
      clearTimeout(espera)
    }
  }, [texto])

  if (!abierto) {
    return (
      <button
        type="button"
        className="liso sumar-cliente"
        onClick={() => {
          setAbierto(true)
        }}
      >
        Sumar cliente
      </button>
    )
  }
  return (
    <div
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.preventDefault()
        setAbierto(false)
        setTexto('')
      }}
    >
      <input
        type="search"
        value={texto}
        autoFocus
        autoComplete="off"
        style={{ width: '100%' }}
        aria-label="Buscar el cliente"
        placeholder="Nombre, DNI o CUIT"
        onChange={(e) => {
          setTexto(e.target.value)
        }}
      />
      {opciones === null ? null : opciones.length === 0 ? (
        <p className="meta">No hay clientes con ese nombre.</p>
      ) : (
        <ul className="sugerencias" aria-label="Clientes">
          {opciones.map((o) => (
            <li key={o.partyId}>
              <button
                type="button"
                disabled={enCurso}
                onClick={() => {
                  iniciar(async () => {
                    const r = await sumarCliente(id, o.partyId)
                    if (r?.ok === false) setError(r.error)
                  })
                }}
              >
                <span className="nombre">{o.displayName}</span>
                {o.detalle === null ? null : <span className="meta"> · {o.detalle}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {error === null ? null : (
        <p className="error-en-fila" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
