// «Conectar mi Gmail» (T-0073). Cada persona del equipo autoriza su propia casilla una vez,
// desde Broker OS, con permiso para leer y para poner o sacar la etiqueta. El permiso se guarda cifrado; la persona puede
// desconectarla cuando quiera, y entonces se revoca en Google y se borra de la base.
//
// El ida y vuelta con Google lleva `state` y el verifier de PKCE en una cookie cifrada de
// diez minutos, atada a la persona que empezó: el callback la rechaza si quien vuelve es
// otra.

import { createHash, randomBytes } from 'node:crypto'

import { EncryptJWT, jwtDecrypt } from 'jose'

import { conDatos } from '../acceso/datos.ts'
import type { Conexion } from '../comunicacion/persistence/database.ts'
import type { Principal } from '../session/admission.ts'
import { cifrar, descifrar } from './cifrado.ts'
import { ETIQUETA, GMAIL_SCOPES, puedeEtiquetar, usaCalendar, usaDrive, type CorreoConfig } from './config.ts'
import { canjearCodigo, gmailCon, revocar, urlDeAutorizacion, type Fetch, type Gmail } from './gmail.ts'

export const CORREO_COOKIE = 'correo_oauth'
export const CORREO_COOKIE_TTL_SECONDS = 10 * 60

interface Ida {
  readonly state: string
  readonly codeVerifier: string
  readonly userId: string
}

const claveDeCookie = (secreto: string): Uint8Array =>
  new Uint8Array(createHash('sha256').update(`correo:${secreto}`, 'utf8').digest())

const sellar = (ida: Ida, secreto: string): Promise<string> =>
  new EncryptJWT({ ...ida })
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
    .setIssuedAt()
    .setExpirationTime(`${String(CORREO_COOKIE_TTL_SECONDS)}s`)
    .encrypt(claveDeCookie(secreto))

const abrir = async (valor: string | undefined, secreto: string): Promise<Ida | null> => {
  if (valor === undefined || valor === '') return null
  try {
    const { payload } = await jwtDecrypt(valor, claveDeCookie(secreto))
    const { state, codeVerifier, userId } = payload
    return typeof state === 'string' && typeof codeVerifier === 'string' && typeof userId === 'string'
      ? { state, codeVerifier, userId }
      : null
  } catch {
    return null
  }
}

/** El id de usuario de quien está en sesión, si es del equipo, según la base. */
export const usuarioDe = (conexion: Conexion, principal: Principal): Promise<string | null> =>
  conDatos(conexion, principal, async (tx) => {
    const [fila] = await tx<{ id: string | null; equipo: boolean }[]>`select authz.usuario() as id, authz.es_admin() as equipo`
    return fila?.equipo === true ? fila.id : null
  })

export interface Inicio {
  readonly url: string
  readonly cookie: string
}

/** `null` si quien pide no es del equipo. */
export const iniciarConexion = async (
  conexion: Conexion,
  principal: Principal,
  config: CorreoConfig,
  secreto: string,
): Promise<Inicio | null> => {
  const userId = await usuarioDe(conexion, principal)
  if (userId === null) return null
  const state = randomBytes(24).toString('base64url')
  const codeVerifier = randomBytes(48).toString('base64url')
  const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url')
  return {
    url: urlDeAutorizacion(config.google, { state, codeChallenge, loginHint: principal.email }),
    cookie: await sellar({ state, codeVerifier, userId }, secreto),
  }
}

export type ResultadoDeConexion =
  | { readonly ok: true; readonly email: string }
  | { readonly ok: false; readonly motivo: 'CANCELADO' | 'VENCIDO' | 'OTRA_CUENTA' | 'SIN_PERMISOS' | 'FALLO' }

/**
 * Vuelta de Google. Exige la misma cuenta con la que la persona entra a Broker OS: así lo
 * que marca queda a su nombre y no al de otra casilla abierta en el mismo navegador.
 */
