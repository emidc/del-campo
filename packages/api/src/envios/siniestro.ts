// El mail del próximo paso de un siniestro (pedido de Emiliano, 24/12/2026): al asegurado, al
// gestor que asignó la compañía o al liquidador. Sale del Gmail de quien está en sesión, con
// un texto que la persona revisa y corrige antes de enviar. El mail enviado queda como hilo
// del siniestro y en la ficha del cliente, no como nota (Emiliano, 24/12/2026).

import type { ClaimContact, ClaimDetail } from '@del-campo/db'
import { getClaim, getOwnProfile, listClaimContacts, setClaimRequirementDone } from '@del-campo/db'

import { conDatos } from '../acceso/datos.ts'
import type { Conexion } from '../comunicacion/persistence/database.ts'
import { esDireccion } from '../correo/redactar.ts'
import { esUuid } from '../polizas/edicion.ts'
import type { Principal } from '../session/admission.ts'
import { cierreDe, enviarDesdeGestion, remitentesPropios, revisarTexto, type TextoDeMail } from './gestion.ts'
import { motivoDe, type DependenciasDeEnvio, type Remitente } from './mail.ts'
import {
  DESTINATARIOS_DE_SINIESTRO,
  NOMBRES_DE_DESTINATARIO,
  mailDelPaso,
  pasoAparte,
  proximoPaso,
  type DestinatarioDeSiniestro,
  type MailAparte,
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
  | { readonly estado: 'SIN_CONFIGURAR' | 'SIN_CONECTAR' | 'RECONECTAR' | 'INEXISTENTE' | 'CERRADO' | 'NO_CORRESPONDE' }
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

export interface PedidoDeMailDeSiniestro extends TextoDeMail {
  readonly siniestroId: string
  readonly destinatario: DestinatarioDeSiniestro
  /** El requisito que el envío cumple, si quien envía dejó tildado «Marcar cumplido». */
  readonly cumplir?: string | null
}

export type ResultadoDeMailDeSiniestro =
  | {
      readonly estado: 'ENVIADO'
      readonly hiloId: string | null
      /** Lo que no se pudo registrar aunque el mail salió: el correo en el siniestro, o el último contacto y el requisito. */
      readonly sinRegistrar: readonly ('CORREO' | 'SEGUIMIENTO')[]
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
 * quien envía y el texto precargado. Con `para`, el texto es para ese destinatario; con
 * `aparte`, es el de revisar la liquidación o reconsiderar el rechazo en vez del próximo paso.
 */
export const prepararMailDeSiniestroCon = async (
  deps: DependenciasDeEnvio,
  principal: Principal,
  siniestroId: string,
  para: DestinatarioDeSiniestro | null,
  aparte: MailAparte | null = null,
  hoy: string = hoyEnMendoza(),
): Promise<MailDeSiniestro> => {
  if (!esUuid(siniestroId)) return { estado: 'INEXISTENTE' }
  const leido = await leer(deps.sql, principal, siniestroId)
  if (leido === null) return { estado: 'INEXISTENTE' }
  const { siniestro } = leido
  const opciones = opcionesDe(leido)
  const liquidador = leido.contactos.some((k) => k.role === 'LIQUIDADOR')
  const paso = aparte === null ? proximoPaso(siniestro, hoy, liquidador) : pasoAparte(siniestro, aparte, liquidador)
  if (paso === null) return { estado: siniestro.status === 'CERRADA' ? 'CERRADO' : 'NO_CORRESPONDE' }

  const propios = await remitentesPropios(deps, leido.userId)
  if (propios.estado !== null) return propios
  const { de } = propios

  const elegido = para ?? paso.para
  const opcion = opciones.find((o) => o.destinatario === elegido)
  const texto = mailDelPaso(siniestro, paso, elegido, {
    nombre: opcion?.nombre ?? null,
    cierre: cierreDe(de, leido.perfil),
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

/**
 * Envía el mail desde el Gmail de quien está en sesión. Después, lo mejor posible: lo guarda
 * como hilo del siniestro, marca el último contacto de los
 * interlocutores a los que fue y, si se pidió, cumple el requisito.
 */
export const enviarMailDeSiniestroCon = async (
  deps: DependenciasDeEnvio,
  principal: Principal,
  pedido: PedidoDeMailDeSiniestro,
): Promise<ResultadoDeMailDeSiniestro> => {
  if (!esUuid(pedido.siniestroId)) return { estado: 'INEXISTENTE' }
  const texto = revisarTexto(pedido)
  if ('estado' in texto) return texto

  const leido = await leer(deps.sql, principal, pedido.siniestroId)
  if (leido === null) return { estado: 'INEXISTENTE' }
  const { siniestro } = leido
  if (siniestro.status === 'CERRADA') return { estado: 'CERRADO' }

  const enviado = await enviarDesdeGestion(deps, leido, { id: siniestro.id, clienteId: siniestro.partyId }, texto)
  if (enviado.estado !== 'ENVIADO') return enviado
  const { hiloId } = enviado
  const contactos = leido.contactos.filter((k) => ROLES[pedido.destinatario].includes(k.role) && mailsDe(k).some((m) => texto.para.includes(m)))
  const requisito = siniestro.case.requirements.find((r) => r.id === pedido.cumplir && r.doneAt === null)
  const anotado = await conDatos(deps.sql, principal, async (tx) => {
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
  return { estado: 'ENVIADO', hiloId, sinRegistrar: [...(hiloId === null ? (['CORREO'] as const) : []), ...(anotado ? [] : (['SEGUIMIENTO'] as const))] }
}
