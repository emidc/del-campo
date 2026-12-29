// Las entradas del correo (T-0073), escritas contra `Request`/`Response` estándar: los route
// handlers de la web son envoltorios de una línea. La configuración se lee del entorno en
// cada pedido.

import { sql as baseDeLaApp } from '../db.ts'
import { jobDenial } from '../comunicacion/entrada.ts'
import { enviosDePolizasCon, type DependenciasDeEnvio, type Envio, type MailAlCliente, type PedidoDeEnvio, type ResultadoDeEnvio } from '../envios/mail.ts'
import { enviarMailDePagoCon, prepararMailDePagoCon } from '../envios/pago.ts'
import { enviarMailDeRenovacionCon, prepararMailDeRenovacionCon } from '../envios/renovacion.ts'
import type { Momento } from '../envios/mail.ts'
import { enviarMailDeMomentoCon, prepararMailDeMomentoCon } from '../envios/momentos.ts'
import type { DestinatarioDeCaucion, MailAparteDeCaucion } from '../cauciones/proximo-paso.ts'
import type { MailDeEndoso } from '../endosos/proximo-paso.ts'
import {
  enviarMailDePasoDeCaucionCon,
  prepararMailDePasoDeCaucionCon,
  type MailDePasoDeCaucion,
  type PedidoDeMailDeCaucion,
  type ResultadoDeMailDeCaucion,
} from '../envios/paso-de-caucion.ts'
import {
  enviarMailDeEndosoCon,
  prepararMailDeEndosoCon,
  type MailDeEndosoPreparado,
  type PedidoDeMailDeEndoso,
  type ResultadoDeMailDeEndoso,
} from '../envios/paso-de-endoso.ts'
import {
  enviarMailDeSiniestroCon,
  prepararMailDeSiniestroCon,
  type MailDeSiniestro,
  type PedidoDeMailDeSiniestro,
  type ResultadoDeMailDeSiniestro,
} from '../envios/siniestro.ts'
import {
  enviarMailDeOportunidadCon,
  prepararMailDeOportunidadCon,
  type MailDeOportunidad,
  type PedidoDeMailDeOportunidad,
  type ResultadoDeMailDeOportunidad,
} from '../envios/comercial.ts'
import type { PlantillaComercial } from '../comercial/proximo-paso.ts'
import {
  enviarMailDePasoDeRenovacionCon,
  prepararMailDePasoDeRenovacionCon,
  prepararReclamoDePolizaCon,
  type MailDePasoDeRenovacion,
  type PedidoDeMailDeRenovacion,
  type ResultadoDeMailDeRenovacion,
} from '../envios/paso-de-renovacion.ts'
import type { DestinatarioDeRenovacion, MailAparteDeRenovacion } from '../renovaciones/proximo-paso.ts'
import type { DestinatarioDeSiniestro, MailAparte } from '../siniestros/proximo-paso.ts'
import type { Conexion } from '../comunicacion/persistence/database.ts'
import type { Principal } from '../session/admission.ts'
import { admissionConfig, sessionConfig } from '../session/config.ts'
import { admitRequest, readCookie } from '../session/guard.ts'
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
import { driveCon } from './drive.ts'
import { calendarCon } from './calendar.ts'
import {
  agendarCon,
  estadoEnCalendarCon,
  moverEnCalendarCon,
  quitarDeCalendarCon,
  type DependenciasDeAgenda,
  type EstadoEnCalendar,
  type PedidoDeAgenda,
  type QueSeAgenda,
  type ResultadoDeAgenda,
  type ResultadoDeQuitar,
} from '../agenda/agendar.ts'
import { buscarCorreosCon, vincularCorreoCon, type ResultadoDeBusqueda, type ResultadoDeVincular } from './buscador.ts'
import { sacarEtiquetasCon } from './etiqueta.ts'
import { correosRecientesCon, guardarRecienteCon, type Recientes, type ResultadoDeGuardar } from './recientes.ts'
import { SEGUNDOS_ENTRE_COPIAS, sincronizarTodas } from './sincronizar.ts'
import { quitarHiloCon, type ResultadoDeHilo } from './temas.ts'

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

