// Los mails de un endoso: el pedido, el reclamo y la corrección a la compañía, y la entrega al
// cliente. Salen del Gmail de quien está en sesión, con un texto que la persona revisa antes, y
// quedan como hilo de la gestión, igual que en Cauciones.

import { getOwnProfile, getRequestNumber, getServiceCase, listInsurerHandlers, sendEndorsementBack, setEndorsementRequirement } from '@del-campo/db'

import { conDatos } from '../acceso/datos.ts'
import type { Conexion } from '../comunicacion/persistence/database.ts'
import { esDireccion } from '../correo/redactar.ts'
import { MAILS_DE_ENDOSO, cumpleElPaso, mailDeEndoso, pasoDeEndoso, type EndosoParaMail, type MailDeEndoso } from '../endosos/proximo-paso.ts'
import { esUuid } from '../polizas/edicion.ts'
import type { Principal } from '../session/admission.ts'
import { cierreDe, enviarDesdeGestion, remitentesPropios, revisarTexto, type TextoDeMail } from './gestion.ts'
import { motivoDe, type DependenciasDeEnvio, type Remitente } from './mail.ts'
import type { ResultadoDeMailDeRenovacion } from './paso-de-renovacion.ts'

export type MailDeEndosoPreparado =
  | { readonly estado: 'SIN_CONFIGURAR' | 'SIN_CONECTAR' | 'RECONECTAR' | 'INEXISTENTE' | 'CERRADO' | 'NO_CORRESPONDE' }
  | {
      readonly estado: 'LISTO'
      readonly paso: {
        readonly que: string
        readonly para: 'CLIENTE' | 'COMPANIA'
        readonly requisito: { readonly id: string; readonly nombre: string } | null
        readonly cumpleAlEnviar: 'SI' | 'NO'
      }
      readonly para: 'CLIENTE' | 'COMPANIA'
      readonly opciones: readonly {
        readonly destinatario: 'CLIENTE' | 'COMPANIA'
        readonly etiqueta: string
        readonly nombre: string | null
        readonly mails: readonly string[]
        readonly sugeridos: readonly { readonly mail: string; readonly nombre: string }[]
      }[]
      readonly de: readonly Remitente[]
      readonly asunto: string
      readonly cuerpo: string
    }

export interface PedidoDeMailDeEndoso extends TextoDeMail {
  readonly gestionId: string
  readonly mail: MailDeEndoso
  /** El requisito que el envío cumple, si quien envía dejó tildado «Marcar cumplido». */
  readonly cumplir?: string | null
}

export type ResultadoDeMailDeEndoso = ResultadoDeMailDeRenovacion | { readonly estado: 'NO_CORRESPONDE' }

const leer = (conexion: Conexion, principal: Principal, id: string) =>
  conDatos(conexion, principal, async (tx) => {
    const [yo] = await tx<{ id: string | null; equipo: boolean }[]>`select authz.usuario() as id, authz.es_admin() as equipo`
    const userId = yo?.equipo === true ? yo.id : null
    if (userId === null) return null
    const gestion = await getServiceCase(tx, id)
    if (gestion?.kind !== 'ENDOSO') return null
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
    const [compania] = await tx<{ party: string; nombre: string }[]>`
      select i.organization_party_id as party, i.canonical_name as nombre
      from policy p join insurer i on i.id = p.insurer_id where p.id = ${gestion.policyId}`
    const gestores = compania === undefined ? [] : await listInsurerHandlers(tx, compania.party)
    const endoso: EndosoParaMail = {
      ...gestion,
      solicitud: await getRequestNumber(tx, id),
      clienteNombre: gestion.partyName,
      clienteNombreDePila: persona?.pila ?? null,
    }
    return {
      userId,
      clienteId: gestion.partyId,
      endoso,
      perfil: await getOwnProfile(tx),
      opciones: {
        CLIENTE: { destinatario: 'CLIENTE' as const, etiqueta: 'Cliente', nombre: gestion.partyName, mails: mails.map((m) => m.direccion).filter(esDireccion), sugeridos: [] },
        COMPANIA: {
          destinatario: 'COMPANIA' as const,
          etiqueta: 'Compañía',
          nombre: compania?.nombre ?? null,
          mails: [],
          sugeridos: gestores.flatMap((g) => (g.email === null ? [] : [{ mail: g.email, nombre: g.name }])),
        },
      },
    }
  })

