// Los mails de una oportunidad comercial: al cliente o a una compañía. Salen del Gmail de quien
// está en sesión, con un texto que la persona revisa antes de enviar, y quedan como hilo de la
// gestión, igual que en Siniestros. El envío se anota en la historia y fija el próximo contacto.

import type { OpportunityDetail } from '@del-campo/db'
import { getOpportunity, getOwnProfile, listInsurerMails, recordCommercialMessage } from '@del-campo/db'

import { conDatos } from '../acceso/datos.ts'
import {
  PLANTILLAS_COMERCIALES,
  SIN_COMPLETAR,
  mailComercial,
  pasoSugerido,
  plantillaComercial,
  proximoContactoTras,
  sumarDias,
  type PlantillaComercial,
} from '../comercial/proximo-paso.ts'
import type { Conexion } from '../comunicacion/persistence/database.ts'
import { esDireccion } from '../correo/redactar.ts'
import { esUuid } from '../polizas/edicion.ts'
import type { Principal } from '../session/admission.ts'
import { cierreDe, enviarDesdeGestion, remitentesPropios, revisarTexto, type TextoDeMail } from './gestion.ts'
import { motivoDe, type DependenciasDeEnvio, type Remitente } from './mail.ts'

/** En el modal se elige una plantilla; cada una ya sabe a quién va. */
export interface OpcionDePlantilla {
  readonly destinatario: PlantillaComercial
  readonly etiqueta: string
  readonly nombre: string | null
  readonly mails: readonly string[]
  readonly sugeridos: readonly { readonly mail: string; readonly nombre: string }[]
}

export type MailDeOportunidad =
  | { readonly estado: 'SIN_CONFIGURAR' | 'SIN_CONECTAR' | 'RECONECTAR' | 'INEXISTENTE' | 'CERRADO' | 'NO_CORRESPONDE' }
  | {
      readonly estado: 'LISTO'
      readonly paso: {
        readonly que: string
        readonly para: PlantillaComercial | null
        readonly requisito: { readonly id: string; readonly nombre: string } | null
        readonly cumpleAlEnviar: 'SI' | 'A_CONFIRMAR' | 'NO'
      }
      readonly para: PlantillaComercial
      readonly opciones: readonly OpcionDePlantilla[]
      readonly de: readonly Remitente[]
      readonly asunto: string
      readonly cuerpo: string
      readonly seguimiento: { readonly proximoContacto: string; readonly desde: string; readonly validez: string | null }
    }

export interface PedidoDeMailDeOportunidad extends TextoDeMail {
  readonly oportunidadId: string
  readonly plantilla: PlantillaComercial
  readonly cumplir?: string | null
  readonly proximoContacto: string
  /** Sólo al enviar la propuesta. */
  readonly validez: string | null
}

export type ResultadoDeMailDeOportunidad =
  | { readonly estado: 'ENVIADO'; readonly hiloId: string | null; readonly sinRegistrar: readonly ('CORREO' | 'SEGUIMIENTO')[] }
  | {
      readonly estado: 'SIN_CONFIGURAR' | 'SIN_CONECTAR' | 'RECONECTAR' | 'INEXISTENTE' | 'CERRADO' | 'DESTINATARIO' | 'TEXTO' | 'ERROR' | 'INCIERTO' | 'REMITENTE' | 'ADJUNTOS'
    }

interface Leido {
  readonly userId: string
  readonly oportunidad: OpportunityDetail
  readonly mailsDelCliente: readonly string[]
  readonly mailsDeCompanias: readonly { readonly mail: string; readonly nombre: string }[]
  readonly perfil: Awaited<ReturnType<typeof getOwnProfile>>
}

const leer = (conexion: Conexion, principal: Principal, id: string): Promise<Leido | null> =>
  conDatos(conexion, principal, async (tx) => {
    const [yo] = await tx<{ id: string | null; equipo: boolean }[]>`select authz.usuario() as id, authz.es_admin() as equipo`
    const userId = yo?.equipo === true ? yo.id : null
    if (userId === null) return null
    const oportunidad = await getOpportunity(tx, id)
    if (oportunidad === null) return null
    const mails = await tx<{ direccion: string }[]>`
      select direccion from (
        select distinct on (lower(btrim(value))) lower(btrim(value)) as direccion, is_primary, created_at
        from public.contact_point
        where party_id = ${oportunidad.partyId} and channel = 'EMAIL' and status = 'ACTIVE'
          and (valid_to is null or valid_to > now())
        order by lower(btrim(value)), is_primary desc, created_at
      ) m
      order by is_primary desc, created_at, direccion`
    return {
      userId,
      oportunidad,
      mailsDelCliente: mails.map((m) => m.direccion).filter(esDireccion),
      mailsDeCompanias: await listInsurerMails(tx),
      perfil: await getOwnProfile(tx),
    }
  })

const hoyEnMendoza = (): string => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Mendoza' })

