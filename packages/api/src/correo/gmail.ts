// Cliente mínimo de Google para el correo: OAuth (canje, renovación y revocación del
// permiso) y las pocas llamadas de la API de Gmail que hacen falta. Contra `fetch`
// inyectable, para probarlo sin red. Ningún log con contenido de correos ni tokens.

import type { GoogleConfig } from './config.ts'
import { PERMISOS_PEDIDOS, redirectUri } from './config.ts'

export type Fetch = typeof fetch

const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth'
const TOKEN = 'https://oauth2.googleapis.com/token'
const REVOKE = 'https://oauth2.googleapis.com/revoke'
const API = 'https://gmail.googleapis.com/gmail/v1/users/me'
/** Para mandar un mail grande, con adjuntos: Gmail acepta hasta 35 MB por esta vía. */
const SUBIDA = 'https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media'
/** Hasta este tamaño el mail va en el cuerpo JSON; más grande, por la subida. */
const MAIL_EN_JSON = 1024 * 1024

/** Google ya no acepta el permiso: revocado, contraseña cambiada o cuenta suspendida. */
export class PermisoRevocado extends Error {
  constructor() {
    super('Google revocó el permiso de la casilla')
    this.name = 'PermisoRevocado'
  }
}

/** El punto de lectura del historial es demasiado viejo (Gmail responde 404). */
export class HistorialVencido extends Error {
  constructor() {
    super('el historial de Gmail ya no tiene ese punto de partida')
    this.name = 'HistorialVencido'
  }
}

export class ErrorDeGoogle extends Error {
  readonly status: number

  constructor(operacion: string, status: number) {
    super(`Google respondió ${String(status)} a ${operacion}`)
    this.name = 'ErrorDeGoogle'
    this.status = status
  }
}

// ── OAuth ────────────────────────────────────────────────────────────────────

export interface PedidoDeAutorizacion {
  readonly state: string
  readonly codeChallenge: string
  /** La cuenta con la que la persona entra a Broker OS: Google la propone primero. */
  readonly loginHint: string
}

export const urlDeAutorizacion = (google: GoogleConfig, pedido: PedidoDeAutorizacion): string => {
  const url = new URL(AUTH)
  url.search = new URLSearchParams({
    client_id: google.clientId,
    redirect_uri: redirectUri(google),
    response_type: 'code',
    scope: PERMISOS_PEDIDOS.join(' '),
    // `offline` y `consent`: Google entrega un permiso renovable cada vez que se conecta.
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'false',
    state: pedido.state,
    code_challenge: pedido.codeChallenge,
    code_challenge_method: 'S256',
    login_hint: pedido.loginHint,
  }).toString()
  return url.href
}

export interface PermisoNuevo {
  readonly refreshToken: string
  readonly accessToken: string
  readonly scopes: readonly string[]
}

interface RespuestaDeToken {
  readonly access_token?: string
  readonly refresh_token?: string
  readonly scope?: string
  readonly error?: string
}

const pedirToken = async (fetcher: Fetch, cuerpo: Record<string, string>): Promise<RespuestaDeToken & { status: number }> => {
  const respuesta = await fetcher(TOKEN, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(cuerpo).toString(),
  })
  const json = (await respuesta.json().catch(() => ({}))) as RespuestaDeToken
  return { ...json, status: respuesta.status }
}

export const canjearCodigo = async (
  google: GoogleConfig,
  code: string,
  codeVerifier: string,
  fetcher: Fetch = fetch,
): Promise<PermisoNuevo> => {
  const r = await pedirToken(fetcher, {
    grant_type: 'authorization_code',
    code,
    code_verifier: codeVerifier,
    client_id: google.clientId,
    client_secret: google.clientSecret,
    redirect_uri: redirectUri(google),
  })
  if (r.status !== 200 || r.access_token === undefined) throw new ErrorDeGoogle('el canje del código', r.status)
  if (r.refresh_token === undefined) throw new Error('Google no entregó un permiso renovable')
  return { refreshToken: r.refresh_token, accessToken: r.access_token, scopes: (r.scope ?? '').split(' ').filter((s) => s !== '') }
}

