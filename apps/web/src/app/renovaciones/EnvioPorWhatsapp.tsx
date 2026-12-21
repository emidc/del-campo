'use client'

// El modal para enviarle al cliente la plantilla de WhatsApp aprobada por Meta: la póliza
// nueva, desde Renovaciones, o el recordatorio de una cuota, desde Pagos. Muestra a qué
// teléfono sale y la vista previa; quien envía puede cambiar el saludo y, en el recordatorio,
// el importe. En el recordatorio, un interruptor cambia a la plantilla con el link de pago y
// pide el link. El resto del texto no se puede cambiar: es el que aprobó Meta. El mensaje queda
// en la conversación de WhatsApp del cliente.

import type { Momento } from '@del-campo/api'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useActionState, useEffect, useRef, useState } from 'react'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import { CabeceraDeDialogo } from '@/app/_componentes/CabeceraDeDialogo'
import { TextoConEnlaces } from '@/app/_componentes/TextoConEnlaces'
import { fecha, instante } from '@/lib/formato'

import { Campo } from '../poliza/FormularioDePoliza'
import type { ResultadoDeEnvioPorWhatsapp, WhatsappPreparado } from './acciones'
import { enviarPorWhatsapp, prepararEnvioPorWhatsapp } from './acciones'

// El mismo tope que valida el servidor (`comunicacion/domain/plantillas.ts`).
const MAX_VARIABLE = 200

type Listo = Extract<WhatsappPreparado, { estado: 'LISTO' }>

const SIN_COMPARTIR: Readonly<Record<Extract<NonNullable<Listo['compartir']>['ofrecido'], { disponible: false }>['motivo'], string>> = {
  RECONECTAR: 'Para compartirla, conectá tu Gmail en Comunicación con el permiso de Drive.',
  NO_ES_ARCHIVO: 'El enlace no lleva a un archivo de Drive.',
  SIN_ACCESO: 'Tu cuenta de Google no puede abrir el archivo en Drive.',
  NO_PUEDE_COMPARTIR: 'Drive no te deja compartir este archivo.',
}

const IMPEDIMENTOS: Readonly<Record<Exclude<WhatsappPreparado['estado'], 'LISTO'>, string>> = {
  SIN_CONFIGURAR: 'El envío por WhatsApp no está configurado.',
  SIN_CONECTAR: 'El envío por WhatsApp no está configurado.',
  RECONECTAR: 'El envío por WhatsApp no está configurado.',
  INEXISTENTE: 'No se encontró la póliza.',
  INCOMPLETA: 'Antes de enviarla, tildá «Información completa» y cargá el enlace de Drive.',
  PAGADA: 'La cuota ya está marcada como pagada.',
  ERROR: 'No se pudo preparar el mensaje. Probá de nuevo.',
}

