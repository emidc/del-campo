'use client'

// «Nueva tarea» del encabezado de Tareas: el formulario de alta se abre en la misma
// pantalla. El cliente es opcional y se elige con un buscador; si todavía no está cargado,
// «Crear prospecto» lo da de alta ahí mismo y lo deja elegido. «Más campos» muestra estado,
// prioridad, seguimiento, póliza y tarea de la semana. Con vencimiento se puede pedir que se
// agende en Google Calendar. Al crear, la acción abre la ficha.

import { useActionState, useEffect, useRef, useState, useTransition } from 'react'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import type { ClienteSugerido, PolizaParaElegir } from '@/app/tareas/acciones'
import { clientesQueCoinciden, crearDesdeListado, crearProspectoParaTarea, polizasDelCliente } from '@/app/tareas/acciones'

interface Opcion {
  readonly valor: string
  readonly etiqueta: string
}

interface Origen {
  readonly valor: string
  readonly etiqueta: string
}

/** El alta rápida del prospecto. No es un `<form>`: va dentro del de la tarea. */
function ProspectoRapido({
  origenes,
  nombreInicial,
  alCrear,
  alCancelar,
}: {
  readonly origenes: readonly Origen[]
  readonly nombreInicial: string
  readonly alCrear: (cliente: ClienteSugerido) => void
  readonly alCancelar: () => void
}) {
  const [tipo, setTipo] = useState<'ORGANIZATION' | 'PERSON'>('ORGANIZATION')
  const [origen, setOrigen] = useState('')
  const [nombre, setNombre] = useState(nombreInicial)
  const [apellido, setApellido] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [enviando, iniciar] = useTransition()
  const empresa = tipo === 'ORGANIZATION'

  const guardar = () => {
    setError(null)
    iniciar(async () => {
      const resultado = await crearProspectoParaTarea({ tipo, origen, nombre, apellido })
      if (resultado.ok) alCrear(resultado.cliente)
      else setError(resultado.error)
    })
  }

  return (
    <fieldset className="campo" style={{ border: '1px solid var(--borde)', borderRadius: 8, padding: 12, margin: 0 }}>
      <legend>Nuevo prospecto</legend>
      <div className="formulario-alta__par">
        <div className="campo">
          <label htmlFor="prospecto-tipo">Tipo</label>
          <select
            id="prospecto-tipo"
            value={tipo}
            onChange={(e) => {
              setTipo(e.target.value === 'PERSON' ? 'PERSON' : 'ORGANIZATION')
            }}
          >
            <option value="ORGANIZATION">Empresa</option>
            <option value="PERSON">Persona</option>
          </select>
        </div>
        <div className="campo">
          <label htmlFor="prospecto-origen">Origen</label>
          <select
            id="prospecto-origen"
            value={origen}
            onChange={(e) => {
              setOrigen(e.target.value)
            }}
          >
            <option value="" disabled>
              Elegir…
            </option>
            {origenes.map((o) => (
              <option key={o.valor} value={o.valor}>
                {o.etiqueta}
              </option>
            ))}
          </select>
        </div>
      </div>
      {empresa ? (
        <div className="campo">
          <label htmlFor="prospecto-razon">Razón social</label>
          <input
            id="prospecto-razon"
            maxLength={160}
            value={nombre}
            onChange={(e) => {
              setNombre(e.target.value)
            }}
          />
        </div>
      ) : (
        <div className="formulario-alta__par">
          <div className="campo">
            <label htmlFor="prospecto-nombre">Nombre</label>
            <input
              id="prospecto-nombre"
              maxLength={80}
              value={nombre}
              onChange={(e) => {
                setNombre(e.target.value)
              }}
            />
          </div>
          <div className="campo">
            <label htmlFor="prospecto-apellido">Apellido</label>
            <input
              id="prospecto-apellido"
              maxLength={80}
              value={apellido}
              onChange={(e) => {
                setApellido(e.target.value)
              }}
            />
          </div>
        </div>
      )}
      {error === null ? null : (
        <p className="estado estado--aviso" role="alert">
          {error}
        </p>
      )}
      <div className="fila fila--fin">
        <button type="button" className="boton boton--secundario" onClick={alCancelar}>
          Cancelar
        </button>
        <button type="button" className="boton" onClick={guardar} disabled={enviando}>
          {enviando ? 'Guardando…' : 'Guardar prospecto'}
        </button>
      </div>
    </fieldset>
  )
}

