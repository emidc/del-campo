'use client'

// Un desplegable para formularios con el aspecto de los filtros de Renovaciones: un botón
// que muestra lo elegido y abre una lista. Lo elegido viaja en un campo oculto con `name`.
// Con muchas opciones, arriba aparece un buscador. Con `enviarAlElegir`, elegir envía el
// formulario (por ejemplo, cambiar el responsable).

import { useEffect, useId, useMemo, useRef, useState } from 'react'

import { Retrato } from './Retrato'

export interface OpcionDesplegable {
  readonly valor: string
  readonly etiqueta: string
  /** Las opciones con el mismo grupo van juntas, bajo ese título, en el orden en que llegan. */
  readonly grupo?: string | undefined
  /** Un integrante del equipo: se muestra su foto o sus iniciales. */
  readonly retrato?: { readonly usuario: string; readonly conFoto: boolean } | undefined
}

/** Desde cuántas opciones aparece el buscador. */
const CON_BUSCADOR = 10

const sinTildes = (texto: string): string =>
  texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()

export function Desplegable({
  name,
  etiqueta,
  opciones,
  valor: inicial = '',
  vacio,
  id,
  prefijo,
  enviarAlElegir = false,
  onCambio,
  variante = 'campo',
  alDerecha = false,
}: {
  readonly name: string
  /** El nombre accesible del control, si no hay un `<label htmlFor={id}>`. */
  readonly etiqueta: string
  readonly opciones: readonly OpcionDesplegable[]
  readonly valor?: string
  /** La opción sin valor («Nadie», «Sin responsable»); sin ella no se puede dejar vacío. */
  readonly vacio?: string
  /** Para asociar un `<label htmlFor>` al botón. */
  readonly id?: string
  /** Un rótulo corto dentro del botón, antes del valor («Lo atiende»). */
  readonly prefijo?: string
  readonly enviarAlElegir?: boolean
  readonly onCambio?: (valor: string) => void
  /** `campo`: como un campo de formulario. `pastilla`: como los filtros de Renovaciones. */
  readonly variante?: 'campo' | 'pastilla'
  /** La lista se abre hacia la izquierda, para un desplegable pegado al borde derecho. */
  readonly alDerecha?: boolean
}) {
  const [valor, setValor] = useState(inicial)
  const [abierto, setAbierto] = useState(false)
  const [consulta, setConsulta] = useState('')
  const raiz = useRef<HTMLDivElement>(null)
  const boton = useRef<HTMLButtonElement>(null)
  const oculto = useRef<HTMLInputElement>(null)
  const buscador = useRef<HTMLInputElement>(null)
  const lista = useId()
  const conBuscador = opciones.length >= CON_BUSCADOR

  const todas = useMemo(
    () => (vacio === undefined ? opciones : [{ valor: '', etiqueta: vacio }, ...opciones]),
    [opciones, vacio],
  )
  const visibles = useMemo(() => {
    const q = sinTildes(consulta.trim())
    return q === '' ? todas : todas.filter((o) => o.valor !== '' && sinTildes(o.etiqueta).includes(q))
  }, [todas, consulta])
  const elegida = todas.find((o) => o.valor === valor)

  const opcionesDelMenu = (): HTMLButtonElement[] => [...(raiz.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? [])]

  useEffect(() => {
    if (!abierto) return
    if (conBuscador) buscador.current?.focus()
    else (opcionesDelMenu().find((o) => o.getAttribute('aria-selected') === 'true') ?? opcionesDelMenu()[0])?.focus()
    const fuera = (e: PointerEvent) => {
      if (e.target instanceof Node && raiz.current?.contains(e.target) !== true) setAbierto(false)
    }
    document.addEventListener('pointerdown', fuera)
    return () => {
      document.removeEventListener('pointerdown', fuera)
    }
  }, [abierto, conBuscador])

  const cerrar = (volver = true) => {
    setAbierto(false)
    setConsulta('')
    if (volver) boton.current?.focus()
  }

  const elegir = (nuevo: string) => {
    setValor(nuevo)
    if (oculto.current !== null) oculto.current.value = nuevo
    cerrar()
    onCambio?.(nuevo)
    if (enviarAlElegir && nuevo !== valor) oculto.current?.form?.requestSubmit()
  }

  const mover = (desde: HTMLElement, paso: number | 'inicio' | 'fin') => {
    const todasLasOpciones = opcionesDelMenu()
    if (todasLasOpciones.length === 0) return
    const actual = todasLasOpciones.indexOf(desde as HTMLButtonElement)
    const siguiente =
      paso === 'inicio' ? 0 : paso === 'fin' ? todasLasOpciones.length - 1 : Math.min(Math.max(actual + paso, 0), todasLasOpciones.length - 1)
    todasLasOpciones[actual === -1 && typeof paso === 'number' ? (paso > 0 ? 0 : todasLasOpciones.length - 1) : siguiente]?.focus()
  }

  let grupoAnterior: string | undefined

  return (
    <div
      ref={raiz}
      className={`filtro desplegable${variante === 'pastilla' ? ' desplegable--pastilla' : ''}${alDerecha ? ' desplegable--derecha' : ''}${abierto ? ' filtro--abierto' : ''}`}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && abierto) {
          e.preventDefault()
          e.stopPropagation()
          cerrar()
        }
      }}
    >
      <input ref={oculto} type="hidden" name={name} value={valor} />
      <button
        ref={boton}
        id={id}
        type="button"
        className="filtro__boton desplegable__boton"
        aria-haspopup="listbox"
        aria-expanded={abierto}
        aria-controls={lista}
        aria-label={id === undefined ? `${etiqueta}: ${elegida?.etiqueta ?? 'sin elegir'}` : undefined}
        onClick={() => {
          setAbierto((a) => !a)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            setAbierto(true)
          }
        }}
      >
        {prefijo === undefined ? null : <span className="filtro__etiqueta">{prefijo}</span>}
        {elegida?.retrato === undefined ? null : (
          <Retrato usuario={elegida.retrato.usuario} nombre={elegida.etiqueta} conFoto={elegida.retrato.conFoto} tamano={20} />
        )}
        <span className={elegida === undefined || elegida.valor === '' ? 'filtro__valor desplegable__vacio' : 'filtro__valor'}>
          {elegida?.etiqueta ?? 'Elegí una opción'}
        </span>
        <svg className="filtro__flecha" viewBox="0 0 12 12" aria-hidden="true">
          <path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {abierto ? (
        <div className="filtro__menu desplegable__menu">
          {conBuscador ? (
            <input
              ref={buscador}
              type="search"
              className="desplegable__buscador"
              placeholder="Buscar…"
              aria-label={`Buscar en ${etiqueta}`}
              aria-controls={lista}
              value={consulta}
              onChange={(e) => {
                setConsulta(e.target.value)
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault()
                  opcionesDelMenu()[0]?.focus()
                } else if (e.key === 'Enter') {
                  e.preventDefault()
                  const [primera] = visibles
                  if (primera !== undefined) elegir(primera.valor)
                }
              }}
            />
          ) : null}
          <div id={lista} role="listbox" aria-label={etiqueta} className="desplegable__lista">
            {visibles.length === 0 ? <p className="filtro__nada">No hay coincidencias.</p> : null}
            {visibles.map((o) => {
              const titulo = o.grupo !== undefined && o.grupo !== grupoAnterior ? o.grupo : null
              grupoAnterior = o.grupo
              return (
                <div key={o.valor === '' ? '·vacío' : o.valor} role="presentation">
                  {titulo === null ? null : (
                    <p className="desplegable__grupo" role="presentation">
                      {titulo}
                    </p>
                  )}
                  <button
                    type="button"
                    role="option"
                    aria-selected={o.valor === valor}
                    className={`filtro__opcion desplegable__opcion${o.valor === valor ? ' filtro__opcion--activa' : ''}`}
                    onClick={() => {
                      elegir(o.valor)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowDown') mover(e.currentTarget, 1)
                      else if (e.key === 'ArrowUp') {
                        if (conBuscador && opcionesDelMenu()[0] === e.currentTarget) buscador.current?.focus()
                        else mover(e.currentTarget, -1)
                      } else if (e.key === 'Home') mover(e.currentTarget, 'inicio')
                      else if (e.key === 'End') mover(e.currentTarget, 'fin')
                      else if (e.key === 'Tab') {
                        cerrar(false)
                        return
                      } else return
                      e.preventDefault()
                    }}
                  >
                    {o.retrato === undefined ? (
                      <span className="filtro__marca" aria-hidden="true" />
                    ) : (
                      <Retrato usuario={o.retrato.usuario} nombre={o.etiqueta} conFoto={o.retrato.conFoto} tamano={22} />
                    )}
                    <span className="filtro__texto">{o.etiqueta}</span>
                  </button>
                </div>
              )
            })}
          </div>
        </div>
      ) : null}
    </div>
  )
}
