'use client'

// Comentarios del equipo en la ficha de póliza: se escriben arriba y se listan del más nuevo
// al más viejo, con quién y cuándo. Cada uno se puede borrar, con confirmación. Si el
// guardado falla, el texto queda en el campo para volver a intentar.

import { useActionState, useEffect, useRef, useState, useTransition } from 'react'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import type { Resultado } from '@/app/_componentes/Edicion'
import { conVinculos } from '@/app/_componentes/vinculos'

import { borrarComentario, comentar } from './acciones-comentarios'

export interface ComentarioDePoliza {
  readonly id: string
  readonly texto: string
  /** «Ana Pérez · 21/12/2026 15:20», ya armado. */
  readonly meta: string
}

const MensajeDeError = ({ estado }: { readonly estado: Resultado }) =>
  estado?.ok === false ? (
    <p className="error-en-fila" role="alert">
      {estado.error}
    </p>
  ) : null

function NuevoComentario({ poliza }: { readonly poliza: string }) {
  const [texto, setTexto] = useState('')
  const [estado, setEstado] = useState<Resultado>(null)
  const [guardando, iniciar] = useTransition()

  const enviar = () => {
    if (texto.trim() === '' || guardando) return
    const form = new FormData()
    form.set('poliza', poliza)
    form.set('texto', texto)
    iniciar(async () => {
      const resultado = await comentar(null, form)
      setEstado(resultado)
      if (resultado?.ok === true) setTexto('')
    })
  }

  return (
    <form
      className="nota-formulario"
      onSubmit={(e) => {
        e.preventDefault()
        enviar()
      }}
    >
      <textarea
        aria-labelledby="comentarios-titulo"
        name="texto"
        rows={3}
        maxLength={5000}
        value={texto}
        placeholder="Escribí un comentario para el equipo…"
        onChange={(e) => {
          setTexto(e.target.value)
          setEstado(null)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault()
            enviar()
          }
        }}
      />
      <MensajeDeError estado={estado} />
      <div className="fila fila--fin">
        <span className="meta">⌘/Ctrl + Enter para enviar</span>
        <button type="submit" className={['boton--chico', guardando ? 'esperando' : null].filter(Boolean).join(' ')} disabled={guardando || texto.trim() === ''} aria-busy={guardando}>
          Comentar
        </button>
      </div>
    </form>
  )
}

function Comentario({ poliza, comentario }: { readonly poliza: string; readonly comentario: ComentarioDePoliza }) {
  const [confirmando, setConfirmando] = useState(false)
  const [estado, borrar] = useActionState(borrarComentario, null)
  const botonBorrar = useRef<HTMLButtonElement>(null)
  const volverABorrar = useRef(false)

  useEffect(() => {
    if (!confirmando && volverABorrar.current) {
      volverABorrar.current = false
      botonBorrar.current?.focus()
    }
  }, [confirmando])

  return (
    <li className="nota">
      <p className="nota__texto">{conVinculos(comentario.texto)}</p>
      <div className="fila nota__acciones">
        <span className="meta">{comentario.meta}</span>
        {confirmando ? (
          <form action={borrar} className="fila">
            <input type="hidden" name="poliza" value={poliza} />
            <input type="hidden" name="comentario" value={comentario.id} />
            <span className="meta">¿Borrarlo?</span>
            <button
              type="button"
              className="nota__accion"
              autoFocus
              onClick={() => {
                volverABorrar.current = true
                setConfirmando(false)
              }}
            >
              No
            </button>
            <BotonEnviar className="nota__accion nota__accion--peligro">Sí, borrar</BotonEnviar>
          </form>
        ) : (
          <button ref={botonBorrar} type="button" className="nota__accion nota__accion--peligro" onClick={() => { setConfirmando(true) }}>
            Borrar
          </button>
        )}
      </div>
      <MensajeDeError estado={estado} />
    </li>
  )
}

export function Comentarios({ poliza, comentarios }: { readonly poliza: string; readonly comentarios: readonly ComentarioDePoliza[] }) {
  return (
    <section className="tarjeta" id="comentarios">
      <h2 id="comentarios-titulo">Comentarios del equipo</h2>
      <NuevoComentario poliza={poliza} />
      {comentarios.length === 0 ? (
        <p className="meta">Todavía no hay comentarios.</p>
      ) : (
        <ul className="lista">
          {comentarios.map((c) => (
            <Comentario key={c.id} poliza={poliza} comentario={c} />
          ))}
        </ul>
      )}
    </section>
  )
}
