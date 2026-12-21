'use server'

// Comentario de renovación y envíos al cliente desde la tabla, por mail o por WhatsApp: la
// póliza nueva, desde Renovaciones, y el recordatorio de una cuota, desde Pagos. Pasan por el
// guard de sesión y por `conDatos`.

import type { MailAlCliente, Momento, ResultadoDeEnvio, ResultadoDeWhatsapp, WhatsappAlCliente } from '@del-campo/api'
import {
  comentarRenovacion,
  enviarMailDeMomento,
  enviarWhatsappDeMomento,
  esMomento,
  prepararMailDeMomento,
  prepararWhatsappDeMomento,
  enviarMailDePago,
  enviarMailDeRenovacion,
  enviarWhatsappDePago,
  enviarWhatsappDeRenovacion,
  prepararMailDePago,
  prepararMailDeRenovacion,
  prepararWhatsappDePago,
  prepararWhatsappDeRenovacion,
} from '@del-campo/api'

import { consultar, requireAdmitted } from '@/lib/sesion'

export type ResultadoDeComentario = { readonly ok: true; readonly texto: string } | { readonly ok: false; readonly error: string }

export async function comentar(poliza: string, texto: string): Promise<ResultadoDeComentario> {
  const principal = await requireAdmitted()
  try {
    const resultado = await consultar(comentarRenovacion(principal, poliza, texto))
    if (resultado === 'largo') return { ok: false, error: 'El comentario puede tener hasta 2.000 caracteres.' }
    if (resultado === 'inexistente') return { ok: false, error: 'No se encontró la póliza.' }
    return { ok: true, texto: texto.replace(/\r\n/g, '\n').trim() }
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('renovaciones: no se pudo guardar el comentario', error)
    return { ok: false, error: 'No se pudo guardar. Probá de nuevo.' }
  }
}

export type MailPreparado = MailAlCliente | { readonly estado: 'ERROR' }

/**
 * El mail con el texto precargado, para mostrarlo en el modal: la póliza nueva, con `cuota` su
 * recordatorio o, con `momento`, el cumpleaños o la bienvenida (desde Marketing).
 */
export async function prepararEnvioPorMail(poliza: string, cuota: number | null, momento: Momento | null = null): Promise<MailPreparado> {
  const principal = await requireAdmitted()
  try {
    if (momento !== null) return await consultar(prepararMailDeMomento(principal, poliza, momento))
    return await consultar(cuota === null ? prepararMailDeRenovacion(principal, poliza) : prepararMailDePago(principal, poliza, cuota))
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('renovaciones: no se pudo preparar el mail', error instanceof Error ? error.name : 'error')
    return { estado: 'ERROR' }
  }
}

const AVISOS: Readonly<Record<Exclude<ResultadoDeEnvio['estado'], 'ENVIADO'>, string>> = {
  SIN_CONFIGURAR: 'El envío por mail no está disponible.',
  SIN_CONECTAR: 'Para enviar, conectá tu Gmail en Comunicación.',
  RECONECTAR: 'Reconectá tu Gmail en Comunicación y aceptá el permiso para enviar.',
  INEXISTENTE: 'No se encontró la póliza.',
  INCOMPLETA: 'Antes de enviarla, tildá «Información completa» y cargá el enlace de Drive.',
  PAGADA: 'La cuota ya está marcada como pagada.',
  DESTINATARIO: 'Revisá los destinatarios: hace falta al menos uno, hasta 10, y cada uno con la forma nombre@dominio.com.',
  TEXTO: 'Revisá el asunto (una línea, hasta 200 caracteres) y el texto.',
  ERROR: 'Gmail no aceptó el mail y no salió. Probá de nuevo.',
  INCIERTO: 'Gmail no confirmó el envío y puede haber salido. Antes de volver a enviarlo, fijate en tus Enviados de Gmail.',
  REMITENTE: 'La dirección elegida en «De» ya no está en tu Gmail. Cerrá y volvé a abrir el envío.',
  ADJUNTO: 'No se pudo bajar la póliza de Drive y el mail no salió. Probá de nuevo o enviala con el enlace.',
  COMPARTIR:
    'Drive no compartió la póliza y el mail no salió. Puede que algún destinatario no sea una cuenta de Google: probá compartirla con cualquiera que tenga el enlace, o adjuntala.',
}

export type ResultadoDeEnvioPorMail = null | { readonly ok: true } | { readonly ok: false; readonly error: string }

export async function enviarPorMail(_previo: ResultadoDeEnvioPorMail, form: FormData): Promise<ResultadoDeEnvioPorMail> {
  const principal = await requireAdmitted()
  const texto = (campo: string): string => {
    const valor = form.get(campo)
    return typeof valor === 'string' ? valor : ''
  }
  const pedido = {
    polizaId: texto('poliza'),
    para: form.getAll('para').filter((d): d is string => typeof d === 'string'),
    asunto: texto('asunto'),
    cuerpo: texto('cuerpo'),
    de: texto('de'),
    conFirma: texto('firma') === 'gmail',
    adjuntar: texto('adjuntar') === 'si',
    compartir: texto('compartir') === 'si',
    publico: texto('publico') === 'si',
  }
  // Con momento es el cumpleaños o la bienvenida; con cuota, el recordatorio de pago; sin ninguno, la póliza renovada.
  const cuota = texto('cuota')
  const momento = texto('momento')
  try {
    const resultado = await consultar(
      esMomento(momento)
        ? enviarMailDeMomento(principal, pedido, momento)
        : cuota === ''
          ? enviarMailDeRenovacion(principal, pedido)
          : enviarMailDePago(principal, { ...pedido, cuota: Number(cuota) }),
    )
    return resultado.estado === 'ENVIADO' ? { ok: true } : { ok: false, error: AVISOS[resultado.estado] }
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('renovaciones: no se pudo enviar el mail', error instanceof Error ? error.name : 'error')
    return { ok: false, error: AVISOS.INCIERTO }
  }
}