/** Las pólizas del cliente elegido, para citar una. Se piden al elegir el cliente con «Más campos» abierto. */
function PolizaDelCliente({ parte }: { readonly parte: string | null }) {
  const [polizas, setPolizas] = useState<{ readonly parte: string; readonly lista: readonly PolizaParaElegir[] } | null>(null)

  useEffect(() => {
    if (parte === null) return
    let vigente = true
    void polizasDelCliente(parte).then((lista) => {
      if (vigente) setPolizas({ parte, lista })
    })
    return () => {
      vigente = false
    }
  }, [parte])

  const lista = parte !== null && polizas?.parte === parte ? polizas.lista : null
  return (
    <div className="campo">
      <label htmlFor="nueva-poliza">Póliza</label>
      <select id="nueva-poliza" name="poliza" key={parte ?? ''} defaultValue="" disabled={lista === null || lista.length === 0}>
        <option value="">
          {parte === null ? 'Elegí un cliente para ver sus pólizas' : lista === null ? 'Buscando sus pólizas…' : lista.length === 0 ? 'El cliente no tiene pólizas' : 'Sin póliza'}
        </option>
        {(lista ?? []).map((p) => (
          <option key={p.policyId} value={p.policyId}>
            {p.etiqueta}
          </option>
        ))}
      </select>
    </div>
  )
}

