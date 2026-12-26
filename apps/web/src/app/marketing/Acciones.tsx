'use client'

// Las acciones de una fila de Marketing: enviar un momento por mail o por WhatsApp con el
// mismo modal de Renovaciones, marcarlo saludado por otro medio, seguir una oportunidad y
// cargar el permiso para ofertas.

import type { ConsentChannel, EstadoDeOportunidad, Momento, OpportunityKind } from '@del-campo/api'
import { useRouter } from 'next/navigation'
import type { ReactNode } from 'react'
import { useState, useTransition } from 'react'

import { IconoCorreo, IconoWhatsapp } from '@/app/_componentes/Iconos'

import { Campo, ModalDeFormulario as Modal } from '../poliza/FormularioDePoliza'
import { EnvioPorMail } from '../renovaciones/EnvioPorMail'
import { EnvioPorWhatsapp } from '../renovaciones/EnvioPorWhatsapp'
import { guardarOportunidad, guardarPermisoDeOfertas, guardarUmbralDeAumento, marcarComoSaludado } from './acciones'

const NOMBRE_DEL_MOMENTO: Readonly<Record<Momento, string>> = { CUMPLEANOS: 'el saludo de cumpleaños', BIENVENIDA: 'la bienvenida', ANIVERSARIO: 'el saludo de aniversario' }

