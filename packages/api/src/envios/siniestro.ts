// El mail del próximo paso de un siniestro (pedido de Emiliano, 24/12/2026): al asegurado, al
// gestor que asignó la compañía o al liquidador. Sale del Gmail de quien está en sesión, con
// un texto que la persona revisa y corrige antes de enviar. El mail enviado queda como hilo
// del siniestro, en la ficha del cliente, y en la actividad del siniestro.

import type { ClaimContact, ClaimDetail } from '@del-campo/db'
import { getClaim, getOwnProfile, listClaimContacts, setClaimRequirementDone } from '@del-campo/db'

import { conDatos } from '../acceso/datos.ts'
import type { Conexion } from '../comunicacion/persistence/database.ts'
import { descifrar } from '../correo/cifrado.ts'
import { puedeEtiquetar } from '../correo/config.ts'
import { ErrorDeGoogle, PermisoRevocado, type Gmail } from '../correo/gmail.ts'
import { casillaDeUsuario, estadoDe } from '../correo/recientes.ts'
import { esDireccion, mensajeMime, type Adjunto } from '../correo/redactar.ts'
import { pedirReconexion } from '../correo/sincronizar.ts'
import { esUuid } from '../polizas/edicion.ts'
import type { Principal } from '../session/admission.ts'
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
import {
  DESTINATARIOS_DE_SINIESTRO,
  NOMBRES_DE_DESTINATARIO,
  mailDelPaso,
  proximoPaso,
  type DestinatarioDeSiniestro,
  type ProximoPaso,
} from '../siniestros/proximo-paso.ts'

/** Los interlocutores de cada destinatario: el gestor puede estar cargado como «Gestor» o como «Compañía». */
const ROLES: Readonly<Record<DestinatarioDeSiniestro, readonly ClaimContact['role'][]>> = {
  ASEGURADO: ['CLIENTE'],
  GESTOR: ['GESTOR', 'COMPANIA'],
  LIQUIDADOR: ['LIQUIDADOR'],
}

/** A quién se le puede escribir: sus mails y el nombre para el saludo. */
export interface OpcionDeDestinatario {
  readonly destinatario: DestinatarioDeSiniestro
  readonly etiqueta: string
  /** El nombre del interlocutor; del asegurado, el del cliente. */
  readonly nombre: string | null
  readonly mails: readonly string[]
}

export type MailDeSiniestro =
  | { readonly estado: 'SIN_CONFIGURAR' | 'SIN_CONECTAR' | 'RECONECTAR' | 'INEXISTENTE' | 'CERRADO' }
  | {
      readonly estado: 'LISTO'
      readonly siniestro: { readonly id: string; readonly clienteId: string }
      readonly paso: ProximoPaso
      readonly para: DestinatarioDeSiniestro
      readonly opciones: readonly OpcionDeDestinatario[]
      readonly de: readonly Remitente[]
      readonly asunto: string
      readonly cuerpo: string
    }

export interface PedidoDeMailDeSiniestro {
  readonly siniestroId: string
  readonly destinatario: DestinatarioDeSiniestro
  readonly para: readonly string[]
  readonly asunto: string
  readonly cuerpo: string
  readonly de?: string
  /** El texto se preparó para llevar abajo la firma de Gmail de esa dirección. */
  readonly conFirma?: boolean
  /** El requisito que el envío cumple, si quien envía dejó tildado «Marcar cumplido». */
  readonly cumplir?: string | null
  /** Los archivos que eligió quien envía. */
  readonly adjuntos?: readonly Adjunto[]
}

/** Lo que suman los adjuntos: Vercel no recibe pedidos de más de 4,5 MB. */
export const ADJUNTOS_DE_SINIESTRO_MAXIMO = 4 * 1024 * 1024

export type ResultadoDeMailDeSiniestro =
  | {
      readonly estado: 'ENVIADO'
      readonly hiloId: string | null
      /** Lo que no se pudo registrar aunque el mail salió: el correo en el siniestro, o la actividad con el requisito. */
      readonly sinRegistrar: readonly ('CORREO' | 'ACTIVIDAD')[]
    }
  | {
      readonly estado: 'SIN_CONFIGURAR' | 'SIN_CONECTAR' | 'RECONECTAR' | 'INEXISTENTE' | 'CERRADO' | 'DESTINATARIO' | 'TEXTO' | 'ERROR' | 'INCIERTO' | 'REMITENTE' | 'ADJUNTOS'
    }

interface Leido {
  readonly userId: string
  readonly siniestro: ClaimDetail
  readonly contactos: readonly ClaimContact[]
  /** Los mails del cliente del siniestro, el principal primero. */
  readonly mailsDelCliente: readonly string[]
  readonly perfil: Awaited<ReturnType<typeof getOwnProfile>>
}

