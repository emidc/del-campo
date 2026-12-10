// Las entradas del correo (T-0073), escritas contra `Request`/`Response` estándar: los route
// handlers de la web son envoltorios de una línea. La configuración se lee del entorno en
// cada pedido.

import { conDatos } from '../acceso/datos.ts'
import { sql as baseDeLaApp } from '../db.ts'
import { esUuid } from '../polizas/edicion.ts'
import { jobDenial } from '../comunicacion/entrada.ts'
import type { Conexion } from '../comunicacion/persistence/database.ts'
import type { Principal } from '../session/admission.ts'
import { admissionConfig, sessionConfig } from '../session/config.ts'
import { admitRequest, readCookie } from '../session/guard.ts'
import { almacenSupabase } from './almacen.ts'
import { correoConfig, type CorreoConfig, type Env } from './config.ts'
import {
  CORREO_COOKIE,
  CORREO_COOKIE_TTL_SECONDS,
  completarConexion,
  desconectar,
  iniciarConexion,
  miCasillaCon,
  type MiCasilla,
} from './conexion.ts'
import { gmailCon, tokenDeAcceso } from './gmail.ts'
import { SEGUNDOS_ENTRE_COPIAS, sincronizarTodas } from './sincronizar.ts'

/** Ruta de la cookie del ida y vuelta: sólo la ven las dos rutas de la conexión. */
const RUTA_COOKIE = '/api/correo/google'
/** La corrida diaria no empieza otra casilla pasado este tiempo. */
const PRESUPUESTO_MS = 45_000
/** Al abrir Broker OS, la copia corre después de mostrar la página y se corta antes. */
const PRESUPUESTO_AL_USAR_MS = 20_000

/** Sin configuración válida, `null`: la página muestra el correo como no disponible. */
const configSegura = (env: Env): CorreoConfig | null => {
  try {
    return correoConfig(env)
  } catch {
    return null
  }
}

const redirigir = (destino: string, cookie?: string): Response =>
  new Response(null, { status: 302, headers: { location: destino, ...(cookie === undefined ? {} : { 'set-cookie': cookie }) } })

const cookie = (valor: string, maxAge: number, segura: boolean): string =>
  `${CORREO_COOKIE}=${valor}; Path=${RUTA_COOKIE}; Max-Age=${String(maxAge)}; HttpOnly; SameSite=Lax${segura ? '; Secure' : ''}`

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })

const principalDe = async (request: Request): Promise<Principal | null> => {
  const resultado = await admitRequest(request, { admission: admissionConfig(), session: sessionConfig() })
  return resultado.admitted ? resultado.principal : null
}

/** «Conectar mi Gmail»: lleva a Google con la cuenta de quien está en sesión. */
export const conectarCorreo = async (request: Request, env: Env = process.env, conexion: () => Conexion = baseDeLaApp): Promise<Response> => {
  const config = configSegura(env)
  if (config === null) return redirigir('/comunicacion?correo=sin-configurar')
  const principal = await principalDe(request)
  if (principal === null) return redirigir(`${config.google.baseUrl}/login`)
  const session = sessionConfig()
  const inicio = await iniciarConexion(conexion(), principal, config, session.secret)
  if (inicio === null) return redirigir(`${config.google.baseUrl}/login`)
  return redirigir(inicio.url, cookie(inicio.cookie, CORREO_COOKIE_TTL_SECONDS, session.secureCookies))
}

/** La vuelta de Google. Cualquier falla se muestra en Comunicación, sin detalles. */
export const volverDeGoogle = async (request: Request, env: Env = process.env, conexion: () => Conexion = baseDeLaApp): Promise<Response> => {
  const config = configSegura(env)
  if (config === null) return redirigir('/comunicacion?correo=sin-configurar')
  const principal = await principalDe(request)
  if (principal === null) return redirigir(`${config.google.baseUrl}/login`)
  const session = sessionConfig()
  let destino: string
  try {
    const resultado = await completarConexion(
      conexion(),
      principal,
      config,
      session.secret,
      readCookie(request.headers.get('cookie'), CORREO_COOKIE),
      new URL(request.url).searchParams,
    )
    destino = resultado.ok ? 'conectado' : resultado.motivo.toLowerCase().replace('_', '-')
  } catch (error) {
    console.error(`[correo] conexión fallida: ${error instanceof Error ? error.name : 'error'}`)
    destino = 'fallo'
  }
  return redirigir(`${config.google.baseUrl}/comunicacion?correo=${destino}`, cookie('', 0, session.secureCookies))
}

