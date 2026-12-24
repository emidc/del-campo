'use client'

// «Gestores» de una compañía: quienes llevan los siniestros en la compañía, con su teléfono y
// su mail. El + abre el formulario; el lápiz, la edición con Eliminar. Abajo, plegados, los que
// ya aparecen en los siniestros de la compañía (como interlocutores o en los correos): «Agregar»
// los suma con un clic, el lápiz abre el formulario con sus datos para corregirlos antes.

import { useActionState, useEffect, useRef, useState } from 'react'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import type { Resultado } from '@/app/_componentes/Edicion'
import { BotonLapiz } from '@/app/_componentes/Edicion'
import { IconoCorreo, IconoMas, IconoPapelera, IconoTelefono } from '@/app/_componentes/Iconos'

import { borrarGestorDeCompania, guardarGestorDeCompania } from './acciones-gestores'
import { BotonCopiar } from './ValorOculto'

export interface GestorDeFicha {
  readonly id: string
  readonly nombre: string
  readonly telefono: string | null
  readonly mail: string | null
}

export interface GestorSugerido {
  readonly nombre: string
  readonly telefono: string | null
  readonly mail: string | null
  /** «En 3 siniestros · último el 12/12/2026», ya armado. */
  readonly detalle: string
}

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

/** Los campos de un gestor, para sumarlo o editarlo. `inicial` precarga una sugerencia. */
function FormularioDeGestor({
  parte,
  gestor,
  inicial,
  onCancelar,
}: {
  readonly parte: string
  readonly gestor?: GestorDeFicha
  readonly inicial?: Omit<GestorDeFicha, 'id'>
  readonly onCancelar: () => void
}) {
  const [estado, guardar] = useActionState(guardarGestorDeCompania, null)
  const [estadoBorrado, borrar] = useActionState(borrarGestorDeCompania, null)
  const [confirmando, setConfirmando] = useState(false)
  useCerrarAlGuardar(estado, onCancelar)
  const datos = gestor ?? inicial
  const clave = gestor?.id ?? 'nuevo'
  return (
    <div className="portal-compania__edicion">
      <form action={guardar} className="portal-compania__formulario" autoComplete="off">
        <input type="hidden" name="parte" value={parte} />
        {gestor === undefined ? null : <input type="hidden" name="gestor" value={gestor.id} />}
        <div className="campo portal-compania__ancho">
          <label htmlFor={`gestor-nombre-${clave}`}>Nombre</label>
          <input
            id={`gestor-nombre-${clave}`}
            name="nombre"
            required
            maxLength={120}
            defaultValue={datos?.nombre ?? ''}
            placeholder="Nombre y apellido"
            autoFocus
            onKeyDown={(e) => {
              if (e.key === 'Escape') onCancelar()
            }}
          />
        </div>
        <div className="campo">
          <label htmlFor={`gestor-telefono-${clave}`}>Teléfono</label>
          <input
            id={`gestor-telefono-${clave}`}
            name="telefono"
            type="tel"
            maxLength={60}
            defaultValue={datos?.telefono ?? ''}
            placeholder="261 555-1234 int. 12"
          />
        </div>
        <div className="campo">
          <label htmlFor={`gestor-mail-${clave}`}>Mail</label>
          <input
            id={`gestor-mail-${clave}`}
            name="mail"
            type="email"
            maxLength={200}
            defaultValue={datos?.mail ?? ''}
            placeholder="nombre@compania.com.ar"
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
      {gestor === undefined ? null : confirmando ? (
        <form action={borrar} className="fila">
          <input type="hidden" name="parte" value={parte} />
          <input type="hidden" name="gestor" value={gestor.id} />
          <span className="meta">¿Eliminar a {gestor.nombre} de los gestores?</span>
          <button type="button" className="boton boton--secundario boton--chico" onClick={() => { setConfirmando(false); }}>
            No
          </button>
          <BotonEnviar className="boton--secundario boton--chico boton--peligro-suave">Sí, eliminar</BotonEnviar>
          <MensajeDeError estado={estadoBorrado} />
        </form>
      ) : (
        <div className="fila">
          <button type="button" className="boton boton--secundario boton--chico boton--peligro-suave" onClick={() => { setConfirmando(true); }}>
            <IconoPapelera /> Eliminar gestor
          </button>
        </div>
      )}
    </div>
  )
}