export type WhatsappPreparado = WhatsappAlCliente | { readonly estado: 'ERROR' }

/** La plantilla de WhatsApp precargada, para el modal: la póliza nueva, con `cuota` su recordatorio o, con `momento`, el momento. */
export async function prepararEnvioPorWhatsapp(poliza: string, cuota: number | null, momento: Momento | null = null): Promise<WhatsappPreparado> {
  const principal = await requireAdmitted()
  try {
    if (momento !== null) return await consultar(prepararWhatsappDeMomento(principal, poliza, momento))
    return await consultar(cuota === null ? prepararWhatsappDeRenovacion(principal, poliza) : prepararWhatsappDePago(principal, poliza, cuota))
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('renovaciones: no se pudo preparar el WhatsApp', error instanceof Error ? error.name : 'error')
    return { estado: 'ERROR' }
  }
}

const AVISOS_DE_WHATSAPP: Readonly<Record<Exclude<ResultadoDeWhatsapp['estado'], 'ENVIADO' | 'RECHAZADO'>, string>> = {
  SIN_CONFIGURAR: 'El envío por WhatsApp no está configurado.',
  SIN_CONECTAR: 'El envío por WhatsApp no está configurado.',
  RECONECTAR: 'El envío por WhatsApp no está configurado.',
  INEXISTENTE: 'No se encontró la póliza.',
  INCOMPLETA: 'Antes de enviarla, tildá «Información completa» y cargá el enlace de Drive.',
  PAGADA: 'La cuota ya está marcada como pagada.',
  DESTINATARIO: 'Elegí uno de los teléfonos del cliente.',
  TEXTO: 'Completá los campos, en una línea y hasta 200 caracteres cada uno.',
  INCIERTO:
    'WhatsApp no confirmó el envío y puede haber salido: quedó en la conversación como intento sin confirmar. Revisala antes de volver a enviarlo.',
  EN_CURSO: 'Este envío ya está en curso.',
  COMPARTIR: 'Drive no compartió la póliza y el mensaje no salió. Probá sin compartirla o revisá el permiso de Drive en Comunicación.',
  LINK: 'El link de pago tiene que ser una dirección web completa, que empiece con https://.',
  REPETIDO:
    'Ya hubo un envío desde esta ventana que no se confirmó y puede haber salido. Revisá la conversación: para mandar otro, cerrá y volvé a abrir.',
}

/** `nuevaClave`: no salió nada, así que el próximo intento va como un envío nuevo. */
export type ResultadoDeEnvioPorWhatsapp = null | { readonly ok: true } | { readonly ok: false; readonly error: string; readonly nuevaClave: boolean }

export async function enviarPorWhatsapp(_previo: ResultadoDeEnvioPorWhatsapp, form: FormData): Promise<ResultadoDeEnvioPorWhatsapp> {
  const principal = await requireAdmitted()
  const texto = (campo: string): string => {
    const valor = form.get(campo)
    return typeof valor === 'string' ? valor : ''
  }
  // Las variables editables llegan como `variable-N`; el resto lo arma el servidor.
  const valores: Record<number, string> = {}
  for (const [campo, valor] of form.entries()) {
    const numero = /^variable-([1-9]\d?)$/.exec(campo)?.[1]
    if (numero !== undefined && typeof valor === 'string') valores[Number(numero)] = valor
  }
  const pedido = {
    polizaId: texto('poliza'),
    para: texto('para'),
    clave: texto('clave'),
    valores,
    compartir: texto('compartir') === 'si',
    publico: texto('publico') === 'si',
    conLink: texto('link') === 'si',
  }
  const cuota = texto('cuota')
  const momento = texto('momento')
  try {
    const resultado = await consultar(
      esMomento(momento)
        ? enviarWhatsappDeMomento(principal, pedido, momento)
        : cuota === ''
          ? enviarWhatsappDeRenovacion(principal, pedido)
          : enviarWhatsappDePago(principal, { ...pedido, cuota: Number(cuota) }),
    )
    if (resultado.estado === 'ENVIADO') return { ok: true }
    if (resultado.estado === 'RECHAZADO')
      return { ok: false, error: `WhatsApp rechazó el envío y no salió (${resultado.detalle}). Probá por mail.`, nuevaClave: true }
    // Con un intento que pudo haber salido, la clave sigue: otro clic no lo manda de nuevo.
    const pudoSalir = resultado.estado === 'INCIERTO' || resultado.estado === 'EN_CURSO' || resultado.estado === 'REPETIDO'
    return { ok: false, error: AVISOS_DE_WHATSAPP[resultado.estado], nuevaClave: !pudoSalir }
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('renovaciones: no se pudo enviar el WhatsApp', error instanceof Error ? error.name : 'error')
    return { ok: false, error: AVISOS_DE_WHATSAPP.INCIERTO, nuevaClave: false }
  }
}