export function AccionesDeMomento({
  poliza,
  momento,
  cliente,
  conMail,
  conCelular,
}: {
  readonly poliza: string
  readonly momento: Momento
  readonly cliente: string
  readonly conMail: boolean
  readonly conCelular: boolean
}) {
  const [modal, setModal] = useState<'mail' | 'whatsapp' | null>(null)
  const [confirmando, setConfirmando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [marcando, empezar] = useTransition()
  const router = useRouter()
  const cerrar = () => {
    setModal(null)
  }
  const que = NOMBRE_DEL_MOMENTO[momento]
  const marcar = () => {
    empezar(async () => {
      const r = await marcarComoSaludado(poliza, momento)
      if (r?.ok === true) router.refresh()
      else {
        setConfirmando(false)
        setError(r?.error ?? 'No se pudo marcar.')
      }
    })
  }
  const canal = (nombre: string, falta: string | null, abrir: () => void, icono: ReactNode) => (
    <button
      type="button"
      className="accion-icono"
      aria-label={falta ?? nombre}
      data-nombre={falta ?? nombre}
      onClick={abrir}
      disabled={falta !== null}
    >
      {icono}
    </button>
  )
  return (
    <div className="acciones-seguimiento">
      {canal(`Enviar ${que} por mail`, conMail ? null : 'Sin mail cargado', () => { setModal('mail') }, <IconoCorreo />)}
      {canal(`Enviar ${que} por WhatsApp`, conCelular ? null : 'Sin celular cargado', () => { setModal('whatsapp') }, <IconoWhatsapp />)}
      {confirmando ? (
        <span className="fila">
          <span className="meta">¿Ya lo saludaste por otro medio?</span>
          <button type="button" className="boton boton--chico" onClick={marcar} disabled={marcando}>
            {marcando ? 'Marcando…' : 'Sí, sacar de la lista'}
          </button>
          <button type="button" className="boton boton--secundario boton--chico" onClick={() => { setConfirmando(false) }} disabled={marcando}>
            No
          </button>
        </span>
      ) : (
        <button type="button" className="boton boton--secundario boton--chico" onClick={() => { setConfirmando(true) }}>
          Ya lo saludé
        </button>
      )}
      {error === null ? null : (
        <span className="estado estado--aviso" role="alert">
          {error}
        </span>
      )}
      <EnvioPorMail poliza={poliza} momento={momento} titulo={`Enviar ${que} a ${cliente} por mail`} abierto={modal === 'mail'} onCerrar={cerrar} />
      {modal === 'whatsapp' ? (
        <EnvioPorWhatsapp poliza={poliza} momento={momento} titulo={`Enviar ${que} a ${cliente} por WhatsApp`} onCerrar={cerrar} />
      ) : null}
    </div>
  )
}

const ESTADOS: readonly { readonly valor: EstadoDeOportunidad; readonly nombre: string }[] = [
  { valor: 'NUEVA', nombre: 'Nueva' },
  { valor: 'OFRECIDA', nombre: 'Ofrecida' },
  { valor: 'COTIZADA', nombre: 'Cotizada' },
  { valor: 'GANADA', nombre: 'Ganada' },
  { valor: 'DESCARTADA', nombre: 'Descartada' },
]

export const nombreDeEstado = (e: EstadoDeOportunidad): string => ESTADOS.find((x) => x.valor === e)?.nombre ?? e

export function SeguimientoDeOportunidad({
  cliente,
  nombre,
  tipo,
  item,
  estado,
  polizas,
  esperarHasta,
}: {
  readonly cliente: string
  readonly nombre: string
  readonly tipo: OpportunityKind
  readonly item: string | null
  readonly estado: EstadoDeOportunidad
  readonly polizas: readonly { readonly id: string; readonly numero: string; readonly riesgo: string | null }[]
  /** Si hace menos de 60 días se le ofreció algo: no se marca otra oferta. */
  readonly esperarHasta: string | null
}) {
  const [abierto, setAbierto] = useState(false)
  // Una nueva pasa a ofrecida, salvo que haya otra oferta reciente: ahí, a cotizada.
  const inicial: EstadoDeOportunidad = estado !== 'NUEVA' ? estado : esperarHasta === null ? 'OFRECIDA' : 'COTIZADA'
  const [elegido, setElegido] = useState<EstadoDeOportunidad>(inicial)
  const cerrar = () => {
    setAbierto(false)
  }
  return (
    <>
      <button
        type="button"
        className={estado === 'GANADA' ? 'chip chip--hecha' : estado === 'OFRECIDA' || estado === 'COTIZADA' ? 'chip chip--activo' : 'chip'}
        onClick={() => { setAbierto(true) }}
        aria-label={`Cambiar el estado: ${nombreDeEstado(estado)}`}
      >
        {nombreDeEstado(estado)}
      </button>
      <Modal titulo={`Oportunidad de ${nombre}`} abierto={abierto} onCerrar={cerrar} accion={guardarOportunidad}>
        {() => (
          <div className="formulario-modal">
            <input type="hidden" name="cliente" value={cliente} />
            <input type="hidden" name="tipo" value={tipo} />
            <input type="hidden" name="item" value={item ?? ''} />
            <Campo etiqueta="Estado">
              <select
                name="estado"
                value={elegido}
                onChange={(e) => {
                  setElegido(e.target.value as EstadoDeOportunidad)
                }}
              >
                {ESTADOS.filter((e) => e.valor !== 'NUEVA').map((e) => (
                  <option key={e.valor} value={e.valor} disabled={e.valor === 'OFRECIDA' && esperarHasta !== null && estado !== 'OFRECIDA'}>
                    {e.nombre}
                  </option>
                ))}
              </select>
            </Campo>
            {elegido === 'DESCARTADA' ? (
              <Campo etiqueta="Motivo" ancho>
                <input name="motivo" required maxLength={300} placeholder="Por ejemplo: alquila, ya lo tiene con otro productor" autoFocus />
              </Campo>
            ) : null}
            {elegido === 'GANADA' ? (
              <Campo etiqueta="Póliza que la cubre" ancho>
                <select name="poliza" required defaultValue="">
                  <option value="" disabled>
                    Elegí la póliza
                  </option>
                  {polizas.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.numero}
                      {p.riesgo === null ? '' : ` · ${p.riesgo}`}
                    </option>
                  ))}
                </select>
              </Campo>
            ) : null}
            {esperarHasta !== null && estado !== 'OFRECIDA' ? (
              <p className="meta campo--ancho">Ya se le ofreció algo hace menos de 60 días: la próxima oferta, desde el {esperarHasta.split('-').reverse().join('/')}.</p>
            ) : null}
            {elegido === 'GANADA' && polizas.length === 0 ? <p className="meta campo--ancho">Cargá primero la póliza nueva en la ficha del cliente.</p> : null}
          </div>
        )}
      </Modal>
    </>
  )
}

