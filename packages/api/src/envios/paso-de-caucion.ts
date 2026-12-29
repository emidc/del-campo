// El mail del próximo paso de una caución o de su baja: al cliente o a la compañía. Sale del Gmail de quien
// está en sesión, con un texto que la persona revisa antes de enviar, y queda como hilo de la
// gestión y en la ficha del cliente, igual que en Renovaciones.

import { getOwnProfile, getServiceCase, getSuretyRequest, listInsurerHandlers, sendSuretyPolicyBack, setSuretyRequirement, suretyReleaseOf } from '@del-campo/db'

import { conDatos } from '../acceso/datos.ts'
import {
  companiaElegida,
  mailDeBaja,
  mailDeCaucion,
  pasoAparteDeCaucion,
  proximoPasoDeCaucion,
  type BajaParaMail,
  type DestinatarioDeCaucion,
  type MailAparteDeCaucion,
  type PasoDeCaucion,
} from '../cauciones/proximo-paso.ts'
import type { Conexion } from '../comunicacion/persistence/database.ts'
import { esDireccion } from '../correo/redactar.ts'
import { esUuid } from '../polizas/edicion.ts'
import type { Principal } from '../session/admission.ts'
import { cierreDe, enviarDesdeGestion, remitentesPropios, revisarTexto, type TextoDeMail } from './gestion.ts'
import { motivoDe, type DependenciasDeEnvio, type Remitente } from './mail.ts'
import type { ResultadoDeMailDeRenovacion } from './paso-de-renovacion.ts'

interface OpcionDeCaucion {
  readonly destinatario: DestinatarioDeCaucion
  readonly etiqueta: string
  readonly nombre: string | null
  readonly mails: readonly string[]
  /** Los gestores de las compañías consultadas: se ofrecen al escribir, no se ponen solos. */
  readonly sugeridos: readonly { readonly mail: string; readonly nombre: string }[]
}

export type MailDePasoDeCaucion =
  | { readonly estado: 'SIN_CONFIGURAR' | 'SIN_CONECTAR' | 'RECONECTAR' | 'INEXISTENTE' | 'CERRADO' | 'NO_CORRESPONDE' }
  | {
      readonly estado: 'LISTO'
      readonly gestionId: string
      readonly paso: PasoDeCaucion
      readonly para: DestinatarioDeCaucion
      readonly opciones: readonly OpcionDeCaucion[]
      readonly de: readonly Remitente[]
      readonly asunto: string
      readonly cuerpo: string
    }

export interface PedidoDeMailDeCaucion extends TextoDeMail {
  readonly gestionId: string
  /** El requisito que el envío cumple, si quien envía dejó tildado «Marcar cumplido». */
  readonly cumplir?: string | null
  /** Es el pedido de corrección: la póliza vuelve a Emisión. */
  readonly corregir?: boolean
}

export type ResultadoDeMailDeCaucion = ResultadoDeMailDeRenovacion

const leer = (conexion: Conexion, principal: Principal, id: string) =>
  conDatos(conexion, principal, async (tx) => {
    const [yo] = await tx<{ id: string | null; equipo: boolean }[]>`select authz.usuario() as id, authz.es_admin() as equipo`
    const userId = yo?.equipo === true ? yo.id : null
    if (userId === null) return null
    const gestion = await getServiceCase(tx, id)
    if (gestion?.kind !== 'CAUCION' && gestion?.kind !== 'BAJA_CAUCION') return null
    const baja = gestion.kind === 'BAJA_CAUCION'
    const mails = await tx<{ direccion: string }[]>`
      select direccion from (
        select distinct on (lower(btrim(value))) lower(btrim(value)) as direccion, is_primary, created_at
        from public.contact_point
        where party_id = ${gestion.partyId} and channel = 'EMAIL' and status = 'ACTIVE'
          and (valid_to is null or valid_to > now())
        order by lower(btrim(value)), is_primary desc, created_at
      ) m
      order by is_primary desc, created_at, direccion`
    const [cliente] = await tx<{ pila: string | null; cuit: string | null }[]>`
      select pp.first_name as pila, op.cuit
      from party p
      left join person_profile pp on pp.party_id = p.id
      left join organization_profile op on op.party_id = p.id
      where p.id = ${gestion.partyId}`
    // A quién escribirle: la elegida o, mientras no hay, todas las consultadas que no declinaron.
    // En una baja, la compañía es la de la póliza o la que se eligió en la caución de origen.
    const origen = baja ? (await suretyReleaseOf(tx, id)).originId : null
    const opcionesDeOrigen = origen === null ? gestion.quoteOptions : ((await getServiceCase(tx, origen))?.quoteOptions ?? [])
    const [dePoliza] = await tx<{ insurerId: string; insurerName: string }[]>`
      select i.id as "insurerId", i.canonical_name as "insurerName"
      from policy p join insurer i on i.id = p.insurer_id where p.id = ${gestion.policyId}`
    const elegida = (baja ? dePoliza : undefined) ?? companiaElegida(opcionesDeOrigen)
    const consultadas = elegida === null ? opcionesDeOrigen.filter((o) => o.status !== 'DECLINADA') : [elegida]
    const sugeridos: { mail: string; nombre: string }[] = []
    for (const o of consultadas) {
      const [i] = await tx<{ party: string }[]>`select organization_party_id as party from insurer where id = ${o.insurerId}`
      if (i === undefined) continue
      for (const g of await listInsurerHandlers(tx, i.party))
        if (g.email !== null) sugeridos.push({ mail: g.email, nombre: `${g.name} (${o.insurerName})` })
    }
    const datos = await getSuretyRequest(tx, id)
    const caucion: BajaParaMail = {
      status: gestion.status,
      dueDate: gestion.dueDate,
      requirements: gestion.requirements,
      quoteOptions: gestion.quoteOptions,
      datos,
      numeroDePoliza: datos.policyNumber ?? gestion.policyNumber,
      clienteNombre: gestion.partyName,
      clienteNombreDePila: cliente?.pila ?? null,
      clienteCuit: cliente?.cuit ?? null,
    }
    const opciones: readonly OpcionDeCaucion[] = [
      { destinatario: 'CLIENTE', etiqueta: 'Cliente', nombre: gestion.partyName, mails: mails.map((m) => m.direccion).filter(esDireccion), sugeridos: [] },
      {
        destinatario: 'COMPANIA',
        etiqueta: 'Compañía',
        nombre: consultadas.length === 0 ? null : consultadas.map((o) => o.insurerName).join(', '),
        mails: [],
        sugeridos,
      },
    ]
    return { userId, clienteId: gestion.partyId, baja, caucion, opciones, perfil: await getOwnProfile(tx) }
  })