const dependencias = (config: CorreoConfig, sql: Conexion): DependenciasDeEnvio => ({
  sql,
  clave: config.tokenKey,
  tokenDeAcceso: (permiso) => tokenDeAcceso(config.google, permiso),
  gmail: (token) => gmailCon(token),
  drive: (token) => driveCon(token),
})

const copiar = async (config: CorreoConfig, sql: Conexion, presupuesto: number) => {
  const resultados = await sincronizarTodas(dependencias(config, sql), Date.now() + presupuesto)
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

export const miCasilla = (principal: Principal, env: Env = process.env): Promise<MiCasilla> =>
  miCasillaCon(baseDeLaApp(), principal, configSegura(env) !== null)

export const desconectarCorreo = (principal: Principal, env: Env = process.env): Promise<void> =>
  desconectar(baseDeLaApp(), principal, configSegura(env))

/** «Mis correos recientes»: los últimos hilos del Gmail de quien mira, leídos en el momento. */
export const misCorreosRecientes = (principal: Principal, busqueda: string, env: Env = process.env): Promise<Recientes> => {
  const config = configSegura(env)
  if (config === null) return Promise.resolve({ estado: 'SIN_CONFIGURAR' })
  return correosRecientesCon(dependencias(config, baseDeLaApp()), principal, busqueda)
}

/** Guarda en Broker OS un hilo de «Mis correos recientes», como si tuviera la etiqueta. */
export const guardarCorreoReciente = (principal: Principal, gmailThreadId: string, env: Env = process.env): Promise<ResultadoDeGuardar> => {
  const config = configSegura(env)
  if (config === null) return Promise.resolve({ estado: 'SIN_CONFIGURAR' })
  return guardarRecienteCon(dependencias(config, baseDeLaApp()), principal, gmailThreadId)
}

/** El buscador del «+» de una gestión: lo guardado por el equipo y el Gmail de quien mira. */
export const buscarCorreosParaGestion = (
  principal: Principal,
  gestionId: string,
  busqueda: string,
  env: Env = process.env,
): Promise<ResultadoDeBusqueda> => {
  const config = configSegura(env)
  return buscarCorreosCon(baseDeLaApp(), config === null ? null : dependencias(config, baseDeLaApp()), principal, gestionId, busqueda)
}

/** Vincula el correo elegido al cliente y a la gestión; si salía de Gmail, antes lo guarda. */
export const vincularCorreoAGestion = (
  principal: Principal,
  gestionId: string,
  correo: { readonly origen: string; readonly id: string },
  env: Env = process.env,
): Promise<ResultadoDeVincular> => {
  const config = configSegura(env)
  return vincularCorreoCon(baseDeLaApp(), config === null ? null : dependencias(config, baseDeLaApp()), principal, gestionId, correo)
}

/**
 * «Quitar de Broker OS»: borra los correos del hilo y le saca la etiqueta en Gmail, en cada
 * casilla que lo marcó. Si Gmail falla, el hilo igual queda quitado.
 */
export const quitarHilo = async (
  principal: Principal,
  id: string,
  env: Env = process.env,
): Promise<{ readonly resultado: ResultadoDeHilo; readonly partyId: string | null }> => {
  const quitado = await quitarHiloCon(baseDeLaApp(), principal, id)
  const config = configSegura(env)
  if (quitado.resultado === 'guardado' && config !== null) {
    await sacarEtiquetasCon(dependencias(config, baseDeLaApp()), id).catch((error: unknown) => {
      console.error(`[correo] no se sacaron las etiquetas: ${error instanceof Error ? error.name : 'error'}`)
    })
  }
  return quitado
}

/** El mail de la póliza renovada, con el texto precargado, para revisarlo antes de enviar. */
export const prepararMailDeRenovacion = (principal: Principal, polizaId: string, env: Env = process.env): Promise<MailAlCliente> => {
  const config = configSegura(env)
  if (config === null) return Promise.resolve({ estado: 'SIN_CONFIGURAR' })
  return prepararMailDeRenovacionCon(dependencias(config, baseDeLaApp()), principal, polizaId)
}

/** El saludo de cumpleaños o la bienvenida por mail, desde Marketing. */
export const prepararMailDeMomento = (principal: Principal, polizaId: string, momento: Momento, env: Env = process.env): Promise<MailAlCliente> => {
  const config = configSegura(env)
  if (config === null) return Promise.resolve({ estado: 'SIN_CONFIGURAR' })
  return prepararMailDeMomentoCon(dependencias(config, baseDeLaApp()), principal, polizaId, momento)
}

export const enviarMailDeMomento = (principal: Principal, pedido: PedidoDeEnvio, momento: Momento, env: Env = process.env): Promise<ResultadoDeEnvio> => {
  const config = configSegura(env)
  if (config === null) return Promise.resolve({ estado: 'SIN_CONFIGURAR' })
  return enviarMailDeMomentoCon(dependencias(config, baseDeLaApp()), principal, pedido, momento)
}

/** Lo que el envío por WhatsApp usa para compartir la póliza en Drive; `null` si el correo no está configurado. */
export const dependenciasDeDrive = (env: Env = process.env): DependenciasDeEnvio | null => {
  const config = configSegura(env)
  return config === null ? null : dependencias(config, baseDeLaApp())
}

/** Envía la póliza renovada desde el Gmail de quien está en sesión. */
export const enviarMailDeRenovacion = (principal: Principal, pedido: PedidoDeEnvio, env: Env = process.env): Promise<ResultadoDeEnvio> => {
  const config = configSegura(env)
  if (config === null) return Promise.resolve({ estado: 'SIN_CONFIGURAR' })
  return enviarMailDeRenovacionCon(dependencias(config, baseDeLaApp()), principal, pedido)
}

const dependenciasDeAgenda = (config: CorreoConfig): DependenciasDeAgenda => ({
  sql: baseDeLaApp(),
  clave: config.tokenKey,
  tokenDeAcceso: (permiso) => tokenDeAcceso(config.google, permiso),
  calendar: (token) => calendarCon(token),
  baseUrl: config.google.baseUrl,
})

/** Agenda una tarea o el plazo de un siniestro en el Calendar de quien está en sesión. */
export const agendarEnCalendar = (principal: Principal, pedido: PedidoDeAgenda, env: Env = process.env): Promise<ResultadoDeAgenda> => {
  const config = configSegura(env)
  if (config === null) return Promise.resolve({ estado: 'SIN_CONFIGURAR' })
  return agendarCon(dependenciasDeAgenda(config), principal, pedido)
}

/** Si la tarea o el plazo ya está en el Calendar de quien está en sesión. */
export const estadoEnCalendar = (principal: Principal, que: QueSeAgenda, id: string, env: Env = process.env): Promise<EstadoEnCalendar> => {
  const config = configSegura(env)
  if (config === null) return Promise.resolve({ estado: 'SIN_AGENDAR' })
  return estadoEnCalendarCon(dependenciasDeAgenda(config), principal, que, id)
}

/** Corre el evento de una tarea cuando cambia su vencimiento, si estaba agendada para ese día. */
export const moverEnCalendar = (principal: Principal, id: string, antes: string, ahora: string, env: Env = process.env): Promise<boolean> => {
  const config = configSegura(env)
  return config === null ? Promise.resolve(false) : moverEnCalendarCon(dependenciasDeAgenda(config), principal, id, antes, ahora)
}

/** Borra la tarea o el plazo del Calendar de quien está en sesión. */
export const quitarDeCalendar = (principal: Principal, que: QueSeAgenda, id: string, env: Env = process.env): Promise<ResultadoDeQuitar> => {
  const config = configSegura(env)
  if (config === null) return Promise.resolve({ estado: 'SIN_CONFIGURAR' })
  return quitarDeCalendarCon(dependenciasDeAgenda(config), principal, que, id)
}

/** El recordatorio de una cuota, con el texto precargado, para revisarlo antes de enviar. */
export const prepararMailDePago = (principal: Principal, polizaId: string, cuota: number, env: Env = process.env): Promise<MailAlCliente> => {
  const config = configSegura(env)
  if (config === null) return Promise.resolve({ estado: 'SIN_CONFIGURAR' })
  return prepararMailDePagoCon(dependencias(config, baseDeLaApp()), principal, polizaId, cuota)
}

/** Envía el recordatorio de una cuota desde el Gmail de quien está en sesión. */
export const enviarMailDePago = (
  principal: Principal,
  pedido: PedidoDeEnvio & { readonly cuota: number },
  env: Env = process.env,
): Promise<ResultadoDeEnvio> => {
  const config = configSegura(env)
  if (config === null) return Promise.resolve({ estado: 'SIN_CONFIGURAR' })
  return enviarMailDePagoCon(dependencias(config, baseDeLaApp()), principal, pedido)
}

/** Lo que se le envió al cliente de cada póliza, para el ícono de la fila. */
export const enviosDePolizas = (principal: Principal, polizas: readonly string[]): Promise<ReadonlyMap<string, readonly Envio[]>> =>
  enviosDePolizasCon(baseDeLaApp(), principal, polizas)

/** El mail del próximo paso de un siniestro, con el texto precargado, para revisarlo antes de enviar. */
export const prepararMailDeSiniestro = (
  principal: Principal,
  siniestroId: string,
  para: DestinatarioDeSiniestro | null,
  aparte: MailAparte | null = null,
  env: Env = process.env,
): Promise<MailDeSiniestro> => {
  const config = configSegura(env)
  if (config === null) return Promise.resolve({ estado: 'SIN_CONFIGURAR' })
  return prepararMailDeSiniestroCon(dependencias(config, baseDeLaApp()), principal, siniestroId, para, aparte)
}

/** Envía el mail de un siniestro desde el Gmail de quien está en sesión. */
export const enviarMailDeSiniestro = (
  principal: Principal,
  pedido: PedidoDeMailDeSiniestro,
  env: Env = process.env,
): Promise<ResultadoDeMailDeSiniestro> => {
  const config = configSegura(env)
  if (config === null) return Promise.resolve({ estado: 'SIN_CONFIGURAR' })
  return enviarMailDeSiniestroCon(dependencias(config, baseDeLaApp()), principal, pedido)
}

/** El mail de una oportunidad comercial: el del próximo paso o el de la plantilla elegida. */
export const prepararMailDeOportunidad = (
  principal: Principal,
  oportunidadId: string,
  plantilla: PlantillaComercial | null,
  env: Env = process.env,
): Promise<MailDeOportunidad> => {
  const config = configSegura(env)
  if (config === null) return Promise.resolve({ estado: 'SIN_CONFIGURAR' })
  return prepararMailDeOportunidadCon(dependencias(config, baseDeLaApp()), principal, oportunidadId, plantilla)
}

/** Envía el mail de una oportunidad desde el Gmail de quien está en sesión. */
export const enviarMailDeOportunidad = (
  principal: Principal,
  pedido: PedidoDeMailDeOportunidad,
  env: Env = process.env,
): Promise<ResultadoDeMailDeOportunidad> => {
  const config = configSegura(env)
  if (config === null) return Promise.resolve({ estado: 'SIN_CONFIGURAR' })
  return enviarMailDeOportunidadCon(dependencias(config, baseDeLaApp()), principal, pedido)
}

/** El mail del próximo paso de una renovación, con el texto precargado, para revisarlo antes de enviar. */
export const prepararMailDePasoDeRenovacion = (
  principal: Principal,
  gestionId: string,
  para: DestinatarioDeRenovacion | null,
  aparte: MailAparteDeRenovacion | null = null,
  env: Env = process.env,
): Promise<MailDePasoDeRenovacion> => {
  const config = configSegura(env)
  if (config === null) return Promise.resolve({ estado: 'SIN_CONFIGURAR' })
  return prepararMailDePasoDeRenovacionCon(dependencias(config, baseDeLaApp()), principal, gestionId, para, aparte)
}

/** El reclamo a la compañía por la póliza nueva, con lo que se tildó en el control. */
export const prepararReclamoDePoliza = (
  principal: Principal,
  gestionId: string,
  claves: readonly string[],
  env: Env = process.env,
): Promise<MailDePasoDeRenovacion> => {
  const config = configSegura(env)
  if (config === null) return Promise.resolve({ estado: 'SIN_CONFIGURAR' })
  return prepararReclamoDePolizaCon(dependencias(config, baseDeLaApp()), principal, gestionId, claves)
}

/** El mail del próximo paso de una caución, con el texto precargado, para revisarlo antes de enviar. */
export const prepararMailDePasoDeCaucion = (
  principal: Principal,
  gestionId: string,
  para: DestinatarioDeCaucion | null,
  aparte: MailAparteDeCaucion | null = null,
  env: Env = process.env,
): Promise<MailDePasoDeCaucion> => {
  const config = configSegura(env)
  if (config === null) return Promise.resolve({ estado: 'SIN_CONFIGURAR' })
  return prepararMailDePasoDeCaucionCon(dependencias(config, baseDeLaApp()), principal, gestionId, para, aparte)
}

/** Envía el mail de una caución desde el Gmail de quien está en sesión. */
export const enviarMailDePasoDeCaucion = (
  principal: Principal,
  pedido: PedidoDeMailDeCaucion,
  env: Env = process.env,
): Promise<ResultadoDeMailDeCaucion> => {
  const config = configSegura(env)
  if (config === null) return Promise.resolve({ estado: 'SIN_CONFIGURAR' })
  return enviarMailDePasoDeCaucionCon(dependencias(config, baseDeLaApp()), principal, pedido)
}

/** Un mail de un endoso, con el texto precargado, para revisarlo antes de enviar. */
export const prepararMailDeEndoso = (principal: Principal, gestionId: string, mail: MailDeEndoso, env: Env = process.env): Promise<MailDeEndosoPreparado> => {
  const config = configSegura(env)
  if (config === null) return Promise.resolve({ estado: 'SIN_CONFIGURAR' })
  return prepararMailDeEndosoCon(dependencias(config, baseDeLaApp()), principal, gestionId, mail)
}

/** Envía el mail de un endoso desde el Gmail de quien está en sesión. */
export const enviarMailDeEndoso = (principal: Principal, pedido: PedidoDeMailDeEndoso, env: Env = process.env): Promise<ResultadoDeMailDeEndoso> => {
  const config = configSegura(env)
  if (config === null) return Promise.resolve({ estado: 'SIN_CONFIGURAR' })
  return enviarMailDeEndosoCon(dependencias(config, baseDeLaApp()), principal, pedido)
}

/** Envía el mail de una renovación desde el Gmail de quien está en sesión. */
export const enviarMailDePasoDeRenovacion = (
  principal: Principal,
  pedido: PedidoDeMailDeRenovacion,
  env: Env = process.env,
): Promise<ResultadoDeMailDeRenovacion> => {
  const config = configSegura(env)
  if (config === null) return Promise.resolve({ estado: 'SIN_CONFIGURAR' })
  return enviarMailDePasoDeRenovacionCon(dependencias(config, baseDeLaApp()), principal, pedido)
}