export const tokenDeAcceso = async (google: GoogleConfig, refreshToken: string, fetcher: Fetch = fetch): Promise<string> => {
  const r = await pedirToken(fetcher, {
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    client_id: google.clientId,
    client_secret: google.clientSecret,
  })
  if (r.error === 'invalid_grant') throw new PermisoRevocado()
  if (r.status !== 200 || r.access_token === undefined) throw new ErrorDeGoogle('la renovación del permiso', r.status)
  return r.access_token
}

/** Lo mejor posible: si Google no responde, el permiso igual se borra de la base. */
export const revocar = async (token: string, fetcher: Fetch = fetch): Promise<void> => {
  await fetcher(REVOKE, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token }).toString(),
  }).catch(() => undefined)
}

// ── API de Gmail ─────────────────────────────────────────────────────────────

export interface GmailHeader {
  readonly name: string
  readonly value: string
}

export interface GmailPart {
  readonly partId?: string
  readonly mimeType?: string
  readonly filename?: string
  readonly headers?: readonly GmailHeader[]
  readonly body?: { readonly attachmentId?: string; readonly size?: number; readonly data?: string }
  readonly parts?: readonly GmailPart[]
}

export interface GmailMessage {
  readonly id: string
  readonly threadId: string
  readonly labelIds?: readonly string[]
  readonly internalDate?: string
  /** El comienzo del texto, como lo muestra Gmail (con entidades HTML). */
  readonly snippet?: string
  readonly payload?: GmailPart
}

export interface GmailThread {
  readonly id: string
  readonly messages?: readonly GmailMessage[]
}

interface Referencia {
  readonly id: string
  readonly threadId: string
  readonly labelIds?: readonly string[]
}

export interface GmailHistoryRecord {
  readonly id: string
  readonly messagesAdded?: readonly { readonly message: Referencia }[]
  readonly labelsAdded?: readonly { readonly message: Referencia; readonly labelIds?: readonly string[] }[]
}

export interface PaginaDeHistorial {
  readonly history?: readonly GmailHistoryRecord[]
  readonly nextPageToken?: string
  readonly historyId: string
}

export interface Gmail {
  perfil(): Promise<{ readonly emailAddress: string; readonly historyId: string }>
  etiquetas(): Promise<readonly { readonly id: string; readonly name: string }[]>
  crearEtiqueta(nombre: string): Promise<{ readonly id: string }>
  /** Lanza `HistorialVencido` si `desde` ya no está disponible. */
  historial(desde: string, pagina?: string): Promise<PaginaDeHistorial>
  /** Los hilos con la etiqueta, hasta `limite`, los más recientes primero. */
  hilosConEtiqueta(etiqueta: string, limite: number): Promise<readonly string[]>
  hilo(id: string): Promise<GmailThread>
  /** Los hilos más recientes que cumplen la búsqueda de Gmail `consulta`, hasta `limite`. */
  buscarHilos(consulta: string, limite: number): Promise<readonly string[]>
  /** El hilo con sólo los encabezados de cada correo: para listar, sin leer el texto. */
  resumenDeHilo(id: string): Promise<GmailThread>
  /** Pone y saca etiquetas en todos los correos del hilo. */
  etiquetarHilo(id: string, poner: readonly string[], sacar: readonly string[]): Promise<void>
  /** Envía un mail ya armado (`mensajeMime`) desde la casilla. */
  enviar(raw: string): Promise<{ readonly id: string; readonly threadId: string }>
  /** Las direcciones desde las que la casilla puede enviar: la propia y sus alias verificados. */
  alias(): Promise<readonly AliasDeGmail[]>
}

/** Una dirección «Enviar como» de Gmail, con su firma en HTML (vacía si no tiene). */
export interface AliasDeGmail {
  readonly direccion: string
  /** El nombre que Gmail pone en «De»; vacío si usa el de la cuenta. */
  readonly nombre: string
  readonly predeterminado: boolean
  readonly firma: string
}

interface SendAs {
  readonly sendAsEmail: string
  readonly displayName?: string
  readonly isDefault?: boolean
  readonly isPrimary?: boolean
  readonly verificationStatus?: string
  readonly signature?: string
}

/** Los encabezados que pide `resumenDeHilo`. */
const ENCABEZADOS_DE_RESUMEN = ['From', 'To', 'Cc', 'Subject', 'Date', 'Message-ID'] as const