const leer = (conexion: Conexion, principal: Principal, id: string): Promise<Leido | null> =>
  conDatos(conexion, principal, async (tx) => {
    const [yo] = await tx<{ id: string | null; equipo: boolean }[]>`select authz.usuario() as id, authz.es_admin() as equipo`
    const userId = yo?.equipo === true ? yo.id : null
    if (userId === null) return null
    const siniestro = await getClaim(tx, id)
    if (siniestro === null) return null
    const mails = await tx<{ direccion: string }[]>`
      select direccion from (
        select distinct on (lower(btrim(value))) lower(btrim(value)) as direccion, is_primary, created_at
        from public.contact_point
        where party_id = ${siniestro.partyId} and channel = 'EMAIL' and status = 'ACTIVE'
          and (valid_to is null or valid_to > now())
        order by lower(btrim(value)), is_primary desc, created_at
      ) m
      order by is_primary desc, created_at, direccion`
    return {
      userId,
      siniestro,
      contactos: await listClaimContacts(tx, id),
      mailsDelCliente: mails.map((m) => m.direccion),
      perfil: await getOwnProfile(tx),
    }
  })

/** Los mails de un interlocutor: los de su ficha y el que se escribió a mano en el contacto. */
const mailsDe = (k: ClaimContact): string[] => [...k.emails, ...(k.contact ?? '').split(/[\s·;,]+/)].map((m) => m.trim().toLowerCase()).filter(esDireccion)

const sinRepetir = (lista: readonly string[]): string[] => [...new Set(lista)]

/** Cada destinatario con sus mails; el asegurado, con los de su ficha y los de su interlocutor «Cliente». */
export const opcionesDe = (leido: Pick<Leido, 'siniestro' | 'contactos' | 'mailsDelCliente'>): OpcionDeDestinatario[] =>
  DESTINATARIOS_DE_SINIESTRO.map((destinatario) => {
    const contactos = leido.contactos.filter((k) => ROLES[destinatario].includes(k.role))
    const deContactos = contactos.flatMap(mailsDe)
    return {
      destinatario,
      etiqueta: NOMBRES_DE_DESTINATARIO[destinatario],
      nombre: destinatario === 'ASEGURADO' ? leido.siniestro.partyName : (contactos[0]?.name ?? null),
      mails: sinRepetir(destinatario === 'ASEGURADO' ? [...leido.mailsDelCliente.filter(esDireccion), ...deContactos] : deContactos),
    }
  })

const hoyEnMendoza = (): string => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Mendoza' })

/**
 * Lo que muestra el modal: el próximo paso, a quién se le puede escribir, las direcciones de
 * quien envía y el texto precargado. Con `para`, el texto es para ese destinatario.
 */
export const prepararMailDeSiniestroCon = async (
  deps: DependenciasDeEnvio,
  principal: Principal,
  siniestroId: string,
  para: DestinatarioDeSiniestro | null,
  hoy: string = hoyEnMendoza(),
): Promise<MailDeSiniestro> => {
  if (!esUuid(siniestroId)) return { estado: 'INEXISTENTE' }
  const leido = await leer(deps.sql, principal, siniestroId)
  if (leido === null) return { estado: 'INEXISTENTE' }
  const { siniestro } = leido
  const opciones = opcionesDe(leido)
  const paso = proximoPaso(siniestro, hoy, leido.contactos.some((k) => k.role === 'LIQUIDADOR'))
  if (paso === null) return { estado: 'CERRADO' }

  const casilla = await casillaDeUsuario(deps.sql, leido.userId)
  const estado = estadoDe(casilla)
  if (casilla === null || estado !== null) return { estado: estado ?? 'SIN_CONECTAR' }
  if (casilla.refreshToken === null || !puedeEtiquetar(casilla.scopes)) return { estado: 'RECONECTAR' }
  let de: readonly Remitente[] | null = null
  try {
    de = await remitentesDe(deps.gmail(await deps.tokenDeAcceso(descifrar(casilla.refreshToken, deps.clave))))
  } catch (error) {
    console.error(`[envios] no se pidió el token para los alias: ${motivoDe(error)}`)
  }
  if (de === null || de.length === 0) de = soloLaCasilla(casilla.emailAddress)

  const elegido = para ?? paso.para
  const opcion = opciones.find((o) => o.destinatario === elegido)
  // Con firma de Gmail, el texto termina en «Saludos,» y la firma va abajo.
  const conFirma = (de[0]?.firma ?? null) !== null
  const texto = mailDelPaso(siniestro, paso, elegido, {
    nombre: opcion?.nombre ?? null,
    cierre: conFirma ? [] : cierre(firmaDe(leido.perfil)),
  })
  return {
    estado: 'LISTO',
    siniestro: { id: siniestro.id, clienteId: siniestro.partyId },
    paso,
    para: elegido,
    opciones,
    de,
    asunto: texto.asunto,
    cuerpo: texto.cuerpo,
  }
}

const unaLinea = (texto: string, largo: number): string => {
  const t = texto.replace(/\s+/g, ' ').trim()
  return t.length <= largo ? t : `${t.slice(0, largo - 1)}…`
}

