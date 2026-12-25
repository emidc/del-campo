// Lo común de los mails que salen desde la ficha de un siniestro o de una renovación: las
// direcciones de quien envía, el envío desde su Gmail y el hilo guardado en la gestión.

import type { getOwnProfile } from '@del-campo/db'

import { descifrar } from '../correo/cifrado.ts'
import { puedeEtiquetar } from '../correo/config.ts'
import { ErrorDeGoogle, PermisoRevocado, type Gmail } from '../correo/gmail.ts'
import { casillaDeUsuario, estadoDe } from '../correo/recientes.ts'
import { mensajeMime, type Adjunto } from '../correo/redactar.ts'
import { pedirReconexion } from '../correo/sincronizar.ts'
import {
  ASUNTO_MAXIMO,
  CUERPO_MAXIMO,
  destinatariosDe,
  firmaDe,
  guardarEnviado,
  mismaDireccion,
  motivoDe,
  remitentesDe,
  soloLaCasilla,
  type DependenciasDeEnvio,
  type Remitente,
} from './mail.ts'
import { cierre } from './plantillas.ts'

/** Lo que suman los adjuntos: Vercel no recibe pedidos de más de 4,5 MB. */
export const ADJUNTOS_DE_GESTION_MAXIMO = 4 * 1024 * 1024

export interface TextoDeMail {
  readonly para: readonly string[]
  readonly asunto: string
  readonly cuerpo: string
  readonly de?: string
  /** El texto se preparó para llevar abajo la firma de Gmail de esa dirección. */
  readonly conFirma?: boolean
  /** Los archivos que eligió quien envía. */
  readonly adjuntos?: readonly Adjunto[]
}

/** El pedido ya revisado: destinatarios válidos y texto limpio. */
export interface TextoRevisado extends TextoDeMail {
  readonly adjuntos: readonly Adjunto[]
}

export const revisarTexto = (pedido: TextoDeMail): TextoRevisado | { readonly estado: 'TEXTO' | 'DESTINATARIO' | 'ADJUNTOS' } => {
  const asunto = pedido.asunto.trim()
  const cuerpo = pedido.cuerpo.replace(/\r\n/g, '\n').trim()
  if (asunto === '' || asunto.length > ASUNTO_MAXIMO || /[\r\n]/.test(asunto) || cuerpo === '' || cuerpo.length > CUERPO_MAXIMO)
    return { estado: 'TEXTO' }
  const para = destinatariosDe(pedido.para)
  if (para === null) return { estado: 'DESTINATARIO' }
  const adjuntos = pedido.adjuntos ?? []
  if (adjuntos.reduce((n, a) => n + a.contenido.length, 0) > ADJUNTOS_DE_GESTION_MAXIMO) return { estado: 'ADJUNTOS' }
  return { ...pedido, para, asunto, cuerpo, adjuntos }
}

interface SinGmail {
  readonly estado: 'SIN_CONECTAR' | 'RECONECTAR'
}
type Perfil = Awaited<ReturnType<typeof getOwnProfile>>

/** Las direcciones desde las que puede escribir quien está en sesión, la primera por defecto. */
export const remitentesPropios = async (
  deps: DependenciasDeEnvio,
  userId: string,
): Promise<SinGmail | { readonly estado: null; readonly de: readonly Remitente[] }> => {
  const casilla = await casillaDeUsuario(deps.sql, userId)
  const estado = estadoDe(casilla)
  if (casilla === null || estado !== null) return { estado: estado ?? 'SIN_CONECTAR' }
  if (casilla.refreshToken === null || !puedeEtiquetar(casilla.scopes)) return { estado: 'RECONECTAR' }
  let de: readonly Remitente[] | null = null
  try {
    de = await remitentesDe(deps.gmail(await deps.tokenDeAcceso(descifrar(casilla.refreshToken, deps.clave))))
  } catch (error) {
    console.error(`[envios] no se pidió el token para los alias: ${motivoDe(error)}`)
  }
  return { estado: null, de: de === null || de.length === 0 ? soloLaCasilla(casilla.emailAddress) : de }
}

