'use client'

// «Accesos al portal» de una compañía: el usuario de cada productor para el portal web de la
// compañía. La contraseña no viaja con la página: se pide al tocar Ver o Copiar, y cada pedido
// queda registrado. Ver la muestra 30 segundos. El lápiz abre la edición, con Eliminar.

import { useActionState, useEffect, useRef, useState } from 'react'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import type { Resultado } from '@/app/_componentes/Edicion'
import { BotonLapiz } from '@/app/_componentes/Edicion'
import { IconoCopiar, IconoMas, IconoPapelera } from '@/app/_componentes/Iconos'

import type { ContrasenaPedida } from './acciones-portales'
import { borrarAccesoAlPortal, guardarAccesoAlPortal, pedirContrasena } from './acciones-portales'

export interface AccesoDeFicha {
  readonly id: string
  readonly productor: string
  readonly usuario: string
  readonly codigo: string | null
  readonly portal: string | null
  readonly conContrasena: boolean
  /** «Contraseña cambiada el 12/11/2026 por Victoria Gonzalez», ya armado; `null` sin contraseña. */
  readonly cambio: string | null
}

const SEGUNDOS_A_LA_VISTA = 30

const useCerrarAlGuardar = (estado: Resultado, cerrar: () => void): void => {
  const ultimo = useRef<Resultado>(null)
  useEffect(() => {
    if (estado !== ultimo.current && estado?.ok === true) cerrar()
    ultimo.current = estado
  }, [estado, cerrar])
}

const MensajeDeError = ({ estado }: { readonly estado: Resultado }) =>
  estado?.ok === false ? (
    <p className="error-en-fila" role="alert">
      {estado.error}
    </p>
  ) : null

/** Copia al portapapeles. Con el texto todavía en camino usa `ClipboardItem`, que Safari exige para copiar después de esperar. */
const alPortapapeles = (texto: Promise<string>): Promise<void> =>
  typeof ClipboardItem !== 'undefined' && typeof navigator.clipboard.write === 'function'
    ? navigator.clipboard.write([new ClipboardItem({ 'text/plain': texto.then((t) => new Blob([t], { type: 'text/plain' })) })])
    : texto.then((t) => navigator.clipboard.writeText(t))

