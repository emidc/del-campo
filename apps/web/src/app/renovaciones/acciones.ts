'use server'

// Comentario de renovación y envío de la póliza nueva por mail, desde la tabla. Pasan por el
// guard de sesión y por `conDatos`.

import type { MailDeRenovacion, ResultadoDeEnvio } from '@del-campo/api'
import { comentarRenovacion, enviarMailDeRenovacion, prepararMailDeRenovacion } from '@del-campo/api'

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

export type MailPreparado = MailDeRenovacion | { readonly estado: 'ERROR' }

/** El mail de la póliza nueva, con el texto precargado, para mostrarlo en el modal. */
export async function prepararEnvioPorMail(poliza: string): Promise<MailPreparado> {
  const principal = await requireAdmitted()
  try {
    return await consultar(prepararMailDeRenovacion(principal, poliza))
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
  DESTINATARIO: 'Elegí uno de los mails del cliente.',
  TEXTO: 'Revisá el asunto (una línea, hasta 200 caracteres) y el texto.',
  ERROR: 'Gmail no aceptó el mail y no salió. Probá de nuevo.',
  INCIERTO: 'Gmail no confirmó el envío y puede haber salido. Antes de volver a enviarlo, fijate en tus Enviados de Gmail.',
}

export type ResultadoDeEnvioPorMail = null | { readonly ok: true } | { readonly ok: false; readonly error: string }

export async function enviarPorMail(_previo: ResultadoDeEnvioPorMail, form: FormData): Promise<ResultadoDeEnvioPorMail> {
  const principal = await requireAdmitted()
  const texto = (campo: string): string => {
    const valor = form.get(campo)
    return typeof valor === 'string' ? valor : ''
  }
  try {
    const resultado = await consultar(
      enviarMailDeRenovacion(principal, { polizaId: texto('poliza'), para: texto('para'), asunto: texto('asunto'), cuerpo: texto('cuerpo') }),
    )
    return resultado.estado === 'ENVIADO' ? { ok: true } : { ok: false, error: AVISOS[resultado.estado] }
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('renovaciones: no se pudo enviar el mail', error instanceof Error ? error.name : 'error')
    return { ok: false, error: AVISOS.INCIERTO }
  }
}
