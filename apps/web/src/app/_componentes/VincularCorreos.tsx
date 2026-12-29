'use client'

// El «+» de Correos: un modal con un buscador. Al abrirse muestra los correos del cliente; un
// clic en «Vincular» deja el correo en el cliente y en la gestión. Queda abierto, para sumar
// varios seguidos.

import type { CorreoParaVincular, EstadoDeGmail, ResultadoDeBusqueda, ResultadoDeVincular } from '@del-campo/api'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'

import { buscarCorreos, vincularAGestion } from '@/app/correos/vincular-acciones'
import { instante } from '@/lib/formato'

import { CabeceraDeDialogo } from './CabeceraDeDialogo'
import { IconoMas } from './Iconos'

// El mismo tope que aplica el servidor (`correo/recientes.ts`).
const BUSQUEDA_MAXIMA = 200

const AVISOS_DE_GMAIL: Readonly<Record<Exclude<EstadoDeGmail, 'OK'>, string>> = {
  SIN_CONFIGURAR: 'El correo no está configurado en este entorno: se ven sólo los ya guardados en Broker OS.',
  SIN_CONECTAR: 'Para buscar también en tu Gmail, conectalo. Por ahora se ven sólo los ya guardados en Broker OS.',
  RECONECTAR: 'Google cortó el permiso de tu Gmail. Hasta que lo reconectes se ven sólo los ya guardados en Broker OS.',
  ERROR: 'No se pudo leer tu Gmail. Se ven sólo los ya guardados en Broker OS.',
}

const FALLOS: Readonly<Record<Exclude<ResultadoDeVincular, 'VINCULADO'>, string>> = {
  OTRO_CLIENTE: 'Ese correo está vinculado a otro cliente. Podés cambiarlo desde el hilo, en Comunicación.',
  QUITADO: 'Ese correo se había quitado de Broker OS y no se vuelve a guardar.',
  VACIO: 'Ese hilo sólo tiene borradores.',
  ERROR: 'No se pudo vincular. Probá de nuevo en un momento.',
  SIN_CONFIGURAR: 'El correo no está configurado en este entorno.',
  SIN_CONECTAR: 'Tu Gmail no está conectado.',
  RECONECTAR: 'Google cortó el permiso de tu Gmail: reconectalo desde Comunicación.',
}

const clave = (c: CorreoParaVincular): string => `${c.origen}-${c.id}`

