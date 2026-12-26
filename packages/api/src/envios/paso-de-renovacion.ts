// El mail del próximo paso de una renovación: al cliente o a la compañía. Sale del Gmail de
// quien está en sesión, con un texto que la persona revisa antes de enviar, y queda como hilo
// de la gestión y en la ficha del cliente, igual que en Siniestros.

import { RENEWAL_CHECK_REQUIREMENT, getOwnProfile, getServiceCase, listInsurerHandlers, policiesToCheck, recordPolicyClaim, setRenewalRequirement } from '@del-campo/db'

import { conDatos } from '../acceso/datos.ts'
import type { Conexion } from '../comunicacion/persistence/database.ts'
import { esDireccion } from '../correo/redactar.ts'
import { esUuid } from '../polizas/edicion.ts'
import { compararPolizas, datosTildados, mailDeCorreccion, reclamoParaLaHistoria } from '../renovaciones/control.ts'
import {
  DESTINATARIOS_DE_RENOVACION,
  NOMBRES_DE_DESTINATARIO_DE_RENOVACION,
  mailDeRenovacion,
  pasoAparteDeRenovacion,
  proximoPasoDeRenovacion,
  type DestinatarioDeRenovacion,
  type MailAparteDeRenovacion,
  type PasoDeRenovacion,
  type RenovacionParaMail,
} from '../renovaciones/proximo-paso.ts'
import type { Principal } from '../session/admission.ts'
import { cierreDe, enviarDesdeGestion, remitentesPropios, revisarTexto, type TextoDeMail } from './gestion.ts'
import { motivoDe, type DependenciasDeEnvio, type Remitente } from './mail.ts'

export interface OpcionDeRenovacion {
  readonly destinatario: DestinatarioDeRenovacion
  readonly etiqueta: string
  readonly nombre: string | null
  /** Los que van puestos en «Para». */
  readonly mails: readonly string[]
  /** Los que se ofrecen al escribir: los gestores de la compañía llevan siniestros, así que no se ponen solos. */
  readonly sugeridos: readonly { readonly mail: string; readonly nombre: string }[]
}

export type MailDePasoDeRenovacion =
  | { readonly estado: 'SIN_CONFIGURAR' | 'SIN_CONECTAR' | 'RECONECTAR' | 'INEXISTENTE' | 'CERRADO' | 'NO_CORRESPONDE' }
  | {
      readonly estado: 'LISTO'
      readonly gestionId: string
      readonly paso: PasoDeRenovacion
      readonly para: DestinatarioDeRenovacion
      readonly opciones: readonly OpcionDeRenovacion[]
      readonly de: readonly Remitente[]
      readonly asunto: string
      readonly cuerpo: string
    }

export interface PedidoDeMailDeRenovacion extends TextoDeMail {
  readonly gestionId: string
  /** El requisito que el envío cumple, si quien envía dejó tildado «Marcar cumplido». */
  readonly cumplir?: string | null
  /** Lo que se le reclama a la compañía del control de la póliza nueva. */
  readonly reclamar?: readonly string[]
}

export type ResultadoDeMailDeRenovacion =
  | {
      readonly estado: 'ENVIADO'
      readonly hiloId: string | null
      /** Lo que no se pudo registrar aunque el mail salió. */
      readonly sinRegistrar: readonly ('CORREO' | 'SEGUIMIENTO')[]
    }
  | {
      readonly estado: 'SIN_CONFIGURAR' | 'SIN_CONECTAR' | 'RECONECTAR' | 'INEXISTENTE' | 'CERRADO' | 'DESTINATARIO' | 'TEXTO' | 'ERROR' | 'INCIERTO' | 'REMITENTE' | 'ADJUNTOS'
    }

interface Leido {
  readonly userId: string
  readonly clienteId: string
  readonly renovacion: RenovacionParaMail
  readonly opciones: readonly OpcionDeRenovacion[]
  readonly perfil: Awaited<ReturnType<typeof getOwnProfile>>
}