/** Lo que muestra el modal; un mail que no es del paso actual ya no corresponde. */
export const prepararMailDeEndosoCon = async (
  deps: DependenciasDeEnvio,
  principal: Principal,
  gestionId: string,
  mail: MailDeEndoso,
): Promise<MailDeEndosoPreparado> => {
  if (!esUuid(gestionId)) return { estado: 'INEXISTENTE' }
  const leido = await leer(deps.sql, principal, gestionId)
  if (leido === null) return { estado: 'INEXISTENTE' }
  if (leido.endoso.status === 'CERRADA') return { estado: 'CERRADO' }
  const { que, para, paso } = MAILS_DE_ENDOSO[mail]
  const actual = pasoDeEndoso(leido.endoso)
  if (actual?.stage !== paso) return { estado: 'NO_CORRESPONDE' }
  const propios = await remitentesPropios(deps, leido.userId)
  if (propios.estado !== null) return propios
  const cumple = cumpleElPaso(mail)
  return {
    estado: 'LISTO',
    paso: { que, para, requisito: cumple ? { id: actual.id, nombre: actual.name } : null, cumpleAlEnviar: cumple ? 'SI' : 'NO' },
    para,
    opciones: [leido.opciones[para]],
    de: propios.de,
    ...mailDeEndoso(leido.endoso, mail, cierreDe(propios.de, leido.perfil)),
  }
}

/** Envía el mail, lo guarda como hilo de la gestión y mueve el paso: la corrección lo devuelve a Emisión. */
export const enviarMailDeEndosoCon = async (deps: DependenciasDeEnvio, principal: Principal, pedido: PedidoDeMailDeEndoso): Promise<ResultadoDeMailDeEndoso> => {
  if (!esUuid(pedido.gestionId)) return { estado: 'INEXISTENTE' }
  const texto = revisarTexto(pedido)
  if ('estado' in texto) return texto
  const leido = await leer(deps.sql, principal, pedido.gestionId)
  if (leido === null) return { estado: 'INEXISTENTE' }
  if (leido.endoso.status === 'CERRADA') return { estado: 'CERRADO' }
  const actual = pasoDeEndoso(leido.endoso)
  if (actual?.stage !== MAILS_DE_ENDOSO[pedido.mail].paso) return { estado: 'NO_CORRESPONDE' }
  const enviado = await enviarDesdeGestion(deps, leido, { id: pedido.gestionId, clienteId: leido.clienteId }, texto)
  if (enviado.estado !== 'ENVIADO') return enviado

  // El mail ya salió: desde acá nada devuelve error, para que nadie lo envíe dos veces.
  const anotado = await conDatos(deps.sql, principal, async (tx) => {
    await tx`update service_case set updated_at = now() where id = ${pedido.gestionId}`
    if (cumpleElPaso(pedido.mail) && pedido.cumplir === actual.id) await setEndorsementRequirement(tx, pedido.gestionId, actual.id, 'CUMPLIDO')
    if (pedido.mail === 'CORRECCION') await sendEndorsementBack(tx, pedido.gestionId)
  }).then(
    () => true,
    (error: unknown) => {
      console.error(`[envios] el mail del endoso salió pero no se anotó: ${motivoDe(error)}`)
      return false
    },
  )
  return {
    estado: 'ENVIADO',
    hiloId: enviado.hiloId,
    sinRegistrar: [...(enviado.hiloId === null ? (['CORREO'] as const) : []), ...(anotado ? [] : (['SEGUIMIENTO'] as const))],
  }
}