export const gmailCon = (accessToken: string, fetcher: Fetch = fetch): Gmail => {
  const llamar = async <T>(operacion: string, ruta: string, init?: RequestInit): Promise<T> => {
    const respuesta = await fetcher(`${API}${ruta}`, {
      ...init,
      headers: { authorization: `Bearer ${accessToken}`, ...(init?.body === undefined ? {} : { 'content-type': 'application/json' }) },
    })
    if (respuesta.status === 401) throw new PermisoRevocado()
    if (operacion === 'historial' && respuesta.status === 404) throw new HistorialVencido()
    if (!respuesta.ok) throw new ErrorDeGoogle(operacion, respuesta.status)
    return (await respuesta.json()) as T
  }

  return {
    perfil: () => llamar('perfil', '/profile'),
    etiquetas: async () => (await llamar<{ labels?: { id: string; name: string }[] }>('etiquetas', '/labels')).labels ?? [],
    crearEtiqueta: (nombre) =>
      llamar('crear etiqueta', '/labels', {
        method: 'POST',
        body: JSON.stringify({ name: nombre, labelListVisibility: 'labelShow', messageListVisibility: 'show' }),
      }),
    historial: (desde, pagina) => {
      const q = new URLSearchParams({ startHistoryId: desde })
      q.append('historyTypes', 'messageAdded')
      q.append('historyTypes', 'labelAdded')
      if (pagina !== undefined) q.set('pageToken', pagina)
      return llamar('historial', `/history?${q.toString()}`)
    },
    hilosConEtiqueta: async (etiqueta, limite) => {
      const ids: string[] = []
      let pagina: string | undefined
      do {
        const q = new URLSearchParams({ labelIds: etiqueta, maxResults: String(Math.min(100, limite)) })
        if (pagina !== undefined) q.set('pageToken', pagina)
        const r = await llamar<{ threads?: { id: string }[]; nextPageToken?: string }>('hilos con etiqueta', `/threads?${q.toString()}`)
        ids.push(...(r.threads ?? []).map((t) => t.id))
        pagina = r.nextPageToken
      } while (pagina !== undefined && ids.length < limite)
      return ids.slice(0, limite)
    },
    hilo: (id) => llamar('hilo', `/threads/${encodeURIComponent(id)}?format=full`),
    buscarHilos: async (consulta, limite) => {
      const q = new URLSearchParams({ q: consulta, maxResults: String(limite) })
      const r = await llamar<{ threads?: { id: string }[] }>('hilos recientes', `/threads?${q.toString()}`)
      return (r.threads ?? []).map((t) => t.id)
    },
    resumenDeHilo: (id) => {
      const q = new URLSearchParams({ format: 'metadata' })
      for (const encabezado of ENCABEZADOS_DE_RESUMEN) q.append('metadataHeaders', encabezado)
      return llamar('resumen de hilo', `/threads/${encodeURIComponent(id)}?${q.toString()}`)
    },
    etiquetarHilo: async (id, poner, sacar) => {
      await llamar('etiquetar hilo', `/threads/${encodeURIComponent(id)}/modify`, {
        method: 'POST',
        body: JSON.stringify({ addLabelIds: poner, removeLabelIds: sacar }),
      })
    },
    enviar: async (raw) => {
      if (raw.length <= MAIL_EN_JSON) return llamar('enviar', '/messages/send', { method: 'POST', body: JSON.stringify({ raw }) })
      const respuesta = await fetcher(SUBIDA, {
        method: 'POST',
        headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'message/rfc822' },
        body: Buffer.from(raw, 'base64url'),
      })
      if (respuesta.status === 401) throw new PermisoRevocado()
      if (!respuesta.ok) throw new ErrorDeGoogle('enviar', respuesta.status)
      return (await respuesta.json()) as { readonly id: string; readonly threadId: string }
    },
    alias: async () =>
      ((await llamar<{ sendAs?: SendAs[] }>('alias', '/settings/sendAs')).sendAs ?? [])
        // Un alias sin verificar no envía: Gmail lo rechaza.
        .filter((a) => a.isPrimary === true || a.verificationStatus === 'accepted')
        .map((a) => ({ direccion: a.sendAsEmail, nombre: a.displayName ?? '', predeterminado: a.isDefault === true, firma: a.signature ?? '' })),
  }
}