const leer = (conexion: Conexion, principal: Principal, id: string): Promise<Leido | null> =>
  conDatos(conexion, principal, async (tx) => {
    const [yo] = await tx<{ id: string | null; equipo: boolean }[]>`select authz.usuario() as id, authz.es_admin() as equipo`
    const userId = yo?.equipo === true ? yo.id : null
    if (userId === null) return null
    const gestion = await getServiceCase(tx, id)
    if (gestion?.kind !== 'RENOVACION') return null
    const mails = await tx<{ direccion: string }[]>`
      select direccion from (
        select distinct on (lower(btrim(value))) lower(btrim(value)) as direccion, is_primary, created_at
        from public.contact_point
        where party_id = ${gestion.partyId} and channel = 'EMAIL' and status = 'ACTIVE'
          and (valid_to is null or valid_to > now())
        order by lower(btrim(value)), is_primary desc, created_at
      ) m
      order by is_primary desc, created_at, direccion`
    const [persona] = await tx<{ pila: string | null }[]>`select first_name as pila from person_profile where party_id = ${gestion.partyId}`
    const [poliza] = await tx<{ numero: string; compania: string; compania_id: string; ramo: string | null; fin: string }[]>`
      select p.policy_number as numero, i.canonical_name as compania, i.organization_party_id as compania_id,
        nullif(btrim(v.product_reference), '') as ramo, to_char(v.term_end_date, 'YYYY-MM-DD') as fin
      from policy p
      join insurer i on i.id = p.insurer_id
      join policy_version v on v.policy_id = p.id
      where p.id = ${gestion.policyId}
      order by (v.effective_to is null) desc, v.version_number desc
      limit 1`
    const gestores = poliza === undefined ? [] : await listInsurerHandlers(tx, poliza.compania_id)
    const datos: Readonly<Record<DestinatarioDeRenovacion, Pick<OpcionDeRenovacion, 'nombre' | 'mails' | 'sugeridos'>>> = {
      CLIENTE: { nombre: gestion.partyName, mails: mails.map((m) => m.direccion).filter(esDireccion), sugeridos: [] },
      COMPANIA: {
        nombre: poliza?.compania ?? null,
        mails: [],
        sugeridos: gestores.flatMap((g) => (g.email === null ? [] : [{ mail: g.email, nombre: g.name }])),
      },
    }
    return {
      userId,
      clienteId: gestion.partyId,
      renovacion: {
        status: gestion.status,
        dueDate: gestion.dueDate,
        requirements: gestion.requirements,
        clienteNombre: gestion.partyName,
        clienteNombreDePila: persona?.pila ?? null,
        poliza: poliza === undefined ? null : { numero: poliza.numero, compania: poliza.compania, ramo: poliza.ramo, finDeVigencia: poliza.fin },
      },
      opciones: DESTINATARIOS_DE_RENOVACION.map((destinatario) => ({
        destinatario,
        etiqueta: NOMBRES_DE_DESTINATARIO_DE_RENOVACION[destinatario],
        ...datos[destinatario],
      })),
      perfil: await getOwnProfile(tx),
    }
  })

const hoyEnMendoza = (): string => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Mendoza' })

/** Lo que muestra el modal. Con `aparte`, el reclamo o la prórroga en vez del próximo paso. */
export const prepararMailDePasoDeRenovacionCon = async (
  deps: DependenciasDeEnvio,
  principal: Principal,
  gestionId: string,
  para: DestinatarioDeRenovacion | null,
  aparte: MailAparteDeRenovacion | null = null,
  hoy: string = hoyEnMendoza(),
): Promise<MailDePasoDeRenovacion> => {
  if (!esUuid(gestionId)) return { estado: 'INEXISTENTE' }
  const leido = await leer(deps.sql, principal, gestionId)
  if (leido === null) return { estado: 'INEXISTENTE' }
  const { renovacion, opciones } = leido
  if (renovacion.status === 'CERRADA') return { estado: 'CERRADO' }
  const paso = aparte === null ? proximoPasoDeRenovacion(renovacion) : pasoAparteDeRenovacion(renovacion, aparte, hoy)
  if (paso?.para == null) return { estado: 'NO_CORRESPONDE' }
  const propios = await remitentesPropios(deps, leido.userId)
  if (propios.estado !== null) return propios
  const elegido = para ?? paso.para
  return {
    estado: 'LISTO',
    gestionId,
    paso,
    para: elegido,
    opciones,
    de: propios.de,
    ...mailDeRenovacion(renovacion, paso, elegido, cierreDe(propios.de, leido.perfil), hoy),
  }
}

