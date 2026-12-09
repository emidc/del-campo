// Configuración del correo (T-0073), leída del entorno en cada uso. Ningún valor está en el
// repositorio; `docs/despliegue/vercel-vs01.md` documenta cada variable. Sin configuración,
// el correo no se ofrece y la sincronización responde 503: nada se rompe.

import { claveDeTokens } from './cifrado.ts'

export type Env = Readonly<Record<string, string | undefined>>

/** La ruta exacta que hay que registrar en el cliente OAuth del proyecto interno. */
export const CORREO_REDIRECT_PATH = '/api/correo/google/callback'

/** Leer correos y crear la etiqueta. Nada de enviar, borrar ni modificar. */
export const GMAIL_SCOPES = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.labels',
] as const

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

export interface StorageConfig {
  readonly url: string
  readonly key: string
  readonly bucket: string
}

export interface CorreoConfig {
  readonly google: GoogleConfig
  /** Cifra el permiso de Google de cada casilla (AES-256-GCM). */
  readonly tokenKey: Buffer
  readonly storage: StorageConfig
}

const valor = (env: Env, nombre: string): string => (env[nombre] ?? '').trim()

/** `null` si falta cualquier variable: el correo queda apagado en ese entorno. */
export const correoConfig = (env: Env = process.env): CorreoConfig | null => {
  const clientId = valor(env, 'GMAIL_OAUTH_CLIENT_ID')
  const clientSecret = valor(env, 'GMAIL_OAUTH_CLIENT_SECRET')
  const baseUrl = valor(env, 'VS01_BASE_URL').replace(/\/+$/, '')
  const tokenKey = valor(env, 'GMAIL_TOKEN_KEY')
  const storageUrl = valor(env, 'SUPABASE_URL').replace(/\/+$/, '')
  const storageKey = valor(env, 'SUPABASE_SECRET_KEY')
  if ([clientId, clientSecret, baseUrl, tokenKey, storageUrl, storageKey].includes('')) return null
  return {
    google: { clientId, clientSecret, baseUrl },
    tokenKey: claveDeTokens(tokenKey),
    storage: { url: storageUrl, key: storageKey, bucket: valor(env, 'CORREO_BUCKET') || 'correo' },
  }
}

export const redirectUri = (google: GoogleConfig): string => `${google.baseUrl}${CORREO_REDIRECT_PATH}`