export function VincularCorreos({ gestion }: { readonly gestion: string }) {
  const dialogo = useRef<HTMLDialogElement>(null)
  const pedido = useRef(0)
  const [abierto, setAbierto] = useState(false)
  const [buscado, setBuscado] = useState('')
  const [resultado, setResultado] = useState<ResultadoDeBusqueda | 'BUSCANDO' | 'ERROR'>('BUSCANDO')
  const [vinculados, setVinculados] = useState<ReadonlySet<string>>(new Set())
  const [vinculando, setVinculando] = useState<string | null>(null)
  const [fallo, setFallo] = useState<string | null>(null)

  const buscar = (texto: string): void => {
    // Si llega tarde una búsqueda anterior, no pisa la última.
    const este = ++pedido.current
    setBuscado(texto)
    setFallo(null)
    setResultado('BUSCANDO')
    buscarCorreos(gestion, texto).then(
      (r) => {
        if (este === pedido.current) setResultado(r)
      },
      () => {
        if (este === pedido.current) setResultado('ERROR')
      },
    )
  }

  const vincular = async (c: CorreoParaVincular): Promise<void> => {
    setVinculando(clave(c))
    setFallo(null)
    try {
      const r = await vincularAGestion(gestion, c.origen, c.id)
      if (r === 'VINCULADO') setVinculados((v) => new Set([...v, clave(c)]))
      else setFallo(FALLOS[r])
    } catch {
      setFallo(FALLOS.ERROR)
    }
    setVinculando(null)
  }

  useEffect(() => {
    if (abierto) dialogo.current?.showModal()
    else dialogo.current?.close()
  }, [abierto])

  const cerrar = (): void => {
    pedido.current++
    setAbierto(false)
  }

  const accion = (c: CorreoParaVincular) => {
    if (c.situacion === 'VINCULADO' || vinculados.has(clave(c))) return <span className="para-vincular__listo">Vinculado</span>
    if (c.situacion === 'QUITADO') return <span className="meta">Quitado de Broker OS</span>
    if (c.situacion === 'OTRO_CLIENTE') return <Link href={`/correos/${c.id}`}>Ver el hilo</Link>
    return (
      <button
        type="button"
        className="boton boton--secundario boton--chico"
        disabled={vinculando !== null}
        aria-label={`Vincular «${c.asunto}»`}
        onClick={() => void vincular(c)}
      >
        {vinculando === clave(c) ? 'Vinculando…' : c.situacion === 'OTRA_GESTION' ? 'Traer acá' : 'Vincular'}
      </button>
    )
  }

  return (
    <>
      <button
        type="button"
        className="actividad__nota-nueva"
        aria-label="Vincular un correo"
        title="Vincular un correo"
        onClick={() => {
          setVinculados(new Set())
          setAbierto(true)
          buscar('')
        }}
      >
        <IconoMas />
      </button>
      <dialog ref={dialogo} className="dialogo dialogo--ancho" onClose={cerrar} aria-label="Vincular correos">
        {abierto ? (
          <>
            <CabeceraDeDialogo titulo="Vincular correos" cerrar="Cerrar" onCerrar={cerrar} />
            <form
              className="para-vincular__buscar"
              role="search"
              onSubmit={(e) => {
                e.preventDefault()
                const texto = new FormData(e.currentTarget).get('q')
                buscar(typeof texto === 'string' ? texto.trim() : '')
              }}
            >
              <input name="q" type="search" maxLength={BUSQUEDA_MAXIMA} placeholder="Nombre, mail o asunto" aria-label="Buscar correos" autoFocus />
              <button type="submit" className="boton boton--chico">
                Buscar
              </button>
            </form>
            {fallo === null ? null : (
              <p className="estado estado--aviso" role="alert">
                {fallo}
              </p>
            )}
            {resultado === 'BUSCANDO' ? (
              <p className="meta" role="status">
                Buscando…
              </p>
            ) : resultado === 'ERROR' ? (
              <p className="estado estado--aviso" role="alert">
                No se pudo buscar. Probá de nuevo en un momento.
              </p>
            ) : (
              <>
                {resultado.gmail === 'OK' ? null : (
                  <p className="estado estado--aviso">
                    {AVISOS_DE_GMAIL[resultado.gmail]}{' '}
                    {resultado.gmail === 'SIN_CONECTAR' || resultado.gmail === 'RECONECTAR' ? <Link href="/comunicacion">Ir a Comunicación</Link> : null}
                  </p>
                )}
                {resultado.correos.length === 0 ? (
                  <p className="meta">{buscado === '' ? 'No hay correos de este cliente. Buscá por nombre, mail o asunto.' : 'Ningún correo coincide con la búsqueda.'}</p>
                ) : (
                  <ul className="para-vincular">
                    {resultado.correos.map((c) => (
                      <li key={clave(c)}>
                        <div className="para-vincular__correo">
                          <strong>{c.asunto === '' ? '(sin asunto)' : c.asunto}</strong>
                          <span className="meta">
                            {c.de} · {instante(c.fecha)}
                            {c.correos > 1 ? ` · ${String(c.correos)} correos` : ''}
                          </span>
                          {c.donde !== null && !vinculados.has(clave(c)) ? (
                            <span className="meta">
                              {c.situacion === 'OTRO_CLIENTE' ? 'De otro cliente' : 'En otra gestión'}: {c.donde}
                            </span>
                          ) : (
                            <span className="meta para-vincular__fragmento">{c.fragmento}</span>
                          )}
                        </div>
                        {accion(c)}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
            <p className="meta">Lo que vincules lo ve todo el equipo, en esta gestión y en la ficha del cliente.</p>
          </>
        ) : null}
      </dialog>
    </>
  )
}
