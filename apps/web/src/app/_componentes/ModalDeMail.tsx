'use client'

// El modal del mail del próximo paso, de un siniestro, una renovación o una oportunidad comercial: al abrirse pide el
// texto precargado para el destinatario del paso. La persona puede elegir otro destinatario,
// cambiar los mails y el texto, y lo envía desde su Gmail. Si el envío falla, el modal sigue
// abierto con el aviso.

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { startTransition, useActionState, useEffect, useId, useRef, useState } from 'react'

import { CabeceraDeDialogo } from './CabeceraDeDialogo'
import { IconoCorreo, IconoCruz, IconoMas } from './Iconos'

// Los mismos topes que valida el servidor (`envios/mail.ts`).
const ASUNTO_MAXIMO = 200
const CUERPO_MAXIMO = 10_000
const DESTINATARIOS_MAXIMO = 10
const ADJUNTOS_MAXIMO = 4 * 1024 * 1024

type Impedimento = 'SIN_CONFIGURAR' | 'SIN_CONECTAR' | 'RECONECTAR' | 'INEXISTENTE' | 'CERRADO' | 'NO_CORRESPONDE' | 'ERROR'

/** Lo que el modal muestra; lo cumplen los mails de Siniestros y los de Renovaciones. */
export type MailPreparado =
  | { readonly estado: Impedimento }
  | {
      readonly estado: 'LISTO'
      readonly paso: {
        readonly que: string
        readonly para: string | null
        readonly requisito: { readonly id: string; readonly nombre: string } | null
        readonly cumpleAlEnviar: 'SI' | 'A_CONFIRMAR' | 'NO'
      }
      readonly para: string
      readonly opciones: readonly {
        readonly destinatario: string
        readonly etiqueta: string
        readonly nombre: string | null
        readonly mails: readonly string[]
        /** Mails que se ofrecen al escribir, sin ponerlos solos. */
        readonly sugeridos?: readonly { readonly mail: string; readonly nombre: string }[]
      }[]
      readonly de: readonly { readonly nombre: string; readonly direccion: string; readonly firma: string | null }[]
      readonly asunto: string
      readonly cuerpo: string
      /** En Comercial, el envío también fija el próximo contacto y hasta cuándo vale la cotización. */
      readonly seguimiento?: { readonly proximoContacto: string; readonly desde: string; readonly validez: string | null }
    }

export type ResultadoDelEnvio = null | { readonly ok: true; readonly aviso: string | null } | { readonly ok: false; readonly error: string }

/** Lo que cambia entre un siniestro y una renovación. */
export interface TextosDelModal {
  readonly impedimentos: Readonly<Record<'INEXISTENTE' | 'CERRADO' | 'NO_CORRESPONDE', string>>
  /** El rótulo de la lista de opciones; por defecto, «A quién». */
  readonly opciones?: string
  /** Qué se dice cuando el destinatario no tiene mails cargados. */
  readonly sinMail: (destinatario: string, etiqueta: string) => string
  /** Dónde queda guardado el mail. */
  readonly dondeQueda: string
}

/** Una parte del texto que hay que completar, o revisar porque sale de una nota interna. */
const PARTE = /\[(?:completar|revisar)[^\]]*\]?/

const IMPEDIMENTOS: Readonly<Record<Exclude<Impedimento, keyof TextosDelModal['impedimentos']>, string>> = {
  SIN_CONFIGURAR: 'El envío por mail no está disponible.',
  SIN_CONECTAR: 'El mail sale desde tu Gmail: primero conectalo en Comunicación.',
  RECONECTAR: 'Para enviar desde Broker OS, reconectá tu Gmail en Comunicación y aceptá el permiso nuevo.',
  ERROR: 'No se pudo preparar el mail. Probá de nuevo.',
}

interface Props {
  readonly gestion: string
  readonly boton: string
  readonly secundario: boolean
  readonly textos: TextosDelModal
  /** Tiene que ser estable entre renders (`useCallback`): al cambiar, vuelve a cargar el texto. */
  readonly preparar: (para: string | null) => Promise<MailPreparado>
  readonly accion: (previo: ResultadoDelEnvio, form: FormData) => Promise<ResultadoDelEnvio>
}

