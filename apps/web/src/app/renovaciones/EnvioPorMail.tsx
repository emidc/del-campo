'use client'

// El modal para enviarle un mail al cliente: la póliza nueva, desde Renovaciones, o el
// recordatorio de una cuota, desde Pagos. Al abrirse pide el texto precargado y los mails del
// cliente; la persona lo revisa, puede cambiarlo, y lo envía desde su Gmail. Si el envío
// falla, el modal sigue abierto con el aviso y nada queda registrado.

import type { Momento } from '@del-campo/api'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useActionState, useEffect, useRef, useState } from 'react'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import { CabeceraDeDialogo } from '@/app/_componentes/CabeceraDeDialogo'
import { IconoCruz, IconoMas } from '@/app/_componentes/Iconos'
import { TextoConEnlaces } from '@/app/_componentes/TextoConEnlaces'
import { fecha, instante } from '@/lib/formato'

import { Campo } from '../poliza/FormularioDePoliza'
import type { MailPreparado, ResultadoDeEnvioPorMail } from './acciones'
import { enviarPorMail, prepararEnvioPorMail } from './acciones'

// Los mismos topes que valida el servidor (`envios/renovacion.ts`); el componente es de
// cliente y no importa el paquete de la API.
const ASUNTO_MAXIMO = 200
const CUERPO_MAXIMO = 10_000
const DESTINATARIOS_MAXIMO = 10

type Listo = Extract<MailPreparado, { estado: 'LISTO' }>

const SIN_ADJUNTAR: Readonly<Record<Extract<NonNullable<Listo['adjunto']>, { disponible: false }>['motivo'], string>> = {
  RECONECTAR: 'Para adjuntarla, reconectá tu Gmail en Comunicación y aceptá el permiso de Drive.',
  NO_ES_ARCHIVO: 'El enlace es un documento de Google, no un archivo: va como enlace.',
  SIN_ACCESO: 'Tu cuenta de Google no puede abrir el archivo en Drive.',
  GRANDE: 'El archivo pasa los 18 MB que admite Gmail.',
}

const SIN_COMPARTIR: Readonly<Record<Extract<NonNullable<Listo['compartir']>, { disponible: false }>['motivo'], string>> = {
  RECONECTAR: 'Para compartirla, reconectá tu Gmail en Comunicación y aceptá el permiso de Drive.',
  NO_ES_ARCHIVO: 'El enlace no lleva a un archivo de Drive.',
  SIN_ACCESO: 'Tu cuenta de Google no puede abrir el archivo en Drive.',
  NO_PUEDE_COMPARTIR: 'Drive no te deja compartir este archivo.',
}

type Remitente = Listo['de'][number]

/**
 * El texto sin el cierre con el nombre (cuando la dirección elegida tiene firma de Gmail) o
 * con él (cuando no tiene). Si la persona ya lo reescribió, sacarlo no cambia nada.
 */
const conCierre = (cuerpo: string, cierre: string, poner: boolean): string => {
  const fin = cuerpo.trimEnd()
  const sin = fin.endsWith(`\n${cierre}`) ? fin.slice(0, -cierre.length - 1) : cuerpo
  return poner ? `${sin.trimEnd()}\n${cierre}` : sin
}

/** Dónde se tocó el texto mostrado, contado en caracteres desde el principio; `null` si no se sabe. */
const posicionTocada = (contenedor: HTMLElement): number | null => {
  const seleccion = window.getSelection()
  if (seleccion === null || seleccion.rangeCount === 0 || seleccion.anchorNode === null || !contenedor.contains(seleccion.anchorNode)) return null
  const hasta = document.createRange()
  hasta.setStart(contenedor, 0)
  hasta.setEnd(seleccion.anchorNode, seleccion.anchorOffset)
  return hasta.toString().length
}

const nombreDe = (r: Remitente): string => (r.nombre === '' ? r.direccion : `${r.nombre} <${r.direccion}>`)