/** El reclamo a la compañía por lo que se tildó en el control de la póliza nueva. */
export const prepararReclamoDePolizaCon = async (
  deps: DependenciasDeEnvio,
  principal: Principal,
  gestionId: string,
  claves: readonly string[],
): Promise<MailDePasoDeRenovacion> => {
  if (!esUuid(gestionId)) return { estado: 'INEXISTENTE' }
  const leido = await leer(deps.sql, principal, gestionId)
  if (leido === null) return { estado: 'INEXISTENTE' }
  if (leido.renovacion.status === 'CERRADA') return { estado: 'CERRADO' }
  const paso = proximoPasoDeRenovacion(leido.renovacion)
  const { polizas, gestores } = await conDatos(deps.sql, principal, async (tx) => {
    const p = await policiesToCheck(tx, gestionId)
    return { polizas: p, gestores: p?.next ? await listInsurerHandlers(tx, p.next.insurerPartyId) : [] }
  })
  if (paso?.requisito?.nombre !== RENEWAL_CHECK_REQUIREMENT || !polizas?.next) return { estado: 'NO_CORRESPONDE' }
  const datos = datosTildados(compararPolizas(polizas.previous, polizas.next), claves)
  if (datos.length === 0) return { estado: 'NO_CORRESPONDE' }
  const propios = await remitentesPropios(deps, leido.userId)
  if (propios.estado !== null) return propios
  return {
    estado: 'LISTO',
    gestionId,
    paso: { que: 'Reclamarle la corrección a la compañía', para: 'COMPANIA', requisito: null, cumpleAlEnviar: 'NO', aparte: null },
    para: 'COMPANIA',
    opciones: [
      {
        destinatario: 'COMPANIA',
        etiqueta: NOMBRES_DE_DESTINATARIO_DE_RENOVACION.COMPANIA,
        nombre: polizas.next.insurerName,
        mails: [],
        sugeridos: gestores.flatMap((g) => (g.email === null ? [] : [{ mail: g.email, nombre: g.name }])),
      },
    ],
    de: propios.de,
    ...mailDeCorreccion(polizas.next, leido.renovacion.clienteNombre, datos, cierreDe(propios.de, leido.perfil)),
  }
}

/** Envía el mail, lo guarda como hilo de la gestión y, si se pidió, cumple el requisito: la etapa avanza sola. */
export const enviarMailDePasoDeRenovacionCon = async (
  deps: DependenciasDeEnvio,
  principal: Principal,
  pedido: PedidoDeMailDeRenovacion,
): Promise<ResultadoDeMailDeRenovacion> => {
  if (!esUuid(pedido.gestionId)) return { estado: 'INEXISTENTE' }
  const texto = revisarTexto(pedido)
  if ('estado' in texto) return texto
  const leido = await leer(deps.sql, principal, pedido.gestionId)
  if (leido === null) return { estado: 'INEXISTENTE' }
  if (leido.renovacion.status === 'CERRADA') return { estado: 'CERRADO' }
  const enviado = await enviarDesdeGestion(deps, leido, { id: pedido.gestionId, clienteId: leido.clienteId }, texto)
  if (enviado.estado !== 'ENVIADO') return enviado

  // El mail ya salió: desde acá nada devuelve error, para que nadie lo envíe dos veces.
  const requisito = leido.renovacion.requirements.find((r) => r.id === pedido.cumplir && r.doneAt === null)
  const anotado = await conDatos(deps.sql, principal, async (tx) => {
    await tx`update service_case set updated_at = now() where id = ${pedido.gestionId}`
    if (requisito !== undefined) await setRenewalRequirement(tx, pedido.gestionId, requisito.id, 'CUMPLIDO')
    if (pedido.reclamar !== undefined) {
      const polizas = await policiesToCheck(tx, pedido.gestionId)
      const datos = polizas?.next ? datosTildados(compararPolizas(polizas.previous, polizas.next), pedido.reclamar) : []
      await recordPolicyClaim(tx, pedido.gestionId, reclamoParaLaHistoria(datos))
    }
  }).then(
    () => true,
    (error: unknown) => {
      console.error(`[envios] el mail de la renovación salió pero no se anotó: ${motivoDe(error)}`)
      return false
    },
  )
  return {
    estado: 'ENVIADO',
    hiloId: enviado.hiloId,
    sinRegistrar: [...(enviado.hiloId === null ? (['CORREO'] as const) : []), ...(anotado ? [] : (['SEGUIMIENTO'] as const))],
  }
}