/** Lo que muestra el modal. Con `aparte`, el reclamo o la corrección en vez del próximo paso. */
export const prepararMailDePasoDeCaucionCon = async (
  deps: DependenciasDeEnvio,
  principal: Principal,
  gestionId: string,
  para: DestinatarioDeCaucion | null,
  aparte: MailAparteDeCaucion | null = null,
): Promise<MailDePasoDeCaucion> => {
  if (!esUuid(gestionId)) return { estado: 'INEXISTENTE' }
  const leido = await leer(deps.sql, principal, gestionId)
  if (leido === null) return { estado: 'INEXISTENTE' }
  const { caucion, opciones } = leido
  if (caucion.status === 'CERRADA') return { estado: 'CERRADO' }
  const paso = aparte === null ? proximoPasoDeCaucion(caucion) : pasoAparteDeCaucion(caucion, aparte)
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
    ...(leido.baja ? mailDeBaja : mailDeCaucion)(caucion, paso, elegido, cierreDe(propios.de, leido.perfil)),
  }
}

/** Envía el mail, lo guarda como hilo de la gestión y, si se pidió, cumple el requisito: la etapa avanza sola. */
export const enviarMailDePasoDeCaucionCon = async (
  deps: DependenciasDeEnvio,
  principal: Principal,
  pedido: PedidoDeMailDeCaucion,
): Promise<ResultadoDeMailDeCaucion> => {
  if (!esUuid(pedido.gestionId)) return { estado: 'INEXISTENTE' }
  const texto = revisarTexto(pedido)
  if ('estado' in texto) return texto
  const leido = await leer(deps.sql, principal, pedido.gestionId)
  if (leido === null) return { estado: 'INEXISTENTE' }
  if (leido.caucion.status === 'CERRADA') return { estado: 'CERRADO' }
  const enviado = await enviarDesdeGestion(deps, leido, { id: pedido.gestionId, clienteId: leido.clienteId }, texto)
  if (enviado.estado !== 'ENVIADO') return enviado

  // El mail ya salió: desde acá nada devuelve error, para que nadie lo envíe dos veces.
  const requisito = leido.caucion.requirements.find((r) => r.id === pedido.cumplir && r.doneAt === null)
  const anotado = await conDatos(deps.sql, principal, async (tx) => {
    await tx`update service_case set updated_at = now() where id = ${pedido.gestionId}`
    if (requisito !== undefined) await setSuretyRequirement(tx, pedido.gestionId, requisito.id, 'CUMPLIDO')
    if (pedido.corregir === true) await sendSuretyPolicyBack(tx, pedido.gestionId)
  }).then(
    () => true,
    (error: unknown) => {
      console.error(`[envios] el mail de la caución salió pero no se anotó: ${motivoDe(error)}`)
      return false
    },
  )
  return {
    estado: 'ENVIADO',
    hiloId: enviado.hiloId,
    sinRegistrar: [...(enviado.hiloId === null ? (['CORREO'] as const) : []), ...(anotado ? [] : (['SEGUIMIENTO'] as const))],
  }
}
