'use client'

import { useActionState, useEffect, useState } from 'react'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import type { ClienteSugerido } from '@/app/tareas/acciones'
import { clientesQueCoinciden } from '@/app/tareas/acciones'

import { vincular } from './acciones'

/** T-0073 — Elegir el cliente de un hilo, buscando por nombre, DNI o CUIT. */
export function Vincular({ hilo, boton }: { readonly hilo: string; readonly boton: string }) {
  const [abierto, setAbierto] = useState(false)
  const [texto, setTexto] = useState('')
  const [opciones, setOpciones] = useState<readonly ClienteSugerido[]>([])
  const [elegido, setElegido] = useState<ClienteSugerido | null>(null)
  const [estado, enviar] = useActionState(vincular, null)

  useEffect(() => {
    if (!abierto || elegido !== null || texto.trim().length < 2) {
      setOpciones([])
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
  }, [texto, abierto, elegido])

  useEffect(() => {
    if (estado?.ok === true) {
      setAbierto(false)
      setTexto('')
      setElegido(null)
    }
  }, [estado])

  if (!abierto)
    return (
      <button type="button" className="boton boton--secundario boton--chico" onClick={() => { setAbierto(true) }}>
        {boton}
      </button>
    )

  return (
    <form action={enviar} className="buscador-empresa">
      <input type="hidden" name="hilo" value={hilo} />
      <input type="hidden" name="parte" value={elegido?.partyId ?? ''} />
      <div className="fila">
        <input
          type="search"
          value={elegido === null ? texto : elegido.displayName}
          onChange={(e) => {
            setElegido(null)
            setTexto(e.target.value)
          }}
          placeholder="Buscá el cliente por nombre, DNI o CUIT"
          aria-label="Cliente"
          aria-autocomplete="list"
          aria-controls="vincular-sugeridos"
          autoComplete="off"
          autoFocus
        />
        <BotonEnviar className="boton boton--chico">Vincular</BotonEnviar>
        <button type="button" className="boton boton--secundario boton--chico" onClick={() => { setAbierto(false) }}>
          Cancelar
        </button>
      </div>
      {elegido === null && opciones.length > 0 ? (
        <ul id="vincular-sugeridos" className="sugerencias" role="listbox" aria-label="Clientes">
          {opciones.map((o) => (
            <li key={o.partyId} role="option" aria-selected={false}>
              <button type="button" onClick={() => { setElegido(o) }}>
                <span className="nombre">{o.displayName}</span>
                {o.detalle === null ? null : <span className="meta"> · {o.detalle}</span>}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {estado?.ok === false ? (
        <p className="estado estado--aviso" role="alert">
          {estado.error}
        </p>
      ) : null}
    </form>
  )
}