/** Lo que va después de «Saludos,»: nada si abajo va la firma de Gmail. */
export const cierreDe = (de: readonly Remitente[], perfil: Perfil): string[] =>
  (de[0]?.firma ?? null) !== null ? [] : cierre(firmaDe(perfil))

export type ResultadoDeGmail =
  | SinGmail
  | { readonly estado: 'DESTINATARIO' | 'ERROR' | 'INCIERTO' | 'REMITENTE' }
  /** Salió. `hiloId` es `null` si no se pudo guardar en la gestión. */
  | { readonly estado: 'ENVIADO'; readonly hiloId: string | null }

/** Envía desde el Gmail de quien está en sesión y guarda el hilo en la gestión y en la ficha del cliente. */
export const enviarDesdeGestion = async (
  deps: DependenciasDeEnvio,
  quien: { readonly userId: string; readonly perfil: Perfil },
  gestion: { readonly id: string; readonly clienteId: string },
  mail: TextoRevisado,
): Promise<ResultadoDeGmail> => {
  const casilla = await casillaDeUsuario(deps.sql, quien.userId)
  const estado = estadoDe(casilla)
  if (casilla === null || estado !== null) return { estado: estado ?? 'SIN_CONECTAR' }
  const { refreshToken } = casilla
  if (refreshToken === null || !puedeEtiquetar(casilla.scopes)) return { estado: 'RECONECTAR' }

  const fallaDeGmail = async (error: unknown, enviando: boolean): Promise<ResultadoDeGmail> => {
    if (error instanceof PermisoRevocado) {
      await pedirReconexion(deps.sql, casilla.id)
      return { estado: 'RECONECTAR' }
    }
    console.error(`[envios] el mail de la gestión no salió o no se confirmó: ${motivoDe(error)}`)
    const rechazado = error instanceof ErrorDeGoogle && error.status >= 400 && error.status < 500
    return { estado: !enviando || rechazado ? 'ERROR' : 'INCIERTO' }
  }

  let gmail: Gmail
  try {
    gmail = deps.gmail(await deps.tokenDeAcceso(descifrar(refreshToken, deps.clave)))
  } catch (error) {
    return fallaDeGmail(error, false)
  }
  const leidos = await remitentesDe(gmail)
  const remitentes = leidos === null || leidos.length === 0 ? soloLaCasilla(casilla.emailAddress) : leidos
  const elegido = mail.de?.trim() ?? ''
  const remitente = elegido === '' ? remitentes[0] : remitentes.find((r) => mismaDireccion(r.direccion, elegido))
  if (remitente === undefined) return { estado: leidos === null ? 'ERROR' : 'REMITENTE' }

  const firma = mail.conFirma === true ? remitente.firma : null
  const texto = mail.conFirma === true && firma === null ? [mail.cuerpo, ...cierre(firmaDe(quien.perfil))].join('\n') : mail.cuerpo
  const nombre = remitente.nombre || firmaDe(quien.perfil) || 'Del Campo Broker'
  let raw: string
  try {
    raw = mensajeMime({ de: { nombre, direccion: remitente.direccion }, para: mail.para, asunto: mail.asunto, cuerpo: texto, firma, adjuntos: mail.adjuntos })
  } catch {
    return { estado: 'DESTINATARIO' }
  }
  let enviado: { readonly id: string; readonly threadId: string }
  try {
    enviado = await gmail.enviar(raw)
  } catch (error) {
    return fallaDeGmail(error, true)
  }

  // El mail ya salió: desde acá nada devuelve error, para que nadie lo envíe dos veces.
  const hiloId = await guardarEnviado(deps, gmail, { ...casilla, refreshToken }, enviado.threadId, gestion.clienteId, gestion.id).catch(
    (error: unknown) => {
      console.error(`[envios] el mail de la gestión salió pero no se guardó: ${motivoDe(error)}`)
      return null
    },
  )
  return { estado: 'ENVIADO', hiloId }
}
