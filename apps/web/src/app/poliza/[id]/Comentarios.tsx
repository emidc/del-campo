'use client'

// Comentarios del equipo en la ficha de póliza: se listan del más nuevo al más viejo, con
// quién y cuándo, y se escriben desde el «+» del encabezado. Cualquiera puede editarlos: queda
// «Editado por…» con la última edición. El texto admite un Markdown chico
// (formato-comentario.ts). Cada uno se puede borrar, con confirmación. Si el guardado falla,
// el texto queda en el campo para volver a intentar.

import type { ReactNode } from 'react'
import { Fragment, useActionState, useEffect, useRef, useState, useTransition } from 'react'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import { IconoMas } from '@/app/_componentes/Iconos'
import type { Resultado } from '@/app/_componentes/Edicion'
import { conVinculos } from '@/app/_componentes/vinculos'

import { borrarComentario, comentar, editarComentario } from './acciones-comentarios'
import type { Tramo } from './formato-comentario'
import { bloques, tramos } from './formato-comentario'

export interface ComentarioDePoliza {
  readonly id: string
  readonly texto: string
  /** «Ana Pérez · 21/12/2026 15:20», ya armado. */
  readonly meta: string
  /** «Editado por Ana Pérez · 21/12/2026 16:02», o `null` si nunca se editó. */
  readonly editado: string | null
}

const MensajeDeError = ({ estado }: { readonly estado: Resultado }) =>
  estado?.ok === false ? (
    <p className="error-en-fila" role="alert">
      {estado.error}
    </p>
  ) : null

const linea = (texto: string): ReactNode[] =>
  tramos(texto).map((t: Tramo, i) => {
    let nodo: ReactNode = conVinculos(t.texto)
    if (t.cursiva) nodo = <em>{nodo}</em>
    if (t.negrita) nodo = <strong>{nodo}</strong>
    if (t.resaltado) nodo = <mark>{nodo}</mark>
    return <Fragment key={i}>{nodo}</Fragment>
  })

function TextoDeComentario({ texto }: { readonly texto: string }) {
  return (
    <div className="nota__texto nota__texto--formato">
      {bloques(texto).map((b, i) => {
        if (b.tipo === 'titulo') return <p key={i} className="nota__subtitulo">{linea(b.texto)}</p>
        if (b.tipo === 'parrafo')
          return (
            <p key={i}>
              {b.lineas.map((l, j) => (
                <Fragment key={j}>
                  {j > 0 ? <br /> : null}
                  {linea(l)}
                </Fragment>
              ))}
            </p>
          )
        const items = b.items.map((item, j) => <li key={j}>{linea(item)}</li>)
        return b.tipo === 'vinetas' ? <ul key={i}>{items}</ul> : <ol key={i}>{items}</ol>
      })}
    </div>
  )
}

function CampoDeComentario({
  poliza,
  comentario,
  inicial = '',
  boton,
  onCerrar,
}: {
  readonly poliza: string
  /** El comentario que se edita; sin él, se escribe uno nuevo. */
  readonly comentario?: string
  readonly inicial?: string
  readonly boton: string
  readonly onCerrar: () => void
}) {
  const [texto, setTexto] = useState(inicial)
  const [estado, setEstado] = useState<Resultado>(null)
  const [guardando, iniciar] = useTransition()

  const enviar = () => {
    if (texto.trim() === '' || guardando) return
    const form = new FormData()
    form.set('poliza', poliza)
    form.set('texto', texto)
    if (comentario !== undefined) form.set('comentario', comentario)
    iniciar(async () => {
      const resultado = await (comentario === undefined ? comentar(null, form) : editarComentario(null, form))
      setEstado(resultado)
      if (resultado?.ok === true) {
        setTexto('')
        onCerrar()
      }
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
        rows={4}
        maxLength={5000}
        autoFocus
        value={texto}
        placeholder="Escribí un comentario para el equipo…"
        onFocus={(e) => {
          const fin = e.currentTarget.value.length
          e.currentTarget.setSelectionRange(fin, fin)
        }}
        onChange={(e) => {
          setTexto(e.target.value)
          setEstado(null)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault()
            enviar()
          }
          if (e.key === 'Escape' && !guardando) onCerrar()
        }}
      />
      <MensajeDeError estado={estado} />
      <div className="fila fila--fin">
        <span className="meta">**negrita** · - viñeta · ==resaltado== · ⌘/Ctrl + Enter para enviar</span>
        <button type="button" className="boton--chico boton--secundario" onClick={onCerrar} disabled={guardando}>
          Cancelar
        </button>
        <button type="submit" className={['boton--chico', guardando ? 'esperando' : null].filter(Boolean).join(' ')} disabled={guardando || texto.trim() === ''} aria-busy={guardando}>
          {boton}
        </button>
      </div>
    </form>
  )
}

function Comentario({ poliza, comentario }: { readonly poliza: string; readonly comentario: ComentarioDePoliza }) {
  const [confirmando, setConfirmando] = useState(false)
  const [editando, setEditando] = useState(false)
  const [estado, borrar] = useActionState(borrarComentario, null)
  const botonBorrar = useRef<HTMLButtonElement>(null)
  const volverABorrar = useRef(false)

  useEffect(() => {
    if (!confirmando && volverABorrar.current) {
      volverABorrar.current = false
      botonBorrar.current?.focus()
    }
  }, [confirmando])

  if (editando)
    return (
      <li className="nota">
        <CampoDeComentario
          poliza={poliza}
          comentario={comentario.id}
          inicial={comentario.texto}
          boton="Guardar"
          onCerrar={() => { setEditando(false) }}
        />
      </li>
    )

  return (
    <li className="nota">
      <TextoDeComentario texto={comentario.texto} />
      <div className="fila nota__acciones">
        <span className="meta">
          {comentario.meta}
          {comentario.editado === null ? null : <> · {comentario.editado}</>}
        </span>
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
          <>
            <button type="button" className="nota__accion" onClick={() => { setEditando(true) }}>
              Editar
            </button>
            <button ref={botonBorrar} type="button" className="nota__accion nota__accion--peligro" onClick={() => { setConfirmando(true) }}>
            Borrar
          </button>
          </>
        )}
      </div>
      <MensajeDeError estado={estado} />
    </li>
  )
}

export function Comentarios({ poliza, comentarios }: { readonly poliza: string; readonly comentarios: readonly ComentarioDePoliza[] }) {
  const [escribiendo, setEscribiendo] = useState(false)
  return (
    <section className="tarjeta" id="comentarios">
      <div className="encabezado-tarjeta">
        <h2 id="comentarios-titulo">Comentarios del equipo</h2>
        {escribiendo ? null : (
          <button
            type="button"
            className="boton-icono boton-icono--agregar"
            onClick={() => { setEscribiendo(true) }}
            aria-label="Agregar comentario"
            title="Agregar comentario"
          >
            <IconoMas />
          </button>
        )}
      </div>
      {escribiendo ? <CampoDeComentario poliza={poliza} boton="Comentar" onCerrar={() => { setEscribiendo(false) }} /> : null}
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