/** Teléfono y mail de un gestor: se tocan para llamar o escribir, y se copian. */
function DatosDeContacto({ nombre, telefono, mail }: { readonly nombre: string; readonly telefono: string | null; readonly mail: string | null }) {
  if (telefono === null && mail === null) return <p className="meta">Sin teléfono ni mail.</p>
  return (
    <ul className="gestores__datos">
      {telefono === null ? null : (
        <li>
          <IconoTelefono />
          <a href={`tel:${telefono.replace(/[^\d+]/g, '')}`}>{telefono}</a>
          <BotonCopiar etiqueta={`Copiar el teléfono de ${nombre}`} copiar={() => navigator.clipboard.writeText(telefono)} />
        </li>
      )}
      {mail === null ? null : (
        <li>
          <IconoCorreo />
          <a href={`mailto:${mail}`}>{mail}</a>
          <BotonCopiar etiqueta={`Copiar el mail de ${nombre}`} copiar={() => navigator.clipboard.writeText(mail)} />
        </li>
      )}
    </ul>
  )
}

function FilaDeGestor({ parte, gestor }: { readonly parte: string; readonly gestor: GestorDeFicha }) {
  const [editando, setEditando] = useState(false)
  if (editando)
    return (
      <li>
        <FormularioDeGestor parte={parte} gestor={gestor} onCancelar={() => { setEditando(false); }} />
      </li>
    )
  return (
    <li className="editable">
      <div className="editable__valor">
        <span className="nombre">{gestor.nombre}</span>
        <BotonLapiz etiqueta={`Editar a ${gestor.nombre}`} onClick={() => { setEditando(true); }} />
      </div>
      <DatosDeContacto nombre={gestor.nombre} telefono={gestor.telefono} mail={gestor.mail} />
    </li>
  )
}

/** Una sugerencia: «Agregar» la guarda tal cual; el lápiz abre el formulario con sus datos. */
function FilaSugerida({ parte, sugerido }: { readonly parte: string; readonly sugerido: GestorSugerido }) {
  const [revisando, setRevisando] = useState(false)
  const [estado, agregar] = useActionState(guardarGestorDeCompania, null)
  if (revisando)
    return (
      <li>
        <FormularioDeGestor parte={parte} inicial={sugerido} onCancelar={() => { setRevisando(false); }} />
      </li>
    )
  return (
    <li className="gestores__sugerido">
      <div className="gestores__sugerido-datos">
        <span className="nombre">{sugerido.nombre}</span>
        {sugerido.telefono === null ? null : <span className="gestores__sugerido-contacto">{sugerido.telefono}</span>}
        {sugerido.mail === null ? null : <span className="gestores__sugerido-contacto">{sugerido.mail}</span>}
        <span className="meta">{sugerido.detalle}</span>
      </div>
      <span className="fila-acciones">
        <BotonLapiz etiqueta={`Revisar los datos de ${sugerido.nombre} antes de agregarlo`} onClick={() => { setRevisando(true); }} />
        <form action={agregar}>
          <input type="hidden" name="parte" value={parte} />
          <input type="hidden" name="nombre" value={sugerido.nombre} />
          <input type="hidden" name="telefono" value={sugerido.telefono ?? ''} />
          <input type="hidden" name="mail" value={sugerido.mail ?? ''} />
          <BotonEnviar className="boton--chico">Agregar</BotonEnviar>
        </form>
      </span>
      <MensajeDeError estado={estado} />
    </li>
  )
}

export function TarjetaDeGestores({
  parte,
  gestores,
  sugeridos,
}: {
  readonly parte: string
  readonly gestores: readonly GestorDeFicha[]
  readonly sugeridos: readonly GestorSugerido[]
}) {
  const [abierto, setAbierto] = useState(false)
  return (
    <section className="tarjeta portal-compania gestores" id="gestores">
      <div className="encabezado-tarjeta">
        <h2>Gestores</h2>
        {abierto ? null : (
          <button
            type="button"
            className="boton-icono boton-icono--agregar"
            onClick={() => { setAbierto(true); }}
            aria-label="Agregar un gestor"
            title="Agregar un gestor"
          >
            <IconoMas />
          </button>
        )}
      </div>
      {abierto ? <FormularioDeGestor parte={parte} onCancelar={() => { setAbierto(false); }} /> : null}
      {gestores.length === 0 ? (
        abierto ? null : (
          <p className="meta">
            Ninguno cargado. Con el + se suma quien lleva los siniestros en la compañía; después se elige al sumar el
            interlocutor «Gestor» de un siniestro.
          </p>
        )
      ) : (
        <ul className="lista">
          {gestores.map((g) => (
            <FilaDeGestor key={g.id} parte={parte} gestor={g} />
          ))}
        </ul>
      )}
      {sugeridos.length === 0 ? null : (
        <details className="gestores__sugeridos" open={gestores.length === 0}>
          <summary>
            {sugeridos.length === 1 ? '1 aparece' : `${String(sugeridos.length)} aparecen`} en los siniestros de la compañía
          </summary>
          <p className="meta">Salen de los interlocutores y de los correos de sus siniestros. Revisalos antes de agregarlos.</p>
          <ul className="lista">
            {sugeridos.map((s) => (
              <FilaSugerida key={s.mail ?? s.nombre} parte={parte} sugerido={s} />
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}