export function EnvioPorWhatsapp({
  poliza,
  cuota = null,
  momento = null,
  titulo,
  onCerrar,
}: {
  readonly poliza: string
  /** La cuota del recordatorio de pago; sin ella, la póliza renovada. */
  readonly cuota?: number | null
  /** Desde Marketing: el cumpleaños o la bienvenida, con una póliza del cliente. */
  readonly momento?: Momento | null
  readonly titulo: string
  readonly onCerrar: () => void
}) {
  const dialogo = useRef<HTMLDialogElement>(null)
  const router = useRouter()
  const [mensaje, setMensaje] = useState<WhatsappPreparado | null>(null)
  // Controlados: React vacía los campos no controlados al terminar cada envío, también uno fallido.
  const [para, setPara] = useState('')
  const [valores, setValores] = useState<Readonly<Record<number, string>>>({})
  // La póliza se comparte en Drive sólo si la persona lo elige.
  const [compartir, setCompartir] = useState(false)
  const [publico, setPublico] = useState(false)
  // Sólo en el recordatorio: la plantilla con el link de pago.
  const [conLink, setConLink] = useState(false)
  // Mientras no se sepa que no salió, el mismo modal reintenta con la misma clave: no se envía dos veces.
  const [clave, setClave] = useState(() => crypto.randomUUID())
  const [estado, enviar] = useActionState<ResultadoDeEnvioPorWhatsapp, FormData>(enviarPorWhatsapp, null)
  const ultimo = useRef<ResultadoDeEnvioPorWhatsapp>(null)

  useEffect(() => {
    dialogo.current?.showModal()
    let vigente = true
    prepararEnvioPorWhatsapp(poliza, cuota, momento).then(
      (preparado) => {
        if (!vigente) return
        setMensaje(preparado)
        if (preparado.estado !== 'LISTO') return
        setPara(preparado.telefonos[0]?.waId ?? '')
        setValores(Object.fromEntries(preparado.variables.map((v) => [v.numero, v.valor])))
      },
      () => {
        if (vigente) setMensaje({ estado: 'ERROR' })
      },
    )
    return () => {
      vigente = false
    }
  }, [poliza, cuota, momento])

  useEffect(() => {
    if (estado !== ultimo.current) {
      if (estado?.ok === true) {
        onCerrar()
        router.refresh()
      } else if (estado?.nuevaClave === true) setClave(crypto.randomUUID())
    }
    ultimo.current = estado
  }, [estado, onCerrar, router])

  const listo = mensaje?.estado === 'LISTO' && mensaje.telefonos.length > 0 ? mensaje : null
  const link = conLink && listo !== null ? listo.conLink : null
  const partes = link === null ? (listo?.partes ?? []) : link.partes

  return (
    <dialog ref={dialogo} className="dialogo dialogo--ancho" onClose={onCerrar} aria-label={titulo}>
      <form action={enviar}>
        <CabeceraDeDialogo titulo={titulo} onCerrar={onCerrar} />
        {mensaje === null ? (
          <p className="meta" role="status">
            Preparando el mensaje…
          </p>
        ) : mensaje.estado !== 'LISTO' ? (
          <p className="estado estado--aviso" role="alert">
            {IMPEDIMENTOS[mensaje.estado]}
          </p>
        ) : listo === null ? (
          <p className="estado estado--aviso" role="alert">
            {mensaje.cliente.nombre} no tiene {mensaje.descartados > 0 ? 'un celular completo' : 'un celular'} cargado.{' '}
            <Link href={`/parte/${mensaje.cliente.id}`}>{mensaje.descartados > 0 ? 'Corregilo en su ficha' : 'Cargalo en su ficha'}</Link>, con la
            característica, y volvé a intentar.
          </p>
        ) : (
          <>
            <input type="hidden" name="poliza" value={listo.poliza.id} />
            <input type="hidden" name="momento" value={momento ?? ''} />
            <input type="hidden" name="cuota" value={listo.cuota === null ? '' : String(listo.cuota.numero)} />
            <input type="hidden" name="clave" value={clave} />
            <input type="hidden" name="compartir" value={compartir ? 'si' : ''} />
            <input type="hidden" name="publico" value={publico ? 'si' : ''} />
            <input type="hidden" name="link" value={link === null ? '' : 'si'} />
            {listo.envios.length > 0 ? (
              <p className="meta">
                Ya se envió: {listo.envios.map((e) => `${e.canal === 'EMAIL' ? 'por mail a' : e.canal === 'WHATSAPP' ? 'por WhatsApp a' : 'marcado a mano:'} ${e.para}, ${instante(e.en)}, ${e.por}`).join('; ')}.
              </p>
            ) : null}
            <div className="formulario-modal">
              <Campo etiqueta="Para">
                {listo.telefonos.length === 1 ? (
                  <>
                    <input value={`Se envía a ${listo.telefonos[0]?.mostrado ?? ''}`} readOnly aria-readonly="true" />
                    <input type="hidden" name="para" value={listo.telefonos[0]?.waId ?? ''} />
                  </>
                ) : (
                  <select name="para" value={para} onChange={(e) => { setPara(e.target.value); }} required>
                    {listo.telefonos.map((t) => (
                      <option key={t.waId} value={t.waId}>
                        {t.mostrado}
                      </option>
                    ))}
                  </select>
                )}
              </Campo>
              {listo.conLink === null ? null : (
                <label className="interruptor campo--ancho">
                  <input
                    type="checkbox"
                    role="switch"
                    checked={conLink}
                    onChange={(e) => {
                      setConLink(e.target.checked)
                    }}
                  />
                  <span>
                    Con link de pago
                    <span className="meta"> · Agrega al mensaje el link para pagar. Hasta que Meta apruebe la plantilla, el envío no sale.</span>
                  </span>
                </label>
              )}
              {link === null ? null : (
                <Campo etiqueta={link.variable.etiqueta}>
                  <input
                    type="url"
                    name={`variable-${String(link.variable.numero)}`}
                    value={valores[link.variable.numero] ?? ''}
                    onChange={(e) => {
                      const valor = e.target.value
                      setValores((previos) => ({ ...previos, [link.variable.numero]: valor }))
                    }}
                    placeholder="https://…"
                    maxLength={MAX_VARIABLE}
                    autoFocus
                    required
                  />
                </Campo>
              )}
              {listo.variables
                .filter((v) => v.editable)
                .map((v) => (
                  <Campo key={v.numero} etiqueta={v.etiqueta}>
                    <input
                      name={`variable-${String(v.numero)}`}
                      value={valores[v.numero] ?? ''}
                      onChange={(e) => {
                        const valor = e.target.value
                        setValores((previos) => ({ ...previos, [v.numero]: valor }))
                      }}
                      maxLength={MAX_VARIABLE}
                      required
                    />
                  </Campo>
                ))}
              <div className="campo campo--ancho">
                <span>Vista previa (el texto aprobado por Meta)</span>
                <p className="vista-de-whatsapp">
                  {partes.map((p, i) =>
                    typeof p === 'number' ? (
                      <strong key={i}>
                        <TextoConEnlaces texto={(valores[p] ?? '').trim() || '…'} />
                      </strong>
                    ) : (
                      <span key={i}>{p}</span>
                    ),
                  )}
                </p>
              </div>
            </div>
            {listo.compartir === null ? null : (
              <div className="opciones-de-drive">
                {listo.compartir.mail === null ? null : (
                  <label className="interruptor">
                    <input
                      type="checkbox"
                      role="switch"
                      checked={compartir}
                      disabled={!listo.compartir.ofrecido.disponible}
                      onChange={(e) => {
                        setCompartir(e.target.checked)
                      }}
                    />
                    <span>
                      Compartir la póliza en Drive con {listo.compartir.mail}
                      {listo.compartir.ofrecido.disponible ? (
                        <span className="meta"> · Como lector. Sólo la abre si ese mail tiene cuenta de Google.</span>
                      ) : null}
                    </span>
                  </label>
                )}
                <label className="interruptor">
                  <input
                    type="checkbox"
                    role="switch"
                    checked={publico}
                    disabled={!listo.compartir.ofrecido.disponible}
                    onChange={(e) => {
                      setPublico(e.target.checked)
                    }}
                  />
                  <span>
                    Compartir la póliza con cualquiera que tenga el enlace
                    {listo.compartir.ofrecido.disponible ? (
                      <span className="meta"> · Como lector, sin iniciar sesión en Google.</span>
                    ) : (
                      <span className="meta"> · {SIN_COMPARTIR[listo.compartir.ofrecido.motivo]}</span>
                    )}
                  </span>
                </label>
              </div>
            )}
            {listo.descartados > 0 ? (
              <p className="meta">
                {listo.descartados === 1 ? 'Un teléfono cargado no se ofrece' : `${String(listo.descartados)} teléfonos cargados no se ofrecen`} porque
                le falta la característica o no es un número argentino: se corrige en la <Link href={`/parte/${listo.cliente.id}`}>ficha del cliente</Link>.
              </p>
            ) : null}
            {listo.cuota?.estimada === true ? (
              <p className="estado estado--aviso">
                Las cuotas de esta póliza no están cargadas: el importe es el premio dividido en cuotas. Revisalo arriba o{' '}
                <Link href={`/poliza/${listo.poliza.id}#cuotas`}>cargá las cuotas en la póliza</Link>.
              </p>
            ) : null}
            {listo.cuota !== null && listo.cuota.atrasadas.length > 0 ? (
              <p className="meta">
                También debe {listo.cuota.atrasadas.map((c) => `la cuota ${String(c.numero)}, vencida el ${fecha(c.vencimiento)}`).join('; ')}.
              </p>
            ) : null}
            <p className="meta">
              {listo.poliza.enlace !== null && listo.cuota === null ? (
                <>
                  El enlace lleva a la póliza en Drive:{' '}
                  <a href={listo.poliza.enlace} target="_blank" rel="noreferrer">
                    abrir la póliza ↗
                  </a>
                  .{' '}
                </>
              ) : null}
              El mensaje queda en la conversación de WhatsApp del cliente, a tu nombre.
            </p>
          </>
        )}
        {estado?.ok === false ? (
          <p className="estado estado--aviso" role="alert">
            {estado.error}
          </p>
        ) : null}
        <div className="fila fila--fin">
          <button type="button" className="boton boton--secundario" onClick={onCerrar}>
            Cancelar
          </button>
          {listo === null ? null : <BotonEnviar className="boton">Enviar</BotonEnviar>}
        </div>
      </form>
    </dialog>
  )
}
