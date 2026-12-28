'use client'

// El aviso que aparece abajo después de marcar, crear o mover una tarea, con «Deshacer» y
// «Contar cómo terminó». Envuelve la página para que siga a la vista aunque la fila o el
// panel de esa tarea ya no estén.

import type { TaskStatus } from '@del-campo/api'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { createContext, useContext, useEffect, useMemo, useState, useTransition } from 'react'

import type { Resultado } from '@/app/_componentes/Edicion'
import { comentar, editarCampo } from '@/app/tareas/acciones'

interface Contar {
  readonly etiqueta: string
  readonly guardar: (texto: string) => Promise<Resultado>
}

interface Aviso {
  readonly texto: string
  readonly error?: boolean
  readonly deshacer?: () => Promise<Resultado>
  /** Lo que se acaba de cerrar se puede contar: cómo terminó o cómo quedó. */
  readonly contar?: Contar
  readonly abrir?: string
}

interface Avisos {
  readonly avisar: (aviso: Aviso) => void
  /** Guarda el estado de una tarea y avisa. Devuelve si se pudo. `sinHacer`: sus asignaciones pendientes. */
  readonly pasarA: (id: string, desde: TaskStatus, hacia: TaskStatus, sinHacer?: number) => Promise<boolean>
}

const Contexto = createContext<Avisos | null>(null)

export const useAvisos = (): Avisos => {
  const avisos = useContext(Contexto)
  if (avisos === null) throw new Error('falta AvisosDeTareas')
  return avisos
}

const guardarEstado = async (id: string, estado: TaskStatus): Promise<Resultado> => {
  const form = new FormData()
  form.set('id', id)
  form.set('campo', 'estado')
  form.set('valor', estado)
  return editarCampo(null, form)
}

const contarTarea = async (id: string, texto: string): Promise<Resultado> => {
  const form = new FormData()
  form.set('id', id)
  form.set('comentario', texto)
  try {
    await comentar(form)
    return { ok: true }
  } catch {
    return { ok: false, error: 'No se pudo guardar la nota. Probá de nuevo desde la tarea.' }
  }
}

function FormularioDeContar({ contar, alTerminar }: { readonly contar: Contar; readonly alTerminar: (aviso: Aviso | null) => void }) {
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
          const texto = form.get('comentario')
          const r = await contar.guardar(typeof texto === 'string' ? texto : '')
          alTerminar(r?.ok === false ? { texto: r.error, error: true } : { texto: 'Guardado en la historia.' })
        })
      }}
    >
      <input name="comentario" required maxLength={2000} autoFocus aria-label={contar.etiqueta} placeholder={`${contar.etiqueta}…`} />
      <button type="submit" disabled={enviando}>
        Guardar
      </button>
    </form>
  )
}

export function AvisosDeTareas({ children }: { readonly children: ReactNode }) {
  const [aviso, setAviso] = useState<Aviso | null>(null)
  const [contando, setContando] = useState<Contar | null>(null)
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
      pasarA: async (id, desde, hacia, sinHacer = 0) => {
        const r = await guardarEstado(id, hacia)
        const deshacer = () => guardarEstado(id, desde)
        if (r?.ok === false) avisar({ texto: r.error, error: true })
        else if (hacia === 'HECHA') {
          const quedan = sinHacer === 0 ? '' : sinHacer === 1 ? ' Quedó 1 asignación sin hacer.' : ` Quedaron ${String(sinHacer)} asignaciones sin hacer.`
          avisar({
            texto: `Tarea hecha.${quedan}`,
            deshacer,
            contar: { etiqueta: 'Contar cómo terminó', guardar: (texto) => contarTarea(id, texto) },
          })
        } else if (desde === 'HECHA') avisar({ texto: 'Tarea reabierta.', deshacer })
        return r?.ok !== false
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
            <FormularioDeContar
              contar={contando}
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
                    const r = await deshacer()
                    setAviso(r?.ok === false ? { texto: r.error, error: true } : null)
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
                {contar.etiqueta}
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