export const prepararMailDeOportunidadCon = async (
  deps: DependenciasDeEnvio,
  principal: Principal,
  oportunidadId: string,
  plantilla: PlantillaComercial | null,
  hoy: string = hoyEnMendoza(),
): Promise<MailDeOportunidad> => {
  if (!esUuid(oportunidadId)) return { estado: 'INEXISTENTE' }
  const leido = await leer(deps.sql, principal, oportunidadId)
  if (leido === null) return { estado: 'INEXISTENTE' }
  const { oportunidad } = leido
  if (oportunidad.closedOn !== null) return { estado: 'CERRADO' }
  const sugerido = pasoSugerido(oportunidad, hoy)
  const elegida = plantilla ?? sugerido.plantilla
  if (elegida === null) return { estado: 'NO_CORRESPONDE' }
  const propios = await remitentesPropios(deps, leido.userId)
  if (propios.estado !== null) return propios

  const p = plantillaComercial(elegida)
  const requisito = oportunidad.requirements.find((r) => r.name === p.cumple && !r.done)
  const texto = mailComercial(oportunidad, elegida, cierreDe(propios.de, leido.perfil))
  return {
    estado: 'LISTO',
    paso: {
      que: elegida === sugerido.plantilla ? sugerido.que : p.nombre,
      para: sugerido.plantilla,
      requisito: requisito === undefined ? null : { id: requisito.id, nombre: requisito.name },
      cumpleAlEnviar: requisito === undefined ? 'NO' : p.aConfirmar === true ? 'A_CONFIRMAR' : 'SI',
    },
    para: elegida,
    opciones: PLANTILLAS_COMERCIALES.map((clave) => {
      const { nombre, para } = plantillaComercial(clave)
      return {
        destinatario: clave,
        etiqueta: nombre,
        nombre: null,
        mails: para === 'CLIENTE' ? leido.mailsDelCliente : [],
        sugeridos: para === 'CLIENTE' ? [] : leido.mailsDeCompanias,
      }
    }),
    de: propios.de,
    asunto: texto.asunto,
    cuerpo: texto.cuerpo,
    seguimiento: {
      proximoContacto: proximoContactoTras(oportunidad, elegida, hoy),
      desde: sumarDias(hoy, 1),
      validez: elegida === 'PROPUESTA' ? (oportunidad.proposalValidUntil ?? '') : null,
    },
  }
}

const ASUNTO_DE: Partial<Record<PlantillaComercial, 'PEDIDO_DE_DATOS' | 'PROPUESTA' | 'SEGUIMIENTO' | 'ACEPTACION'>> = {
  PEDIR_DATOS: 'PEDIDO_DE_DATOS',
  RECORDAR_DATOS: 'PEDIDO_DE_DATOS',
  PROPUESTA: 'PROPUESTA',
  SEGUIMIENTO_1: 'SEGUIMIENTO',
  SEGUIMIENTO_2: 'SEGUIMIENTO',
  SEGUIMIENTO_3: 'SEGUIMIENTO',
  ACEPTACION: 'ACEPTACION',
}

export const enviarMailDeOportunidadCon = async (
  deps: DependenciasDeEnvio,
  principal: Principal,
  pedido: PedidoDeMailDeOportunidad,
  hoy: string = hoyEnMendoza(),
): Promise<ResultadoDeMailDeOportunidad> => {
  if (!esUuid(pedido.oportunidadId)) return { estado: 'INEXISTENTE' }
  const texto = revisarTexto(pedido)
  if ('estado' in texto) return texto
  if (SIN_COMPLETAR.test(texto.cuerpo) || SIN_COMPLETAR.test(texto.asunto)) return { estado: 'TEXTO' }
  const leido = await leer(deps.sql, principal, pedido.oportunidadId)
  if (leido === null) return { estado: 'INEXISTENTE' }
  const { oportunidad } = leido
  if (oportunidad.closedOn !== null) return { estado: 'CERRADO' }

  const enviado = await enviarDesdeGestion(deps, leido, { id: oportunidad.id, clienteId: oportunidad.partyId }, texto)
  if (enviado.estado !== 'ENVIADO') return enviado
  const { hiloId } = enviado
  const esElRequisito = oportunidad.requirements.some((r) => r.id === pedido.cumplir && r.name === plantillaComercial(pedido.plantilla).cumple)
  const anotado = await conDatos(deps.sql, principal, (tx) =>
    recordCommercialMessage(tx, oportunidad.id, {
      channel: 'MAIL',
      body: `Envió «${texto.asunto}»`,
      nextContactOn: pedido.proximoContacto,
      about: ASUNTO_DE[pedido.plantilla] ?? 'OTRO',
      proposalValidUntil: pedido.validez,
      requirement: esElRequisito ? (pedido.cumplir ?? null) : null,
      today: hoy,
    }),
  ).then(
    () => true,
    (error: unknown) => {
      console.error(`[envios] el mail comercial salió pero no se anotó: ${motivoDe(error)}`)
      return false
    },
  )
  return { estado: 'ENVIADO', hiloId, sinRegistrar: [...(hiloId === null ? (['CORREO'] as const) : []), ...(anotado ? [] : (['SEGUIMIENTO'] as const))] }
}