export const completarConexion = async (
  conexion: Conexion,
  principal: Principal,
  config: CorreoConfig,
  secreto: string,
  cookie: string | undefined,
  parametros: URLSearchParams,
  fetcher: Fetch = fetch,
  gmailPara: (accessToken: string) => Gmail = (token) => gmailCon(token, fetcher),
): Promise<ResultadoDeConexion> => {
  const ida = await abrir(cookie, secreto)
  if (ida === null) return { ok: false, motivo: 'VENCIDO' }
  if (parametros.get('state') !== ida.state) return { ok: false, motivo: 'VENCIDO' }
  if (parametros.get('error') !== null) return { ok: false, motivo: 'CANCELADO' }
  const code = parametros.get('code')
  if (code === null) return { ok: false, motivo: 'VENCIDO' }

  const userId = await usuarioDe(conexion, principal)
  if (userId === null || userId !== ida.userId) return { ok: false, motivo: 'VENCIDO' }

  const permiso = await canjearCodigo(config.google, code, ida.codeVerifier, fetcher)
  if (!GMAIL_SCOPES.every((s) => permiso.scopes.includes(s))) {
    await revocar(permiso.refreshToken, fetcher)
    return { ok: false, motivo: 'SIN_PERMISOS' }
  }
  const gmail = gmailPara(permiso.accessToken)
  const perfil = await gmail.perfil()
  const email = perfil.emailAddress.toLowerCase()
  if (email !== principal.email.toLowerCase()) {
    await revocar(permiso.refreshToken, fetcher)
    return { ok: false, motivo: 'OTRA_CUENTA' }
  }

  const etiqueta =
    (await gmail.etiquetas()).find((l) => l.name.toLowerCase() === ETIQUETA.toLowerCase()) ?? (await gmail.crearEtiqueta(ETIQUETA))

  // `last_sync_at` vuelve a nulo: la primera sincronización trae lo que ya estaba marcado.
  await conexion`
    insert into communication.mailbox (user_id, email_address, refresh_token, label_id, history_id, status, connected_at, last_sync_at, last_error, scopes)
    values (${userId}, ${email}, ${cifrar(permiso.refreshToken, config.tokenKey)}, ${etiqueta.id}, ${perfil.historyId}, 'ACTIVE', now(), null, null,
      ${[...permiso.scopes]}::text[])
    on conflict (user_id) do update set
      email_address = excluded.email_address, refresh_token = excluded.refresh_token, label_id = excluded.label_id,
      history_id = excluded.history_id, status = 'ACTIVE', connected_at = now(), last_sync_at = null, last_error = null,
      scopes = excluded.scopes`
  return { ok: true, email }
}

/** Revoca el permiso en Google y lo borra. Lo ya guardado queda en Broker OS. */
export const desconectar = async (
  conexion: Conexion,
  principal: Principal,
  config: CorreoConfig | null,
  fetcher: Fetch = fetch,
): Promise<void> => {
  const userId = await usuarioDe(conexion, principal)
  if (userId === null) return
  const [casilla] = await conexion<{ token: Uint8Array | null }[]>`
    select refresh_token as token from communication.mailbox where user_id = ${userId}`
  if (casilla === undefined) return
  if (casilla.token !== null && config !== null) {
    await revocar(descifrar(casilla.token, config.tokenKey), fetcher)
  }
  await conexion`
    update communication.mailbox set status = 'DISCONNECTED', refresh_token = null, last_error = null
    where user_id = ${userId}`
}

export interface MiCasilla {
  /** Si este entorno tiene el correo configurado. */
  readonly configurado: boolean
  readonly estado: 'SIN_CONECTAR' | 'ACTIVE' | 'RECONNECT' | 'DISCONNECTED'
  readonly email: string | null
  readonly ultimaSincronizacion: Date | null
  /** Falso si conectó antes de que Broker OS pusiera la etiqueta: tiene que reconectar una vez. */
  readonly puedeEtiquetar: boolean
  /** Falso si conectó sin el permiso de Drive: no puede adjuntar ni compartir la póliza (D-0092). */
  readonly usaDrive: boolean
  /** Falso si conectó sin el permiso de Calendar: no puede agendar tareas ni plazos. */
  readonly usaCalendar: boolean
}

/** La casilla de quien mira, como la ve `broker_app`: sin el permiso. */
export const miCasillaCon = (conexion: Conexion, principal: Principal, configurado: boolean): Promise<MiCasilla> =>
  conDatos(conexion, principal, async (tx) => {
    const [fila] = await tx<{ estado: MiCasilla['estado']; email: string; ultima: Date | null; scopes: string[] }[]>`
      select status as estado, email_address as email, last_sync_at as ultima, scopes
      from communication.mailbox where user_id = authz.usuario()`
    return fila === undefined
      ? { configurado, estado: 'SIN_CONECTAR', email: null, ultimaSincronizacion: null, puedeEtiquetar: false, usaDrive: false, usaCalendar: false }
      : {
          configurado,
          estado: fila.estado,
          email: fila.email,
          ultimaSincronizacion: fila.ultima,
          puedeEtiquetar: puedeEtiquetar(fila.scopes),
          usaDrive: usaDrive(fila.scopes),
          usaCalendar: usaCalendar(fila.scopes),
        }
  })