/** El botón que copia un valor y avisa «Copiado» por dos segundos. */
function BotonCopiar({ etiqueta, copiar }: { readonly etiqueta: string; readonly copiar: () => Promise<void> }) {
  const [copiado, setCopiado] = useState(false)
  return (
    <button
      type="button"
      className="boton-icono portal-compania__copiar"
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

/** La contraseña oculta, con Ver (30 segundos) y Copiar. Las dos la piden al servidor. */
function Contrasena({ parte, acceso }: { readonly parte: string; readonly acceso: AccesoDeFicha }) {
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
    const pedida = await pedirContrasena(parte, acceso.id)
    setPidiendo(false)
    if (!pedida.ok) {
      setError(pedida.error)
      return
    }
    setVisible(pedida.contrasena)
    temporizador.current = setTimeout(ocultar, SEGUNDOS_A_LA_VISTA * 1000)
  }

  const copiar = async (): Promise<void> => {
    setError(null)
    const fallo: { motivo: string | null } = { motivo: null }
    const pedida: Promise<ContrasenaPedida> = visible === null ? pedirContrasena(parte, acceso.id) : Promise.resolve({ ok: true, contrasena: visible })
    const texto = pedida.then((p) => {
      if (p.ok) return p.contrasena
      fallo.motivo = p.error
      throw new Error(p.error)
    })
    try {
      await alPortapapeles(texto)
    } catch (e) {
      setError(fallo.motivo ?? 'No se pudo copiar. Tocá Ver y copiala a mano.')
      throw e
    }
  }

  return (
    <>
      <span className="portal-compania__valor">
        <code className={visible === null ? 'portal-compania__oculta' : undefined} aria-live="polite">
          {visible ?? '••••••••'}
        </code>
        <button
          type="button"
          className="boton-icono portal-compania__ver"
          disabled={pidiendo}
          onClick={() => {
            if (visible === null) void ver()
            else ocultar()
          }}
        >
          {visible === null ? 'Ver' : 'Ocultar'}
        </button>
        <BotonCopiar etiqueta={`Copiar la contraseña de ${acceso.productor}`} copiar={copiar} />
      </span>
      {error === null ? null : (
        <span className="error-en-fila" role="alert">
          {error}
        </span>
      )}
    </>
  )
}

/** Los campos de un acceso, para sumarlo o editarlo. */
function FormularioDeAcceso({
  parte,
  acceso,
  productores,
  conClave,
  onCancelar,
}: {
  readonly parte: string
  readonly acceso?: AccesoDeFicha
  readonly productores: readonly string[]
  readonly conClave: boolean
  readonly onCancelar: () => void
}) {
  const [estado, guardar] = useActionState(guardarAccesoAlPortal, null)
  const [estadoBorrado, borrar] = useActionState(borrarAccesoAlPortal, null)
  const [confirmando, setConfirmando] = useState(false)
  useCerrarAlGuardar(estado, onCancelar)
  const clave = acceso?.id ?? 'nuevo'
  const lista = `productores-${clave}`
  return (
    <div className="portal-compania__edicion">
      <form action={guardar} className="portal-compania__formulario" autoComplete="off">
        <input type="hidden" name="parte" value={parte} />
        {acceso === undefined ? null : <input type="hidden" name="acceso" value={acceso.id} />}
        <div className="campo">
          <label htmlFor={`productor-${clave}`}>Productor</label>
          <input id={`productor-${clave}`} name="productor" list={lista} required maxLength={80} defaultValue={acceso?.productor ?? ''} autoFocus />
          <datalist id={lista}>
            {productores.map((p) => (
              <option key={p} value={p} />
            ))}
          </datalist>
        </div>
        <div className="campo">
          <label htmlFor={`usuario-${clave}`}>Usuario</label>
          <input id={`usuario-${clave}`} name="usuario" required maxLength={200} defaultValue={acceso?.usuario ?? ''} autoComplete="off" spellCheck={false} />
        </div>
        <div className="campo">
          <label htmlFor={`contrasena-${clave}`}>{acceso?.conContrasena === true ? 'Contraseña nueva' : 'Contraseña'}</label>
          <input
            id={`contrasena-${clave}`}
            name="contrasena"
            type="password"
            maxLength={200}
            autoComplete="new-password"
            disabled={!conClave}
            placeholder={!conClave ? 'Falta PORTALES_KEY' : acceso?.conContrasena === true ? 'Vacía: queda la actual' : ''}
          />
        </div>
        <div className="campo">
          <label htmlFor={`codigo-${clave}`}>Código de productor</label>
          <input id={`codigo-${clave}`} name="codigo" maxLength={60} defaultValue={acceso?.codigo ?? ''} />
        </div>
        <div className="campo portal-compania__ancho">
          <label htmlFor={`portal-${clave}`}>Dirección del portal</label>
          <input
            id={`portal-${clave}`}
            name="portal"
            inputMode="url"
            maxLength={500}
            defaultValue={acceso?.portal ?? ''}
            placeholder="productores.compania.com.ar"
            spellCheck={false}
          />
        </div>
        <MensajeDeError estado={estado} />
        <div className="fila fila--fin portal-compania__ancho">
          <button type="button" className="boton boton--secundario boton--chico" onClick={onCancelar}>
            Cancelar
          </button>
          <BotonEnviar className="boton--chico">Guardar</BotonEnviar>
        </div>
      </form>
      {acceso === undefined ? null : confirmando ? (
        <form action={borrar} className="fila">
          <input type="hidden" name="parte" value={parte} />
          <input type="hidden" name="acceso" value={acceso.id} />
          <span className="meta">¿Eliminar el acceso de {acceso.productor} para siempre?</span>
          <button type="button" className="boton boton--secundario boton--chico" onClick={() => { setConfirmando(false); }}>
            No
          </button>
          <BotonEnviar className="boton--secundario boton--chico boton--peligro-suave">Sí, eliminar</BotonEnviar>
          <MensajeDeError estado={estadoBorrado} />
        </form>
      ) : (
        <div className="fila">
          <button type="button" className="boton boton--secundario boton--chico boton--peligro-suave" onClick={() => { setConfirmando(true); }}>
            <IconoPapelera /> Eliminar acceso
          </button>
        </div>
      )}
    </div>
  )
}

/** Un acceso: productor y código, usuario, contraseña oculta y enlace al portal. */
export function FilaDeAcceso({
  parte,
  acceso,
  productores,
  conClave,
}: {
  readonly parte: string
  readonly acceso: AccesoDeFicha
  readonly productores: readonly string[]
  readonly conClave: boolean
}) {
  const [editando, setEditando] = useState(false)
  if (editando)
    return (
      <li className="portal-compania__acceso">
        <FormularioDeAcceso parte={parte} acceso={acceso} productores={productores} conClave={conClave} onCancelar={() => { setEditando(false); }} />
      </li>
    )
  return (
    <li className="portal-compania__acceso editable">
      <div className="editable__valor">
        <span>
          <span className="nombre">{acceso.productor}</span>
          {acceso.codigo === null ? null : <span className="meta"> · Código {acceso.codigo}</span>}
        </span>
        <span className="fila-acciones">
          {acceso.portal === null ? null : (
            <a className="boton boton--secundario boton--chico" href={acceso.portal} target="_blank" rel="noopener noreferrer">
              Abrir portal
            </a>
          )}
          <BotonLapiz etiqueta={`Editar el acceso de ${acceso.productor}`} onClick={() => { setEditando(true); }} />
        </span>
      </div>
      <dl className="portal-compania__datos">
        <dt>Usuario</dt>
        <dd>
          <span className="portal-compania__valor">
            <code>{acceso.usuario}</code>
            <BotonCopiar etiqueta={`Copiar el usuario de ${acceso.productor}`} copiar={() => navigator.clipboard.writeText(acceso.usuario)} />
          </span>
        </dd>
        <dt>Contraseña</dt>
        <dd>{acceso.conContrasena ? <Contrasena parte={parte} acceso={acceso} /> : <span className="meta">Sin cargar</span>}</dd>
      </dl>
      {acceso.cambio === null ? null : <p className="meta">{acceso.cambio}</p>}
    </li>
  )
}

/** La tarjeta entera: el + abre arriba el formulario de un acceso nuevo; abajo, los cargados. */
export function TarjetaDePortal({
  parte,
  accesos,
  productores,
  conClave,
}: {
  readonly parte: string
  readonly accesos: readonly AccesoDeFicha[]
  readonly productores: readonly string[]
  readonly conClave: boolean
}) {
  const [abierto, setAbierto] = useState(false)
  return (
    <section className="tarjeta portal-compania" id="portal">
      <div className="encabezado-tarjeta">
        <h2>Accesos al portal</h2>
        {abierto ? null : (
          <button
            type="button"
            className="boton-icono boton-icono--agregar"
            onClick={() => { setAbierto(true); }}
            aria-label="Agregar el acceso de un productor"
            title="Agregar el acceso de un productor"
          >
            <IconoMas />
          </button>
        )}
      </div>
      {conClave ? null : (
        <p className="estado estado--aviso">Para guardar y ver contraseñas falta configurar PORTALES_KEY en Vercel.</p>
      )}
      {abierto ? (
        <FormularioDeAcceso parte={parte} productores={productores} conClave={conClave} onCancelar={() => { setAbierto(false); }} />
      ) : null}
      {accesos.length === 0 ? (
        abierto ? null : (
          <p className="meta">
            Ninguno cargado. Con el + se suma el usuario de cada productor: la contraseña queda cifrada y sólo se muestra al
            tocar Ver o Copiar.
          </p>
        )
      ) : (
        <ul className="lista">
          {accesos.map((a) => (
            <FilaDeAcceso key={a.id} parte={parte} acceso={a} productores={productores} conClave={conClave} />
          ))}
        </ul>
      )}
    </section>
  )
}
