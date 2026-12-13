// Configuración del correo (T-0073), leída del entorno en cada uso. Ningún valor está en el
// repositorio; `docs/despliegue/vercel-vs01.md` documenta cada variable. Sin configuración,
// el correo no se ofrece y la sincronización responde 503: nada se rompe.

import { claveDeTokens } from './cifrado.ts'

export type Env = Readonly<Record<string, string | undefined>>

/** La ruta exacta que hay que registrar en el cliente OAuth del proyecto interno. */
export const CORREO_REDIRECT_PATH = '/api/correo/google/callback'

/**
 * Leer correos, crear la etiqueta y ponerla o sacarla en un hilo (D-0091). Google lo llama
 * «leer, redactar y enviar», pero Broker OS no borra nada.
 */
export const PERMISO_DE_GMAIL = 'https://www.googleapis.com/auth/gmail.modify'
/** Los permisos sin los que la casilla no se conecta. */
export const GMAIL_SCOPES = [PERMISO_DE_GMAIL] as const

/**
 * Drive con la cuenta de quien envía (D-0092): bajar la póliza para adjuntarla al mail de
 * renovación y compartirla con el destinatario. Se pide al conectar, pero no es
 * obligatorio: sin él, la póliza va como enlace.
 */
export const PERMISO_DE_DRIVE = 'https://www.googleapis.com/auth/drive'

/**
 * Calendar con la cuenta de cada integrante: agendar una tarea o el plazo de un siniestro
 * en su propio calendario, sólo cuando lo elige en la pantalla. Opcional, como Drive.
 */
export const PERMISO_DE_CALENDAR = 'https://www.googleapis.com/auth/calendar.events'

/** Lo que Broker OS le pide a Google al conectar la casilla. */
export const PERMISOS_PEDIDOS = [...GMAIL_SCOPES, PERMISO_DE_DRIVE, PERMISO_DE_CALENDAR] as const

/** Si los permisos que dio una casilla alcanzan para poner y sacar la etiqueta. */
export const puedeEtiquetar = (scopes: readonly string[]): boolean => scopes.includes(PERMISO_DE_GMAIL)

/** Si los permisos que dio una casilla alcanzan para adjuntar y compartir la póliza de Drive. */
export const usaDrive = (scopes: readonly string[]): boolean => scopes.includes(PERMISO_DE_DRIVE)

/** Si los permisos que dio una casilla alcanzan para agendar en Calendar. */
export const usaCalendar = (scopes: readonly string[]): boolean => scopes.includes(PERMISO_DE_CALENDAR)

/** La etiqueta que marca en Gmail lo que se guarda en Broker OS. */
export const ETIQUETA = 'Broker OS'

/** Las direcciones de estos dominios son del equipo: nunca identifican a un cliente. */
export const DOMINIOS_DEL_EQUIPO = ['delcamposeguros.com', 'delcampobroker.com'] as const

export interface GoogleConfig {
  readonly clientId: string
  readonly clientSecret: string
  /** URL pública de la app. El `redirect_uri` se deriva de acá y nunca del header Host. */
  readonly baseUrl: string
}

export interface CorreoConfig {
  readonly google: GoogleConfig
  /** Cifra el permiso de Google de cada casilla (AES-256-GCM). */
  readonly tokenKey: Buffer
}

const valor = (env: Env, nombre: string): string => (env[nombre] ?? '').trim()

/** `null` si falta cualquier variable: el correo queda apagado en ese entorno. */
export const correoConfig = (env: Env = process.env): CorreoConfig | null => {
  const clientId = valor(env, 'GMAIL_OAUTH_CLIENT_ID')
  const clientSecret = valor(env, 'GMAIL_OAUTH_CLIENT_SECRET')
  const baseUrl = valor(env, 'VS01_BASE_URL').replace(/\/+$/, '')
  const tokenKey = valor(env, 'GMAIL_TOKEN_KEY')
  if ([clientId, clientSecret, baseUrl, tokenKey].includes('')) return null
  return { google: { clientId, clientSecret, baseUrl }, tokenKey: claveDeTokens(tokenKey) }
}

export const redirectUri = (google: GoogleConfig): string => `${google.baseUrl}${CORREO_REDIRECT_PATH}`