/** «Agendar en Google Calendar» al crear: se marca acá y se agenda cuando la tarea ya existe. */
function AgendarAlCrear({ avisos }: { readonly avisos: readonly Opcion[] }) {
  const [agendar, setAgendar] = useState(false)
  if (!agendar) {
    return (
      <div className="agenda">
        <button
          type="button"
          className="boton boton--secundario boton--chico"
          onClick={() => {
            setAgendar(true)
          }}
        >
          Agendar en Google Calendar
        </button>
      </div>
    )
  }
  return (
    <fieldset className="campo agenda" style={{ border: '1px solid var(--borde)', borderRadius: 8, padding: 12, margin: 0 }}>
      <legend className="agenda__marca">✓ Se agenda en tu Google Calendar al crear la tarea</legend>
      <input type="hidden" name="agendar" value="1" />
      <div className="formulario-alta__par">
        <div className="campo">
          <label htmlFor="nueva-hora">Hora (vacía: todo el día)</label>
          <input id="nueva-hora" name="hora" type="time" />
        </div>
        <div className="campo">
          <label htmlFor="nueva-aviso">Aviso</label>
          <select id="nueva-aviso" name="aviso" defaultValue="1">
            {avisos.map((a) => (
              <option key={a.valor} value={a.valor}>
                {a.etiqueta}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="fila">
        <button
          type="button"
          className="boton boton--secundario boton--chico"
          onClick={() => {
            setAgendar(false)
          }}
        >
          Borrar de Google Calendar
        </button>
      </div>
    </fieldset>
  )
}

export function NuevaTarea({
  integrantes,
  origenes,
  estados,
  prioridades,
  seguimientos,
  avisos,
}: {
  /** Los orígenes de prospecto, para el alta rápida. */
  readonly origenes: readonly Origen[]
  /** Los demás integrantes; «Yo» va siempre primero. */
  readonly integrantes: readonly { readonly userId: string; readonly etiqueta: string }[]
  readonly estados: readonly Opcion[]
  readonly prioridades: readonly Opcion[]
  readonly seguimientos: readonly Opcion[]
  /** Los avisos de Calendar; el valor vacío es «sin aviso». */
  readonly avisos: readonly Opcion[]
}) {
  const dialogo = useRef<HTMLDialogElement>(null)
  const [estado, enviar] = useActionState(crearDesdeListado, null)
  const [texto, setTexto] = useState('')
  const [opciones, setOpciones] = useState<readonly ClienteSugerido[]>([])
  const [elegido, setElegido] = useState<ClienteSugerido | null>(null)
  const [altaDeProspecto, setAltaDeProspecto] = useState(false)
  const [vence, setVence] = useState('')
  const [masCampos, setMasCampos] = useState(false)

  useEffect(() => {
    if (elegido !== null || texto.trim().length < 2) {
      setOpciones([])
      return
    }
    let vigente = true
    const espera = setTimeout(() => {
      void clientesQueCoinciden(texto).then((resultado) => {
        if (vigente) setOpciones(resultado)
      })
    }, 250)
    return () => {
      vigente = false
      clearTimeout(espera)
    }
  }, [texto, elegido])

  return (
    <>
      <button type="button" className="boton" onClick={() => dialogo.current?.showModal()}>
        Nueva tarea
      </button>
      <dialog ref={dialogo} className="dialogo dialogo--ancho" aria-labelledby="nueva-tarea-titulo">
        <h2 id="nueva-tarea-titulo">Nueva tarea</h2>
        <form action={enviar} className="formulario-alta">
          <input type="hidden" name="parte" value={elegido?.partyId ?? ''} />
          <div className="campo">
            <label htmlFor="nueva-titulo">Título</label>
            <input id="nueva-titulo" name="titulo" required maxLength={200} placeholder="Qué hay que hacer" />
          </div>
          <div className="campo">
            <label htmlFor="nueva-cliente">Cliente (opcional)</label>
            <div className="fila" style={{ flexWrap: 'nowrap' }}>
              <input
                id="nueva-cliente"
                type="search"
                style={{ flex: 1, minWidth: 0 }}
                value={elegido === null ? texto : elegido.displayName}
                onChange={(e) => {
                  setElegido(null)
                  setTexto(e.target.value)
                }}
                placeholder="Buscá por nombre, DNI o CUIT"
                aria-autocomplete="list"
                aria-controls="nueva-cliente-sugeridos"
                autoComplete="off"
              />
              <button
                type="button"
                className="boton boton--secundario"
                style={{ flex: 'none' }}
                aria-expanded={altaDeProspecto}
                onClick={() => {
                  setAltaDeProspecto((abierto) => !abierto)
                }}
              >
                Crear prospecto
              </button>
            </div>
            {elegido === null && opciones.length > 0 ? (
              <ul id="nueva-cliente-sugeridos" className="sugerencias" role="listbox" aria-label="Clientes">
                {opciones.map((o) => (
                  <li key={o.partyId} role="option" aria-selected={false}>
                    <button type="button" onClick={() => { setElegido(o); }}>
                      <span className="nombre">{o.displayName}</span>
                      {o.detalle === null ? null : <span className="meta"> · {o.detalle}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            {elegido === null && texto.trim().length >= 2 && opciones.length === 0 && !altaDeProspecto ? (
              <p className="meta" style={{ margin: 0 }}>
                No hay clientes con ese nombre.
              </p>
            ) : null}
          </div>
          {altaDeProspecto ? (
            <ProspectoRapido
              origenes={origenes}
              nombreInicial={elegido === null ? texto.trim() : ''}
              alCrear={(cliente) => {
                setElegido(cliente)
                setOpciones([])
                setAltaDeProspecto(false)
              }}
              alCancelar={() => {
                setAltaDeProspecto(false)
              }}
            />
          ) : null}
          <div className="formulario-alta__par">
            <div className="campo">
              <label htmlFor="nueva-vence">Vence</label>
              <input
                id="nueva-vence"
                name="vence"
                type="date"
                value={vence}
                onChange={(e) => {
                  setVence(e.target.value)
                }}
              />
            </div>
            <div className="campo">
              <label htmlFor="nueva-responsable">Responsable</label>
              <select id="nueva-responsable" name="responsable" defaultValue="">
                <option value="">Yo</option>
                {integrantes.map((i) => (
                  <option key={i.userId} value={i.userId}>
                    {i.etiqueta}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {vence === '' ? null : <AgendarAlCrear avisos={avisos} />}
          <label className="interruptor">
            <input
              type="checkbox"
              role="switch"
              checked={masCampos}
              onChange={(e) => {
                setMasCampos(e.target.checked)
              }}
            />
            <span>Más campos: estado, prioridad, seguimiento, póliza y tarea de la semana</span>
          </label>
          {masCampos ? (
            <div className="formulario-alta">
              <div className="formulario-alta__par">
                <div className="campo">
                  <label htmlFor="nueva-estado">Estado</label>
                  <select id="nueva-estado" name="estado" defaultValue="PENDIENTE">
                    {estados.map((e) => (
                      <option key={e.valor} value={e.valor}>
                        {e.etiqueta}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="campo">
                  <label htmlFor="nueva-prioridad">Prioridad</label>
                  <select id="nueva-prioridad" name="prioridad" defaultValue="">
                    <option value="">Sin prioridad</option>
                    {prioridades.map((p) => (
                      <option key={p.valor} value={p.valor}>
                        {p.etiqueta}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="formulario-alta__par">
                <div className="campo">
                  <label htmlFor="nueva-seguimiento">Seguimiento</label>
                  <select id="nueva-seguimiento" name="seguimiento" defaultValue="">
                    <option value="">Sin seguimiento</option>
                    {seguimientos.map((p) => (
                      <option key={p.valor} value={p.valor}>
                        {p.etiqueta}
                      </option>
                    ))}
                  </select>
                </div>
                <PolizaDelCliente parte={elegido?.partyId ?? null} />
              </div>
              <label className="fila" style={{ gap: 8 }}>
                <input type="checkbox" name="semana" value="1" /> Tarea de la semana
              </label>
            </div>
          ) : null}
          <div className="campo">
            <label htmlFor="nueva-comentario">Comentario (opcional)</label>
            <textarea id="nueva-comentario" name="comentario" rows={3} />
          </div>
          {estado?.ok === false ? (
            <p className="estado estado--aviso" role="alert">
              {estado.error}
            </p>
          ) : null}
          <div className="fila fila--fin">
            <button type="button" className="boton boton--secundario" onClick={() => dialogo.current?.close()}>
              Cancelar
            </button>
            <BotonEnviar className="boton">Crear tarea</BotonEnviar>
          </div>
        </form>
      </dialog>
    </>
  )
}