const copiar = async (config: CorreoConfig, sql: Conexion, presupuesto: number) => {
  const resultados = await sincronizarTodas(
    {
      sql,
      clave: config.tokenKey,
      almacen: almacenSupabase(config.storage),
      tokenDeAcceso: (permiso) => tokenDeAcceso(config.google, permiso),
      gmail: (token) => gmailCon(token),
    },
    Date.now() + presupuesto,
  )
  const resumen = {
    casillas: resultados.length,
    hilos: resultados.reduce((n, r) => n + (r.estado === 'ok' ? r.hilos : 0), 0),
    correos: resultados.reduce((n, r) => n + (r.estado === 'ok' ? r.correos : 0), 0),
    reconectar: resultados.filter((r) => r.estado === 'reconectar').length,
    errores: resultados.filter((r) => r.estado === 'error').length,
  }
  // Sólo cantidades: nunca direcciones ni contenido.
  if (resumen.casillas > 0) console.info(`[correo] ${JSON.stringify(resumen)}`)
  return resumen
}

/**
 * La corrida diaria, por si nadie abrió Broker OS. Fuera de la sesión del equipo: exige
 * `CRON_SECRET`.
 */
export const tareaDeCorreo = async (request: Request, env: Env = process.env, conexion: () => Conexion = baseDeLaApp): Promise<Response> => {
  const denegado = jobDenial(request, env)
  if (denegado !== null) return denegado
  const config = correoConfig(env)
  if (config === null) return json({ error: 'el correo no está configurado' }, 503)
  return json(await copiar(config, conexion(), PRESUPUESTO_MS))
}

/** En esta instancia, cuándo se intentó la última copia al abrir Broker OS. */
let ultimoIntento = 0

/**
 * La copia habitual: cada vez que alguien del equipo abre una pantalla, después de
 * mostrarla. Cada casilla se copia como mucho una vez por minuto (`reclamarCasillas`), y
 * esta instancia ni consulta la base si lo intentó hace menos de un minuto. Nunca lanza:
 * una falla no puede romper la pantalla de nadie.
 */
export const copiarCorreoAlUsar = async (env: Env = process.env, conexion: () => Conexion = baseDeLaApp): Promise<void> => {
  const ahora = Date.now()
  if (ahora - ultimoIntento < SEGUNDOS_ENTRE_COPIAS * 1000) return
  ultimoIntento = ahora
  const config = configSegura(env)
  if (config === null) return
  try {
    await copiar(config, conexion(), PRESUPUESTO_AL_USAR_MS)
  } catch (error) {
    console.error(`[correo] copia fallida: ${error instanceof Error ? error.name : 'error'}`)
  }
}

/** Cuánto vale el enlace a un adjunto: lo justo para que empiece la descarga. */
const SEGUNDOS_DEL_ENLACE = 60

/**
 * La descarga de un adjunto: comprueba la sesión, deja que la base decida si quien pide es
 * del equipo y redirige a un enlace firmado de Storage que vence en un minuto.
 */
export const descargarAdjunto = async (
  request: Request,
  id: string,
  env: Env = process.env,
  conexion: () => Conexion = baseDeLaApp,
): Promise<Response> => {
  const config = configSegura(env)
  if (config === null) return new Response('El correo no está configurado.', { status: 404 })
  const principal = await principalDe(request)
  if (principal === null) return redirigir(`${config.google.baseUrl}/login`)
  if (!esUuid(id)) return new Response('No existe ese adjunto.', { status: 404 })
  const [adjunto] = await conDatos(
    conexion(),
    principal,
    (tx) => tx<{ clave: string; nombre: string }[]>`
      select storage_key as clave, filename as nombre from communication.email_attachment where id = ${id}`,
  )
  if (adjunto === undefined) return new Response('No existe ese adjunto.', { status: 404 })
  const enlace = await almacenSupabase(config.storage).enlace(adjunto.clave, adjunto.nombre, SEGUNDOS_DEL_ENLACE)
  return new Response(null, { status: 302, headers: { location: enlace, 'cache-control': 'no-store' } })
}

export const miCasilla = (principal: Principal, env: Env = process.env): Promise<MiCasilla> =>
  miCasillaCon(baseDeLaApp(), principal, configSegura(env) !== null)

export const desconectarCorreo = (principal: Principal, env: Env = process.env): Promise<void> =>
  desconectar(baseDeLaApp(), principal, configSegura(env))