const megas = (bytes: number): string => `${(bytes / (1024 * 1024)).toLocaleString('es-AR', { maximumFractionDigits: 1 })} MB`

const IMPEDIMENTOS: Readonly<Record<Exclude<MailPreparado['estado'], 'LISTO'>, string>> = {
  SIN_CONFIGURAR: 'El envío por mail no está disponible.',
  SIN_CONECTAR: 'El mail sale desde tu Gmail: primero conectalo en Comunicación.',
  RECONECTAR: 'Para enviar desde Broker OS, reconectá tu Gmail en Comunicación y aceptá el permiso nuevo.',
  INEXISTENTE: 'No se encontró la póliza.',
  INCOMPLETA: 'Antes de enviarla, tildá «Información completa» y cargá el enlace de Drive.',
  PAGADA: 'La cuota ya está marcada como pagada.',
  ERROR: 'No se pudo preparar el mail. Probá de nuevo.',
}

export function EnvioPorMail({
  poliza,
  cuota = null,
  momento = null,
  titulo,
  abierto,
  onCerrar,
}: {
  readonly poliza: string
  /** La cuota del recordatorio de pago; sin ella, la póliza renovada. */
  readonly cuota?: number | null
  /** Desde Marketing: el cumpleaños o la bienvenida, con una póliza del cliente. */
  readonly momento?: Momento | null
  readonly titulo: string
  readonly abierto: boolean
  readonly onCerrar: () => void
}) {
  const dialogo = useRef<HTMLDialogElement>(null)
  const router = useRouter()
  const [mail, setMail] = useState<MailPreparado | null>(null)
  // Controlados: React vacía los campos no controlados al terminar cada envío, también uno fallido,
  // y se perdería lo que la persona corrigió.
  const [texto, setTexto] = useState({ de: '', asunto: '', cuerpo: '' })
  // Los mails del cliente, el principal primero; la persona puede cambiarlos, sacarlos o sumar otros.
  const [para, setPara] = useState<readonly string[]>([])
  // El mensaje se ve con los enlaces clickeables; al tocarlo, se edita.
  const [editandoCuerpo, setEditandoCuerpo] = useState<false | { readonly cursor: number }>(false)
  // La póliza va como enlace salvo que la persona elija adjuntarla o compartirla.
  const [adjuntar, setAdjuntar] = useState(false)
  const [compartir, setCompartir] = useState(false)
  const [publico, setPublico] = useState(false)
  const [estado, enviar] = useActionState<ResultadoDeEnvioPorMail, FormData>(enviarPorMail, null)
  const ultimo = useRef<ResultadoDeEnvioPorMail>(null)

  useEffect(() => {
    if (!abierto) {
      dialogo.current?.close()
      return
    }
    dialogo.current?.showModal()
    let vigente = true
    setMail(null)
    setAdjuntar(false)
    setCompartir(false)
    setPublico(false)
    setEditandoCuerpo(false)
    prepararEnvioPorMail(poliza, cuota, momento).then(
      (preparado) => {
        if (!vigente) return
        setMail(preparado)
        if (preparado.estado === 'LISTO') {
          setPara(preparado.destinatarios)
          setTexto({ de: preparado.de[0]?.direccion ?? '', asunto: preparado.asunto, cuerpo: preparado.cuerpo })
        }
      },
      () => {
        if (vigente) setMail({ estado: 'ERROR' })
      },
    )
    return () => {
      vigente = false
    }
  }, [abierto, poliza, cuota, momento])

  useEffect(() => {
    if (estado !== ultimo.current && estado?.ok === true) {
      onCerrar()
      router.refresh()
    }
    ultimo.current = estado
  }, [estado, onCerrar, router])

  const listo = mail?.estado === 'LISTO' ? mail : null
  const remitente = listo === null ? null : (listo.de.find((r) => r.direccion === texto.de) ?? listo.de[0] ?? null)

  /** Cambia la dirección de «De» y, si una tiene firma de Gmail y la otra no, el cierre del texto. */
  const elegirRemitente = (direccion: string) => {
    const elegido = listo?.de.find((r) => r.direccion === direccion)
    if (listo === null || elegido === undefined) return
    const cambiaLaFirma = (elegido.firma === null) !== (remitente?.firma === null)
    setTexto((t) => ({ ...t, de: direccion, cuerpo: cambiaLaFirma ? conCierre(t.cuerpo, listo.cierre, elegido.firma === null) : t.cuerpo }))
  }

  return (
    <dialog ref={dialogo} className="dialogo dialogo--ancho" onClose={onCerrar} aria-label={titulo}>
      {abierto ? (
        <form action={enviar}>
          <CabeceraDeDialogo titulo={titulo} onCerrar={onCerrar} />
          {mail === null ? (
            <p className="meta" role="status">
              Preparando el mail…
            </p>
          ) : mail.estado !== 'LISTO' ? (
            <p className="estado estado--aviso" role="alert">
              {IMPEDIMENTOS[mail.estado]}{' '}
              {mail.estado === 'SIN_CONECTAR' || mail.estado === 'RECONECTAR' ? <Link href="/comunicacion">Ir a Comunicación</Link> : null}
            </p>
          ) : mail.destinatarios.length === 0 ? (
            <p className="estado estado--aviso" role="alert">
              {mail.cliente.nombre} no tiene {mail.descartados > 0 ? 'un mail válido' : 'un mail'} cargado.{' '}
              <Link href={`/parte/${mail.cliente.id}`}>{mail.descartados > 0 ? 'Corregilo en su ficha' : 'Cargalo en su ficha'}</Link> y volvé a
              intentar.
            </p>
          ) : (
            <>
              <input type="hidden" name="poliza" value={mail.poliza.id} />
              <input type="hidden" name="momento" value={momento ?? ''} />
              <input type="hidden" name="cuota" value={mail.cuota === null ? '' : String(mail.cuota.numero)} />
              <input type="hidden" name="firma" value={remitente?.firma == null ? '' : 'gmail'} />
              <input type="hidden" name="adjuntar" value={adjuntar ? 'si' : ''} />
              <input type="hidden" name="compartir" value={compartir ? 'si' : ''} />
              <input type="hidden" name="publico" value={publico ? 'si' : ''} />
              {mail.envios.length > 0 ? (
                <p className="meta">
                  Ya se envió: {mail.envios.map((e) => `${e.canal === 'EMAIL' ? 'por mail a' : e.canal === 'WHATSAPP' ? 'por WhatsApp a' : 'marcado a mano:'} ${e.para}, ${instante(e.en)}, ${e.por}`).join('; ')}.
                </p>
              ) : null}
              <div className="formulario-modal">
                {/* Un div y no un label: tiene varios campos y botones. */}
                <div className="campo campo--ancho">
                  <span>Para</span>
                  <span className="destinatarios">
                    {para.map((d, i) => (
                      <span key={i} className="destinatario">
                        <input
                          name="para"
                          type="email"
                          value={d}
                          onChange={(e) => {
                            const valor = e.target.value
                            setPara((lista) => lista.map((x, j) => (j === i ? valor : x)))
                          }}
                          maxLength={120}
                          required
                          aria-label={i === 0 ? 'Destinatario' : `Destinatario ${String(i + 1)}`}
                          size={Math.max(d.length, 18)}
                          autoFocus={d === '' && i > 0}
                        />
                        {para.length > 1 ? (
                          <button
                            type="button"
                            className="boton-icono"
                            aria-label={`Quitar ${d === '' ? 'el destinatario' : d}`}
                            title="Quitar"
                            onClick={() => {
                              setPara((lista) => lista.filter((_, j) => j !== i))
                            }}
                          >
                            <IconoCruz />
                          </button>
                        ) : null}
                      </span>
                    ))}
                    {para.length < DESTINATARIOS_MAXIMO ? (
                      <button
                        type="button"
                        className="boton-icono boton-icono--agregar"
                        aria-label="Agregar destinatario"
                        title="Agregar destinatario"
                        onClick={() => {
                          setPara((lista) => [...lista, ''])
                        }}
                      >
                        <IconoMas />
                      </button>
                    ) : null}
                  </span>
                </div>
                <Campo etiqueta="De">
                  {mail.de.length > 1 ? (
                    <select name="de" value={texto.de} onChange={(e) => { elegirRemitente(e.target.value); }} required>
                      {mail.de.map((r) => (
                        <option key={r.direccion} value={r.direccion}>
                          {nombreDe(r)}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <>
                      <input type="hidden" name="de" value={texto.de} />
                      <input value={`${texto.de} (tu Gmail)`} readOnly aria-readonly="true" />
                    </>
                  )}
                </Campo>
                <Campo etiqueta="Asunto" ancho>
                  <input name="asunto" value={texto.asunto} onChange={(e) => { setTexto({ ...texto, asunto: e.target.value }); }} maxLength={ASUNTO_MAXIMO} required />
                </Campo>
                <div className="campo campo--ancho">
                  <span>Mensaje</span>
                  {editandoCuerpo ? (
                    <textarea
                      name="cuerpo"
                      value={texto.cuerpo}
                      onChange={(e) => { setTexto({ ...texto, cuerpo: e.target.value }); }}
                      onBlur={() => { setEditandoCuerpo(false); }}
                      rows={16}
                      maxLength={CUERPO_MAXIMO}
                      required
                      ref={(area) => {
                        // Al abrirse, el cursor queda donde se tocó el texto.
                        if (area === null || document.activeElement === area) return
                        area.focus()
                        area.setSelectionRange(editandoCuerpo.cursor, editandoCuerpo.cursor)
                      }}
                    />
                  ) : (
                    <>
                      <input type="hidden" name="cuerpo" value={texto.cuerpo} />
                      {/* Como lo va a leer el cliente, con los enlaces clickeables; al tocar el texto se edita. */}
                      <div
                        className="cuerpo-de-mail"
                        role="textbox"
                        aria-multiline="true"
                        aria-label="Mensaje"
                        tabIndex={0}
                        onClick={(e) => {
                          if (!(e.target instanceof HTMLAnchorElement)) setEditandoCuerpo({ cursor: posicionTocada(e.currentTarget) ?? texto.cuerpo.length })
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !(e.target instanceof HTMLAnchorElement)) {
                            e.preventDefault()
                            setEditandoCuerpo({ cursor: texto.cuerpo.length })
                          }
                        }}
                      >
                        <TextoConEnlaces texto={texto.cuerpo} />
                      </div>
                    </>
                  )}
                </div>
                {remitente?.firma == null ? null : (
                  <div className="campo campo--ancho">
                    <span>Firma (la de {remitente.direccion} en tu Gmail, va debajo del mensaje)</span>
                    {/* Sin permisos: sólo muestra la firma, como la guarda Gmail, sin correr nada. */}
                    <iframe
                      className="firma-de-gmail"
                      title="Tu firma de Gmail"
                      sandbox=""
                      srcDoc={`<body style="margin:8px;font-family:Arial,sans-serif;font-size:13px">${remitente.firma}</body>`}
                    />
                  </div>
                )}
              </div>
              {mail.adjunto === null ? null : (
                <div className="opciones-de-drive">
                  <label className="interruptor">
                    <input
                      type="checkbox"
                      role="switch"
                      checked={adjuntar}
                      disabled={!mail.adjunto.disponible}
                      onChange={(e) => {
                        const { adjunto } = mail
                        if (!adjunto?.disponible) return
                        const encendido = e.target.checked
                        setAdjuntar(encendido)
                        // Cambia el párrafo del enlace por el del adjunto, si la persona no lo reescribió.
                        const [de, a] = encendido
                          ? [adjunto.parrafoDelEnlace, adjunto.parrafoDelAdjunto]
                          : [adjunto.parrafoDelAdjunto, adjunto.parrafoDelEnlace]
                        setTexto((t) => ({ ...t, cuerpo: t.cuerpo.replace(de, a) }))
                      }}
                    />
                    <span>
                      Adjuntar la póliza
                      {mail.adjunto.disponible ? (
                        <span className="meta"> ({mail.adjunto.nombre}, {megas(mail.adjunto.tamano)})</span>
                      ) : (
                        <span className="meta"> · {SIN_ADJUNTAR[mail.adjunto.motivo]}</span>
                      )}
                    </span>
                  </label>
                  {mail.compartir === null ? null : (
                    <label className="interruptor">
                      <input
                        type="checkbox"
                        role="switch"
                        checked={compartir}
                        disabled={!mail.compartir.disponible}
                        onChange={(e) => {
                          setCompartir(e.target.checked)
                        }}
                      />
                      <span>
                        Compartir la póliza en Drive con {para.filter((d) => d.trim() !== '').join(', ') || 'los destinatarios'}
                        {mail.compartir.disponible ? (
                          <span className="meta"> · Como lector. Sólo la abren los mails con cuenta de Google.</span>
                        ) : (
                          <span className="meta"> · {SIN_COMPARTIR[mail.compartir.motivo]}</span>
                        )}
                      </span>
                    </label>
                  )}
                  {mail.compartir === null ? null : (
                    <label className="interruptor">
                      <input
                        type="checkbox"
                        role="switch"
                        checked={publico}
                        disabled={!mail.compartir.disponible}
                        onChange={(e) => {
                          setPublico(e.target.checked)
                        }}
                      />
                      <span>
                        Compartir la póliza con cualquiera que tenga el enlace
                        {mail.compartir.disponible ? <span className="meta"> · Como lector, sin iniciar sesión en Google.</span> : null}
                      </span>
                    </label>
                  )}
                </div>
              )}
              {mail.descartados > 0 ? (
                <p className="meta">
                  {mail.descartados === 1 ? 'Un mail cargado no se ofrece' : `${String(mail.descartados)} mails cargados no se ofrecen`} porque
                  no {mail.descartados === 1 ? 'es una dirección válida' : 'son direcciones válidas'}: se corrige en la{' '}
                  <Link href={`/parte/${mail.cliente.id}`}>ficha del cliente</Link>.
                </p>
              ) : null}
              {mail.cuota?.estimada === true ? (
                <p className="estado estado--aviso">
                  Las cuotas de esta póliza no están cargadas: el importe es el premio dividido en cuotas. Revisalo en el texto o{' '}
                  <Link href={`/poliza/${mail.poliza.id}#cuotas`}>cargá las cuotas en la póliza</Link>.
                </p>
              ) : null}
              {mail.cuota !== null && mail.cuota.atrasadas.length > 0 ? (
                <p className="meta">
                  También debe {mail.cuota.atrasadas.map((c) => `la cuota ${String(c.numero)}, vencida el ${fecha(c.vencimiento)}`).join('; ')}.
                </p>
              ) : null}
              <p className="meta">
                {mail.poliza.enlace !== null && mail.cuota === null ? (
                  <>
                    El enlace lleva a la póliza en Drive:{' '}
                    <a href={mail.poliza.enlace} target="_blank" rel="noreferrer">
                      abrir la póliza ↗
                    </a>
                    .{' '}
                  </>
                ) : null}
                El mail queda guardado en la ficha de {mail.cliente.nombre}.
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
            {mail?.estado === 'LISTO' && mail.destinatarios.length > 0 ? <BotonEnviar className="boton">Enviar</BotonEnviar> : null}
          </div>
        </form>
      ) : null}
    </dialog>
  )
}
