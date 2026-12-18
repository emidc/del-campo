'use client'

// Un dato guardado cifrado (la contraseña de un portal, el número de una tarjeta o un CBU). No
// viaja con la página: se pide al servidor al tocar Ver o Copiar, y cada pedido queda
// registrado. Ver lo muestra 30 segundos; Copiar copia el dato tal cual.

import { useEffect, useRef, useState } from 'react'

import { IconoCopiar } from '@/app/_componentes/Iconos'

export type ValorPedido = { readonly ok: true; readonly valor: string } | { readonly ok: false; readonly error: string }

const SEGUNDOS_A_LA_VISTA = 30

/** Copia al portapapeles. Con el texto todavía en camino usa `ClipboardItem`, que Safari exige para copiar después de esperar. */
const alPortapapeles = (texto: Promise<string>): Promise<void> =>
  typeof ClipboardItem !== 'undefined' && typeof navigator.clipboard.write === 'function'
    ? navigator.clipboard.write([new ClipboardItem({ 'text/plain': texto.then((t) => new Blob([t], { type: 'text/plain' })) })])
    : texto.then((t) => navigator.clipboard.writeText(t))

/** El botón que copia un valor y avisa «Copiado» por dos segundos. */
export function BotonCopiar({ etiqueta, copiar }: { readonly etiqueta: string; readonly copiar: () => Promise<void> }) {
  const [copiado, setCopiado] = useState(false)
  return (
    <button
      type="button"
      className="boton-icono valor-oculto__boton"
      aria-label={etiqueta}
      title={etiqueta}
      onClick={() => {
        void copiar().then(
          () => {
            setCopiado(true)
            setTimeout(() => {
              setCopiado(false)
            }, 2000)
          },
          // El motivo ya quedó a la vista en la fila.
          () => undefined,
        )
      }}
    >
      {copiado ? 'Copiado' : <IconoCopiar />}
    </button>
  )
}

/** El dato oculto, con Ver (30 segundos) y Copiar. Las dos lo piden al servidor con `pedir`. */
export function ValorOculto({
  pedir,
  etiquetaCopiar,
  oculto = '••••••••',
  mostrar = (valor) => valor,
}: {
  readonly pedir: () => Promise<ValorPedido>
  readonly etiquetaCopiar: string
  /** Lo que se ve mientras está oculto. */
  readonly oculto?: string
  /** Cómo se lee el dato a la vista; se copia sin este formato. */
  readonly mostrar?: (valor: string) => string
}) {
  const [visible, setVisible] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pidiendo, setPidiendo] = useState(false)
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (temporizador.current !== null) clearTimeout(temporizador.current)
    },
    [],
  )

  const ocultar = () => {
    if (temporizador.current !== null) clearTimeout(temporizador.current)
    temporizador.current = null
    setVisible(null)
  }

  const ver = async () => {
    setError(null)
    setPidiendo(true)
    const pedido = await pedir()
    setPidiendo(false)
    if (!pedido.ok) {
      setError(pedido.error)
      return
    }
    setVisible(pedido.valor)
    temporizador.current = setTimeout(ocultar, SEGUNDOS_A_LA_VISTA * 1000)
  }

  const copiar = async (): Promise<void> => {
    setError(null)
    const fallo: { motivo: string | null } = { motivo: null }
    const pedido: Promise<ValorPedido> = visible === null ? pedir() : Promise.resolve({ ok: true, valor: visible })
    const texto = pedido.then((p) => {
      if (p.ok) return p.valor
      fallo.motivo = p.error
      throw new Error(p.error)
    })
    try {
      await alPortapapeles(texto)
    } catch (e) {
      setError(fallo.motivo ?? 'No se pudo copiar. Tocá Ver y copialo a mano.')
      throw e
    }
  }

  return (
    <>
      <span className="valor-oculto">
        <code className={visible === null ? 'valor-oculto__oculto' : undefined} aria-live="polite">
          {visible === null ? oculto : mostrar(visible)}
        </code>
        <button
          type="button"
          className="boton-icono valor-oculto__boton"
          disabled={pidiendo}
          onClick={() => {
            if (visible === null) void ver()
            else ocultar()
          }}
        >
          {visible === null ? 'Ver' : 'Ocultar'}
        </button>
        <BotonCopiar etiqueta={etiquetaCopiar} copiar={copiar} />
      </span>
      {error === null ? null : (
        <span className="error-en-fila" role="alert">
          {error}
        </span>
      )}
    </>
  )
}