export function ModalDeMail({ gestion, boton, secundario, textos, preparar, accion }: Props) {
  const campo = useId()
  const dialogo = useRef<HTMLDialogElement>(null)
  const mensaje = useRef<HTMLTextAreaElement>(null)
  const router = useRouter()
  const [abierto, setAbierto] = useState(false)
  const [elegido, setElegido] = useState<string | null>(null)
  const [mail, setMail] = useState<MailPreparado | null>(null)
  const [texto, setTexto] = useState({ de: '', asunto: '', cuerpo: '' })
  const [para, setPara] = useState<readonly string[]>([])
  const [cumplir, setCumplir] = useState(false)
  // El mail salió pero no quedó registrado: se avisa y no se ofrece enviarlo otra vez.
  const [aviso, setAviso] = useState<string | null>(null)
  // En el estado, para poder sumar de a varios y quitar uno.
  const [adjuntos, setAdjuntos] = useState<readonly File[]>([])
  const [estado, enviar, enviando] = useActionState<ResultadoDelEnvio, FormData>(accion, null)
  const ultimo = useRef<ResultadoDelEnvio>(null)

  const cerrar = () => {
    setAbierto(false)
    if (aviso !== null) router.refresh()
  }

  useEffect(() => {
    if (!abierto) {
      dialogo.current?.close()
      return
    }
    setAdjuntos([])
    setAviso(null)
    if (dialogo.current?.open !== true) dialogo.current?.showModal()
    let vigente = true
    setMail(null)
    preparar(elegido).then(
      (preparado) => {
        if (!vigente) return
        setMail(preparado)
        if (preparado.estado === 'LISTO') {
          const mails = preparado.opciones.find((o) => o.destinatario === preparado.para)?.mails ?? []
          setPara(mails.length === 0 ? [''] : mails)
          setTexto({ de: preparado.de[0]?.direccion ?? '', asunto: preparado.asunto, cuerpo: preparado.cuerpo })
          setCumplir(preparado.paso.cumpleAlEnviar === 'SI')
        }
      },
      () => {
        if (vigente) setMail({ estado: 'ERROR' })
      },
    )
    return () => {
      vigente = false
    }
  }, [abierto, preparar, elegido])

  useEffect(() => {
    if (estado !== ultimo.current && estado?.ok === true) {
      if (estado.aviso === null) {
        setAbierto(false)
        router.refresh()
      } else setAviso(estado.aviso)
    }
    ultimo.current = estado
  }, [estado, router])

  const listo = mail?.estado === 'LISTO' ? mail : null
  const remitente = listo === null ? null : (listo.de.find((r) => r.direccion === texto.de) ?? listo.de[0] ?? null)
  const opcion = listo?.opciones.find((o) => o.destinatario === listo.para)
  const sugeridos = opcion?.sugeridos ?? []
  const ofreceCumplir = listo !== null && listo.paso.cumpleAlEnviar !== 'NO' && listo.paso.requisito !== null && listo.para === listo.paso.para

  const pasado = adjuntos.reduce((n, a) => n + a.size, 0) > ADJUNTOS_MAXIMO
  // El texto dice que va algo adjunto y no se eligió ningún archivo.
  const faltaAdjuntar = adjuntos.length === 0 && /\badjunt/i.test(texto.cuerpo)

  // Hay textos con partes para completar: no salen con una sin tocar.
  const sinCompletar = PARTE.test(texto.cuerpo) || PARTE.test(texto.asunto)
  const irALaProxima = () => {
    const parte = PARTE.exec(texto.cuerpo)
    if (parte === null) return
    mensaje.current?.focus()
    mensaje.current?.setSelectionRange(parte.index, parte.index + parte[0].length)
  }

  return (
    <>
      <button
        type="button"
        className={secundario ? 'boton boton--secundario boton--chico' : 'boton boton--chico'}
        onClick={() => {
          setElegido(null)
          setAbierto(true)
        }}
      >
        <IconoCorreo />
        {boton}
      </button>
      <dialog ref={dialogo} className="dialogo dialogo--ancho" onClose={cerrar} aria-label="Mail del próximo paso">
        {abierto ? (
          <form
            // Con `onSubmit` y no con `action`: React reinicia el formulario después de una acción,
            // y tras un envío fallido «A quién» mostraba otro destinatario.
            onSubmit={(e) => {
              e.preventDefault()
              if (enviando || aviso !== null) return
              const form = new FormData(e.currentTarget)
              for (const a of adjuntos) form.append('adjuntos', a)
              startTransition(() => {
                enviar(form)
              })
            }}
          >
            <CabeceraDeDialogo titulo={listo === null ? 'Mail del próximo paso' : listo.paso.que} onCerrar={cerrar} />
            {mail === null ? (
              <p className="meta" role="status">
                Preparando el mail…
              </p>
            ) : mail.estado !== 'LISTO' ? (
              <p className="estado estado--aviso" role="alert">
                {{ ...IMPEDIMENTOS, ...textos.impedimentos }[mail.estado]}{' '}
                {mail.estado === 'SIN_CONECTAR' || mail.estado === 'RECONECTAR' ? <Link href="/comunicacion">Ir a Comunicación</Link> : null}
              </p>
            ) : (
              <>
                <input type="hidden" name="gestion" value={gestion} />
                <input type="hidden" name="destinatario" value={mail.para} />
                {/* El texto se preparó para la primera dirección: con su firma de Gmail, o con el nombre si no tiene. */}
                <input type="hidden" name="firma" value={mail.de[0]?.firma == null ? '' : 'gmail'} />
                <input type="hidden" name="cumplir" value={ofreceCumplir && cumplir ? (mail.paso.requisito?.id ?? '') : ''} />
                <div className="formulario-modal">
                  <label className="campo campo--ancho">
                    <span>{textos.opciones ?? 'A quién'}</span>
                    <select
                      value={mail.para}
                      onChange={(e) => {
                        setElegido(e.target.value)
                      }}
                    >
                      {mail.opciones.map((o) => (
                        <option key={o.destinatario} value={o.destinatario}>
                          {o.etiqueta}
                          {o.destinatario === mail.paso.para ? ' (sugerido)' : ''}
                          {o.nombre === null ? '' : ` · ${o.nombre}`}
                        </option>
                      ))}
                    </select>
                  </label>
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
                            list={sugeridos.length === 0 ? undefined : `${campo}-mails`}
                            required
                            placeholder="nombre@dominio.com"
                            aria-label={i === 0 ? 'Destinatario' : `Destinatario ${String(i + 1)}`}
                            size={Math.max(d.length, 18)}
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
                  {sugeridos.length === 0 ? null : (
                    <datalist id={`${campo}-mails`}>
                      {sugeridos.map((s) => (
                        <option key={s.mail} value={s.mail}>
                          {s.nombre}
                        </option>
                      ))}
                    </datalist>
                  )}
                  {opcion?.mails.length === 0 ? (
                    <p className="meta campo--ancho">
                      {textos.sinMail(mail.para, opcion.etiqueta)}
                    </p>
                  ) : null}
                  <label className="campo">
                    <span>De</span>
                    {mail.de.length > 1 ? (
                      <select
                        name="de"
                        value={texto.de}
                        onChange={(e) => {
                          setTexto({ ...texto, de: e.target.value })
                        }}
                        required
                      >
                        {mail.de.map((r) => (
                          <option key={r.direccion} value={r.direccion}>
                            {r.nombre === '' ? r.direccion : `${r.nombre} <${r.direccion}>`}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <>
                        <input type="hidden" name="de" value={texto.de} />
                        <input value={`${texto.de} (tu Gmail)`} readOnly aria-readonly="true" />
                      </>
                    )}
                  </label>
                  <label className="campo campo--ancho">
                    <span>Asunto</span>
                    <input
                      name="asunto"
                      value={texto.asunto}
                      onChange={(e) => {
                        setTexto({ ...texto, asunto: e.target.value })
                      }}
                      maxLength={ASUNTO_MAXIMO}
                      required
                    />
                  </label>
                  <label className="campo campo--ancho">
                    <span>Mensaje</span>
                    <textarea
                      ref={mensaje}
                      name="cuerpo"
                      value={texto.cuerpo}
                      onChange={(e) => {
                        setTexto({ ...texto, cuerpo: e.target.value })
                      }}
                      rows={16}
                      maxLength={CUERPO_MAXIMO}
                      required
                    />
                  </label>
                  {sinCompletar ? (
                    <p className="estado estado--aviso campo--ancho">
                      Completá o borrá las partes entre corchetes para poder enviarlo.{' '}
                      {PARTE.test(texto.cuerpo) ? (
                        <button type="button" className="boton-texto" onClick={irALaProxima}>
                          Ir a la próxima
                        </button>
                      ) : null}
                    </p>
                  ) : null}
                  {mail.seguimiento === undefined ? null : (
                    <>
                      <label className="campo">
                        <span>Próximo contacto</span>
                        <input
                          key={mail.para}
                          name="proximo"
                          type="date"
                          required
                          min={mail.seguimiento.desde}
                          defaultValue={mail.seguimiento.proximoContacto}
                        />
                      </label>
                      {mail.seguimiento.validez === null ? null : (
                        <label className="campo">
                          <span>Cotización válida hasta</span>
                          <input name="validez" type="date" required min={mail.seguimiento.desde} defaultValue={mail.seguimiento.validez} />
                        </label>
                      )}
                    </>
                  )}
                  <div className="campo campo--ancho">
                    <label htmlFor={`${campo}-adjuntos`}>Adjuntos (hasta 4 MB en total)</label>
                    <input
                      id={`${campo}-adjuntos`}
                      type="file"
                      multiple
                      onChange={(e) => {
                        const nuevos = [...(e.target.files ?? [])]
                        e.target.value = ''
                        setAdjuntos((lista) => [...lista, ...nuevos])
                      }}
                    />
                    {adjuntos.map((a, i) => (
                      <span key={i} className="destinatario">
                        {a.name}
                        <button
                          type="button"
                          className="boton-icono"
                          aria-label={`Quitar ${a.name}`}
                          title="Quitar"
                          onClick={() => {
                            setAdjuntos((lista) => lista.filter((_, j) => j !== i))
                          }}
                        >
                          <IconoCruz />
                        </button>
                      </span>
                    ))}
                    {pasado ? (
                      <p className="estado estado--aviso" role="alert">
                        Los adjuntos suman más de 4 MB. Sacá alguno o pasá un enlace de Drive en el texto.
                      </p>
                    ) : faltaAdjuntar ? (
                      <p className="estado estado--aviso">El texto dice que va algo adjunto y todavía no elegiste ningún archivo.</p>
                    ) : null}
                  </div>
                  {remitente?.firma == null ? null : (
                    <div className="campo campo--ancho">
                      <span>Firma (la de {remitente.direccion} en tu Gmail, va debajo del mensaje)</span>
                      <iframe
                        className="firma-de-gmail"
                        title="Tu firma de Gmail"
                        sandbox=""
                        srcDoc={`<body style="margin:8px;font-family:Arial,sans-serif;font-size:13px">${remitente.firma}</body>`}
                      />
                    </div>
                  )}
                </div>
                {ofreceCumplir ? (
                  <label className="interruptor">
                    <input
                      type="checkbox"
                      role="switch"
                      checked={cumplir}
                      onChange={(e) => {
                        setCumplir(e.target.checked)
                      }}
                    />
                    <span>
                      {mail.paso.cumpleAlEnviar === 'SI' ? 'Al enviar, marcar cumplido' : 'Ya está hecho: al enviar, marcar cumplido'} «
                      {mail.paso.requisito?.nombre}»
                    </span>
                  </label>
                ) : null}
                <p className="meta">
                  Cambiar «{textos.opciones ?? 'A quién'}» vuelve a cargar el texto. El mail sale de tu Gmail y queda en {textos.dondeQueda}.
                </p>
              </>
            )}
            {aviso === null ? null : (
              <p className="estado estado--aviso" role="alert">
                {aviso}
              </p>
            )}
            {estado?.ok === false ? (
              <p className="estado estado--aviso" role="alert">
                {estado.error}
              </p>
            ) : null}
            <div className="fila fila--fin">
              <button type="button" className="boton boton--secundario" onClick={cerrar}>
                {aviso === null ? 'Cancelar' : 'Cerrar'}
              </button>
              {listo === null || aviso !== null ? null : (
                <button type="submit" className="boton" disabled={pasado || sinCompletar || enviando} aria-busy={enviando}>
                  {enviando ? 'Enviando…' : 'Enviar'}
                </button>
              )}
            </div>
          </form>
        ) : null}
      </dialog>
    </>
  )
}
