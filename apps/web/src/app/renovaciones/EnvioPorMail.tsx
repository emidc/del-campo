'use client'

// El modal para enviarle un mail al cliente: la póliza nueva, desde Renovaciones, o el
// recordatorio de una cuota, desde Pagos. Al abrirse pide el texto precargado y los mails del
// cliente; la persona lo revisa, puede cambiarlo, y lo envía desde su Gmail. Si el envío
// falla, el modal sigue abierto con el aviso y nada queda registrado.

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useActionState, useEffect, useRef, useState } from 'react'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import { fecha, instante } from '@/lib/formato'

import { Campo } from '../poliza/FormularioDePoliza'
import type { MailPreparado, ResultadoDeEnvioPorMail } from './acciones'
import { enviarPorMail, prepararEnvioPorMail } from './acciones'

// Los mismos topes que valida el servidor (`envios/renovacion.ts`); el componente es de
// cliente y no importa el paquete de la API.
const ASUNTO_MAXIMO = 200
const CUERPO_MAXIMO = 10_000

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
  titulo,
  abierto,
  onCerrar,
}: {
  readonly poliza: string
  /** La cuota del recordatorio de pago; sin ella, la póliza renovada. */
  readonly cuota?: number | null
  readonly titulo: string
  readonly abierto: boolean
  readonly onCerrar: () => void
}) {
  const dialogo = useRef<HTMLDialogElement>(null)
  const router = useRouter()
  const [mail, setMail] = useState<MailPreparado | null>(null)
  // Controlados: React vacía los campos no controlados al terminar cada envío, también uno fallido,
  // y se perdería lo que la persona corrigió.
  const [texto, setTexto] = useState({ para: '', asunto: '', cuerpo: '' })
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
    prepararEnvioPorMail(poliza, cuota).then(
      (preparado) => {
        if (!vigente) return
        setMail(preparado)
        if (preparado.estado === 'LISTO') setTexto({ para: preparado.destinatarios[0] ?? '', asunto: preparado.asunto, cuerpo: preparado.cuerpo })
      },
      () => {
        if (vigente) setMail({ estado: 'ERROR' })
      },
    )
    return () => {
      vigente = false
    }
  }, [abierto, poliza, cuota])

  useEffect(() => {
    if (estado !== ultimo.current && estado?.ok === true) {
      onCerrar()
      router.refresh()
    }
    ultimo.current = estado
  }, [estado, onCerrar, router])

  return (
    <dialog ref={dialogo} className="dialogo dialogo--ancho" onClose={onCerrar} aria-label={titulo}>
      {abierto ? (
        <form action={enviar}>
          <h2>{titulo}</h2>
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
              <input type="hidden" name="cuota" value={mail.cuota === null ? '' : String(mail.cuota.numero)} />
              <input type="hidden" name="firma" value={mail.firma === null ? '' : 'gmail'} />
              {mail.envios.length > 0 ? (
                <p className="meta">
                  Ya se envió: {mail.envios.map((e) => `${e.canal === 'EMAIL' ? 'por mail a' : 'por WhatsApp a'} ${e.para}, ${instante(e.en)}, ${e.por}`).join('; ')}.
                </p>
              ) : null}
              <div className="formulario-modal">
                <Campo etiqueta="Para">
                  {mail.destinatarios.length === 1 ? (
                    <input name="para" value={mail.destinatarios[0]} readOnly aria-readonly="true" />
                  ) : (
                    <select name="para" value={texto.para} onChange={(e) => { setTexto({ ...texto, para: e.target.value }); }} required>
                      {mail.destinatarios.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  )}
                </Campo>
                <Campo etiqueta="De">
                  <input value={`${mail.de} (tu Gmail)`} readOnly aria-readonly="true" />
                </Campo>
                <Campo etiqueta="Asunto" ancho>
                  <input name="asunto" value={texto.asunto} onChange={(e) => { setTexto({ ...texto, asunto: e.target.value }); }} maxLength={ASUNTO_MAXIMO} required />
                </Campo>
                <Campo etiqueta="Mensaje" ancho>
                  <textarea
                    name="cuerpo"
                    value={texto.cuerpo}
                    onChange={(e) => { setTexto({ ...texto, cuerpo: e.target.value }); }}
                    rows={16}
                    maxLength={CUERPO_MAXIMO}
                    required
                  />
                </Campo>
                {mail.firma === null ? null : (
                  <div className="campo campo--ancho">
                    <span>Firma (la de tu Gmail, va debajo del mensaje)</span>
                    {/* Sin permisos: sólo muestra la firma, como la guarda Gmail, sin correr nada. */}
                    <iframe
                      className="firma-de-gmail"
                      title="Tu firma de Gmail"
                      sandbox=""
                      srcDoc={`<body style="margin:8px;font-family:Arial,sans-serif;font-size:13px">${mail.firma}</body>`}
                    />
                  </div>
                )}
              </div>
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