const CANALES: readonly { readonly valor: ConsentChannel; readonly nombre: string }[] = [
  { valor: 'EMAIL', nombre: 'Mail' },
  { valor: 'WHATSAPP', nombre: 'WhatsApp' },
  { valor: 'TELEFONO', nombre: 'Teléfono' },
  { valor: 'PERSONAL', nombre: 'En persona' },
]

export function Permiso({ cliente, nombre, permiso }: { readonly cliente: string; readonly nombre: string; readonly permiso: boolean | null }) {
  const [abierto, setAbierto] = useState(false)
  const [valor, setValor] = useState(permiso === null ? '' : permiso ? 'si' : 'no')
  const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Mendoza' })
  const cerrar = () => {
    setAbierto(false)
  }
  return (
    <>
      <button
        type="button"
        className={permiso === null ? 'boton boton--secundario boton--chico' : permiso ? 'chip chip--hecha' : 'chip chip--alerta'}
        onClick={() => { setAbierto(true) }}
        aria-label={`Permiso para ofertas de ${nombre}: ${permiso === null ? 'no se pidió' : permiso ? 'acepta' : 'no acepta'}`}
      >
        {permiso === null ? 'Cargar' : permiso ? 'Acepta' : 'No acepta'}
      </button>
      <Modal titulo={`Permiso para ofertas de ${nombre}`} abierto={abierto} onCerrar={cerrar} accion={guardarPermisoDeOfertas}>
        {() => (
          <div className="formulario-modal">
            <input type="hidden" name="cliente" value={cliente} />
            <Campo etiqueta="¿Acepta recibir ofertas?">
              <select
                name="permiso"
                value={valor}
                onChange={(e) => {
                  setValor(e.target.value)
                }}
              >
                <option value="">No se pidió</option>
                <option value="si">Sí</option>
                <option value="no">No</option>
              </select>
            </Campo>
            {valor === '' ? null : (
              <>
                <Campo etiqueta="Por dónde lo dijo">
                  <select name="canal" defaultValue="EMAIL">
                    {CANALES.map((c) => (
                      <option key={c.valor} value={c.valor}>
                        {c.nombre}
                      </option>
                    ))}
                  </select>
                </Campo>
                <Campo etiqueta="Cuándo">
                  <input name="dia" type="date" max={hoy} defaultValue={hoy} required />
                </Campo>
              </>
            )}
            <label className="casilla-con-texto campo--ancho">
              <input type="checkbox" name="no-contactar" value="si" />
              <span>No contactar: pidió no recibir mensajes o nos bloqueó. Sale de Momentos y Oportunidades.</span>
            </label>
          </div>
        )}
      </Modal>
    </>
  )
}

export function Umbral({ valor }: { readonly valor: number }) {
  const [abierto, setAbierto] = useState(false)
  const cerrar = () => {
    setAbierto(false)
  }
  return (
    <>
      <button type="button" className="boton boton--secundario boton--chico" onClick={() => { setAbierto(true) }}>
        Cambiar el umbral ({valor} %)
      </button>
      <Modal titulo="Umbral de «Aumento fuerte»" abierto={abierto} onCerrar={cerrar} accion={guardarUmbralDeAumento}>
        {() => (
          <div className="formulario-modal">
            <Campo etiqueta="Aumento en pólizas anuales, en %">
              <input name="umbral" type="number" min={1} max={1000} step={1} defaultValue={valor} required autoFocus />
            </Campo>
            <p className="meta campo--ancho">Una renovación con un aumento igual o mayor entra en «En riesgo» y, si es un auto, en «Autos para llamar» de Renovaciones. Las semestrales usan un límite menor, en proporción: con 40 %, 25 %. Vale para todo el equipo.</p>
          </div>
        )}
      </Modal>
    </>
  )
}