/**
 * Envía el mail desde el Gmail de quien está en sesión. Después, lo mejor posible: lo guarda
 * como hilo del siniestro, lo anota en la actividad, marca el último contacto de los
 * interlocutores a los que fue y, si se pidió, cumple el requisito.
 */
export const enviarMailDeSiniestroCon = async (
  deps: DependenciasDeEnvio,
  principal: Principal,
  pedido: PedidoDeMailDeSiniestro,
): Promise<ResultadoDeMailDeSiniestro> => {
  if (!esUuid(pedido.siniestroId)) return { estado: 'INEXISTENTE' }
  const asunto = pedido.asunto.trim()
  const cuerpo = pedido.cuerpo.replace(/\r\n/g, '\n').trim()
  if (asunto === '' || asunto.length > ASUNTO_MAXIMO || /[\r\n]/.test(asunto) || cuerpo === '' || cuerpo.length > CUERPO_MAXIMO)
    return { estado: 'TEXTO' }
  const para = destinatariosDe(pedido.para)
  if (para === null) return { estado: 'DESTINATARIO' }
  const adjuntos = pedido.adjuntos ?? []
  if (adjuntos.reduce((n, a) => n + a.contenido.length, 0) > ADJUNTOS_DE_SINIESTRO_MAXIMO) return { estado: 'ADJUNTOS' }

  const leido = await leer(deps.sql, principal, pedido.siniestroId)
  if (leido === null) return { estado: 'INEXISTENTE' }
  const { siniestro, perfil } = leido
  if (siniestro.status === 'CERRADA') return { estado: 'CERRADO' }

  const casilla = await casillaDeUsuario(deps.sql, leido.userId)
  const estado = estadoDe(casilla)
  if (casilla === null || estado !== null) return { estado: estado ?? 'SIN_CONECTAR' }
  const { refreshToken } = casilla
  if (refreshToken === null || !puedeEtiquetar(casilla.scopes)) return { estado: 'RECONECTAR' }

  const fallaDeGmail = async (error: unknown, enviando: boolean): Promise<ResultadoDeMailDeSiniestro> => {
    if (error instanceof PermisoRevocado) {
      await pedirReconexion(deps.sql, casilla.id)
      return { estado: 'RECONECTAR' }
    }
    console.error(`[envios] el mail del siniestro no salió o no se confirmó: ${motivoDe(error)}`)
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
  const elegido = pedido.de?.trim() ?? ''
  const remitente = elegido === '' ? remitentes[0] : remitentes.find((r) => mismaDireccion(r.direccion, elegido))
  if (remitente === undefined) return { estado: leidos === null ? 'ERROR' : 'REMITENTE' }

  const firma = pedido.conFirma === true ? remitente.firma : null
  const texto = pedido.conFirma === true && firma === null ? [cuerpo, ...cierre(firmaDe(perfil))].join('\n') : cuerpo
  const nombre = remitente.nombre || firmaDe(perfil) || 'Del Campo Broker'
  let raw: string
  try {
    raw = mensajeMime({ de: { nombre, direccion: remitente.direccion }, para, asunto, cuerpo: texto, firma, adjuntos })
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
  const hiloId = await guardarEnviado(deps, gmail, { ...casilla, refreshToken }, enviado.threadId, siniestro.partyId, siniestro.id).catch(
    (error: unknown) => {
      console.error(`[envios] el mail del siniestro salió pero no se guardó: ${motivoDe(error)}`)
      return null
    },
  )
  const contactos = leido.contactos.filter((k) => ROLES[pedido.destinatario].includes(k.role) && mailsDe(k).some((m) => para.includes(m)))
  const requisito = siniestro.case.requirements.find((r) => r.id === pedido.cumplir && r.doneAt === null)
  const anotado = await conDatos(deps.sql, principal, async (tx) => {
    await tx`
      insert into service_case_event (service_case_id, kind, body, author_user_id)
      values (${siniestro.id}, 'NOTA',
        ${`Mail a ${NOMBRES_DE_DESTINATARIO[pedido.destinatario].toLocaleLowerCase('es')} (${para.join(', ')}): «${unaLinea(asunto, 200)}»${adjuntos.length === 0 ? '' : ` · Adjuntos: ${adjuntos.map((a) => a.nombre).join(', ')}`}`},
        authz.usuario())`
    if (contactos.length > 0)
      await tx`
        update service_case_contact set last_contact_on = current_date, updated_at = now()
        where id = any(${contactos.map((k) => k.id)}::uuid[])`
    await tx`update service_case set updated_at = now() where id = ${siniestro.id}`
    if (requisito !== undefined) await setClaimRequirementDone(tx, requisito.id, true)
  }).then(
    () => true,
    (error: unknown) => {
      console.error(`[envios] el mail del siniestro salió pero no se anotó: ${motivoDe(error)}`)
      return false
    },
  )
  return { estado: 'ENVIADO', hiloId, sinRegistrar: [...(hiloId === null ? (['CORREO'] as const) : []), ...(anotado ? [] : (['ACTIVIDAD'] as const))] }
}
