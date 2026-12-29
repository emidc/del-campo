'use client'

// El alta: se busca primero entre los clientes y prospectos que ya están, para no cargarlos dos
// veces; si no aparece, se carga como prospecto.

import { useActionState, useEffect, useState } from 'react'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import { clientesQueCoinciden } from '@/app/tareas/acciones'

import { crear } from './acciones'

type Sugerido = Awaited<ReturnType<typeof clientesQueCoinciden>>[number]

export function NuevaOportunidad({
  coberturas,
  origenes,
  hoy,
  manana,
}: {
  readonly coberturas: readonly string[]
  readonly origenes: readonly (readonly [string, string])[]
  readonly hoy: string
  readonly manana: string
}) {
  const [texto, setTexto] = useState('')
  const [elegido, setElegido] = useState<Sugerido | null>(null)
  const [nuevo, setNuevo] = useState(false)
  const [persona, setPersona] = useState(false)
  const [encontrados, setEncontrados] = useState<readonly Sugerido[] | null>(null)
  const [estado, enviar] = useActionState(crear, null)

  useEffect(() => {
    if (texto.trim().length < 2) {
      setEncontrados(null)
      return
    }
    let vigente = true
    const espera = setTimeout(() => {
      clientesQueCoinciden(texto).then(
        (lista) => {
          if (vigente) setEncontrados(lista.slice(0, 8))
        },
        () => {
          if (vigente) setEncontrados([])
        },
      )
    }, 250)
    return () => {
      vigente = false
      clearTimeout(espera)
    }
  }, [texto])

  return (
    <form
      className="tarjeta contacto"
      action={enviar}
    >
      {elegido !== null ? (
        <p className="elegido">
          <input type="hidden" name="parte" value={elegido.partyId} />
          <strong>{elegido.displayName}</strong> {elegido.detalle === null ? null : <span className="meta">{elegido.detalle}</span>}
          <button
            type="button"
            className="boton-texto"
            onClick={() => {
              setElegido(null)
            }}
          >
            Cambiar
          </button>
        </p>
      ) : nuevo ? (
        <>
          <fieldset className="opciones">
            <legend>Alguien nuevo</legend>
            {[false, true].map((si) => (
              <label key={String(si)}>
                <input
                  type="radio"
                  name="tipo"
                  value={si ? 'PERSON' : 'ORGANIZATION'}
                  checked={persona === si}
                  onChange={() => {
                    setPersona(si)
                  }}
                />
                {si ? 'Persona' : 'Empresa'}
              </label>
            ))}
          </fieldset>
          <div className="contacto__par">
            <label>
              {persona ? 'Nombre' : 'Nombre de la empresa'}
              <input name="nombre" required maxLength={160} defaultValue={texto} />
            </label>
            {persona ? (
              <label>
                Apellido
                <input name="apellido" required maxLength={120} />
              </label>
            ) : null}
            <label>
              Teléfono (opcional)
              <input name="telefono" type="tel" maxLength={40} />
            </label>
            <label>
              Mail (opcional)
              <input name="mail" type="email" maxLength={120} />
            </label>
          </div>
          <button
            type="button"
            className="boton-texto"
            onClick={() => {
              setNuevo(false)
            }}
          >
            ← Buscar entre los que ya están
          </button>
        </>
      ) : (
        <div>
          <label>
            Cliente o prospecto
            <input
              value={texto}
              onChange={(e) => {
                setTexto(e.target.value)
              }}
              maxLength={80}
              autoComplete="off"
              placeholder="Buscá por nombre, CUIT o DNI"
            />
          </label>
          {encontrados === null ? null : (
            <ul className="sugeridos">
              {encontrados.map((c) => (
                <li key={c.partyId}>
                  <button
                    type="button"
                    onClick={() => {
                      setElegido(c)
                    }}
                  >
                    {c.displayName} {c.detalle === null ? null : <span className="meta">{c.detalle}</span>}
                  </button>
                </li>
              ))}
              <li>
                <button
                  type="button"
                  onClick={() => {
                    setNuevo(true)
                  }}
                >
                  <strong>+ Cargar «{texto.trim()}» como nuevo</strong>
                </button>
              </li>
            </ul>
          )}
        </div>
      )}
      <div className="contacto__par">
        <label>
          Cobertura
          <select name="cobertura" required defaultValue="">
            <option value="" disabled>
              Elegí una
            </option>
            {coberturas.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label>
          Primer contacto
          <input name="fecha" type="date" required min={hoy} defaultValue={manana} />
        </label>
      </div>
      <fieldset className="opciones">
        <legend>Cómo apareció</legend>
        {origenes.map(([valor, etiqueta]) => (
          <label key={valor}>
            <input type="radio" name="origen" value={valor} required />
            {etiqueta}
          </label>
        ))}
      </fieldset>
      {estado?.ok === false ? (
        <p className="estado estado--aviso" role="alert">
          {estado.error}
        </p>
      ) : null}
      <BotonEnviar disabled={elegido === null && !nuevo}>Crear oportunidad</BotonEnviar>
    </form>
  )
}
