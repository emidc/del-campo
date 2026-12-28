'use client'

// El aviso que aparece abajo después de marcar, crear o mover una tarea, con «Deshacer» y
// «Contar cómo terminó». Envuelve la página para que siga a la vista aunque la fila o el
// panel de esa tarea ya no estén.

import type { TaskStatus } from '@del-campo/api'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { createContext, useContext, useEffect, useMemo, useState, useTransition } from 'react'

import { comentar, editarCampo } from '@/app/tareas/acciones'

interface Aviso {
  readonly texto: string
  readonly error?: boolean
  /** Vuelve la tarea al estado que tenía. */
  readonly deshacer?: { readonly id: string; readonly estado: TaskStatus }
  /** La tarea que se acaba de cerrar: se puede contar cómo terminó. */
  readonly contar?: string
  readonly abrir?: string
}

interface Avisos {
  readonly avisar: (aviso: Aviso) => void
  /** Guarda el estado y avisa. Devuelve si se pudo. */
  readonly pasarA: (id: string, desde: TaskStatus, hacia: TaskStatus) => Promise<boolean>
}

const Contexto = createContext<Avisos | null>(null)

export const useAvisos = (): Avisos => {
  const avisos = useContext(Contexto)
  if (avisos === null) throw new Error('falta AvisosDeTareas')
  return avisos
}

const guardarEstado = async (id: string, estado: TaskStatus): Promise<string | null> => {
  const form = new FormData()
  form.set('id', id)
  form.set('campo', 'estado')
  form.set('valor', estado)
  const resultado = await editarCampo(null, form)
  return resultado?.ok === false ? resultado.error : null
}

function ContarComoTermino({ id, alTerminar }: { readonly id: string; readonly alTerminar: (aviso: Aviso | null) => void }) {
  const [enviando, iniciar] = useTransition()
  return (
    <form
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          alTerminar(null)
        }
      }}
      onSubmit={(e) => {
        e.preventDefault()
        const form = new FormData(e.currentTarget)
        iniciar(async () => {
          try {
            await comentar(form)
            alTerminar({ texto: 'Guardado en la historia.' })
          } catch {
            alTerminar({ texto: 'No se pudo guardar la nota. Probá de nuevo desde la tarea.', error: true })
          }
        })
      }}
    >
      <input type="hidden" name="id" value={id} />
      <input name="comentario" required maxLength={2000} autoFocus aria-label="Cómo terminó" placeholder="¿Cómo terminó?" />
      <button type="submit" disabled={enviando}>
        Guardar
      </button>
    </form>
  )
}

export function AvisosDeTareas({ children }: { readonly children: ReactNode }) {
  const [aviso, setAviso] = useState<Aviso | null>(null)
  const [contando, setContando] = useState<string | null>(null)
  const [enCurso, iniciar] = useTransition()

  useEffect(() => {
    if (aviso === null) return
    const reloj = setTimeout(() => {
      setAviso(null)
    }, 9000)
    return () => {
      clearTimeout(reloj)
    }
  }, [aviso])

  const avisos = useMemo<Avisos>(() => {
    const avisar = (nuevo: Aviso) => {
      setContando(null)
      setAviso(nuevo)
    }
    return {
      avisar,
      pasarA: async (id, desde, hacia) => {
        const error = await guardarEstado(id, hacia)
        if (error !== null) avisar({ texto: error, error: true })
        else if (hacia === 'HECHA') avisar({ texto: 'Tarea hecha.', deshacer: { id, estado: desde }, contar: id })
        else if (desde === 'HECHA') avisar({ texto: 'Tarea reabierta.', deshacer: { id, estado: desde } })
        return error === null
      },
    }
  }, [])

  const deshacer = aviso?.deshacer
  const contar = aviso?.contar
  return (
    <Contexto value={avisos}>
      {children}
      <div aria-live="polite">
        {contando !== null ? (
          <div className="toast">
            <ContarComoTermino
              id={contando}
              alTerminar={(siguiente) => {
                setContando(null)
                setAviso(siguiente)
              }}
            />
          </div>
        ) : aviso !== null ? (
          <div className="toast" role={aviso.error === true ? 'alert' : undefined}>
            <span>{aviso.texto}</span>
            {deshacer === undefined ? null : (
              <button
                type="button"
                disabled={enCurso}
                onClick={() => {
                  iniciar(async () => {
                    const error = await guardarEstado(deshacer.id, deshacer.estado)
                    setAviso(error === null ? null : { texto: error, error: true })
                  })
                }}
              >
                Deshacer
              </button>
            )}
            {contar === undefined ? null : (
              <button
                type="button"
                onClick={() => {
                  setAviso(null)
                  setContando(contar)
                }}
              >
                Contar cómo terminó
              </button>
            )}
            {aviso.abrir === undefined ? null : (
              <Link
                href={aviso.abrir}
                scroll={false}
                onClick={() => {
                  setAviso(null)
                }}
              >
                Abrir
              </Link>
            )}
          </div>
        ) : null}
      </div>
    </Contexto>
  )
}
