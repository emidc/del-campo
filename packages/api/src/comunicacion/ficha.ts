// La pestaña Comunicación de la ficha (propuesta «Comunicación con clientes», 10/12/2026):
// los mensajes de WhatsApp y los correos guardados de un cliente en una sola línea de
// tiempo, del más nuevo al más viejo. Como toda consulta, corre por `conDatos`.

import { conDatos } from '../acceso/datos.ts'
import { separarCitado } from '../correo/citado.ts'
import { sql } from '../db.ts'
import { esUuid } from '../polizas/edicion.ts'
import type { Principal } from '../session/admission.ts'
import { conversationMessages, type ThreadItem } from './application/conversations.ts'
import { listConversationParties } from './persistence/clientes.ts'
import type { Conexion } from './persistence/database.ts'

/** Cuántos días muestra la pestaña al abrirla; «Ver anteriores» suma otros tantos. */
export const DIAS_DE_COMUNICACION = 90
/** Tope de correos por consulta: un cliente con más se ve por partes. */
const CORREOS_MAXIMOS = 300
/** Renglones del correo que se muestran en la línea de tiempo. */
const RENGLONES = 2

export interface CorreoEnLaFicha {
  readonly id: string
  readonly hiloId: string
  readonly asunto: string
  readonly de: { readonly direccion: string; readonly nombre: string | null }
  readonly para: readonly string[]
  /** Los primeros renglones de lo que escribió, sin lo citado. */
  readonly extracto: string
  /** Si es el mail de un envío desde Broker OS: qué se envió. */
  readonly envio: string | null
}

export type EntradaDeComunicacion =
  | { readonly canal: 'WHATSAPP'; readonly en: Date; readonly conversacionId: number; readonly item: ThreadItem }
  | { readonly canal: 'CORREO'; readonly en: Date; readonly correo: CorreoEnLaFicha }

export interface ComunicacionDeCliente {
  readonly entradas: readonly EntradaDeComunicacion[]
  /** Si hay algo más viejo que lo mostrado. */
  readonly anteriores: boolean
}

const extracto = (texto: string): string =>
  separarCitado(texto)
    .propio.split('\n')
    .map((r) => r.trim())
    .filter((r) => r !== '')
    .slice(0, RENGLONES)
    .join('\n')

const motivoDeEnvio = (motivo: string, cuota: number | null): string =>
  motivo === 'PAGO' ? `Recordatorio de pago${cuota === null ? '' : `, cuota ${String(cuota)}`}` : 'Póliza renovada enviada'

/** La comunicación de un cliente desde `desde`: WhatsApp de sus teléfonos y correos de su ficha. */
export const comunicacionDeClienteCon = async (
  conexion: Conexion,
  principal: Principal,
  partyId: string,
  desde: Date,
): Promise<ComunicacionDeCliente> => {
  if (!esUuid(partyId)) return { entradas: [], anteriores: false }
  return conDatos(conexion, principal, async (tx) => {
    const conversaciones = [...new Set((await listConversationParties(tx, partyId)).map((c) => c.conversationId))]
    const hilos = await Promise.all(conversaciones.map((id) => conversationMessages(tx, id)))
    const mensajes = hilos.flatMap((h) =>
      h === null ? [] : h.items.map((item): EntradaDeComunicacion => ({ canal: 'WHATSAPP', en: item.at, conversacionId: h.id, item })),
    )

    const correos = await tx<
      {
        id: string
        hiloId: string
        asunto: string
        direccion: string
        nombre: string | null
        para: string[]
        en: Date
        texto: string
        motivo: string | null
        cuota: number | null
      }[]
    >`
      select m.id, m.email_thread_id as "hiloId", m.subject as asunto, m.from_address as direccion, m.from_name as nombre,
             m.to_addresses as para, m.sent_at as en, m.body_text as texto, envio.reason as motivo, envio.installment_number as cuota
      from communication.email_message m
      join communication.email_thread t on t.id = m.email_thread_id
      -- El mail de un envío es el primero de su hilo; las respuestas van sin la marca.
      left join lateral (
        select d.reason, d.installment_number from communication.policy_delivery d
        where d.email_thread_id = t.id
          and m.id = (select p.id from communication.email_message p where p.email_thread_id = t.id order by p.sent_at, p.id limit 1)
        order by d.sent_at limit 1
      ) envio on true
      where t.party_id = ${partyId} and t.removed_at is null and m.sent_at >= ${desde}
      order by m.sent_at desc, m.id
      limit ${CORREOS_MAXIMOS}`
    const [viejo] = await tx<{ hay: boolean }[]>`
      select exists (
        select 1 from communication.email_message m
        join communication.email_thread t on t.id = m.email_thread_id
        where t.party_id = ${partyId} and t.removed_at is null and m.sent_at < ${desde}
      ) as hay`

    const entradas: EntradaDeComunicacion[] = [
      ...mensajes.filter((m) => m.en >= desde),
      ...correos.map(
        (c): EntradaDeComunicacion => ({
          canal: 'CORREO',
          en: c.en,
          correo: {
            id: c.id,
            hiloId: c.hiloId,
            asunto: c.asunto,
            de: { direccion: c.direccion, nombre: c.nombre },
            para: c.para,
            extracto: extracto(c.texto),
            envio: c.motivo === null ? null : motivoDeEnvio(c.motivo, c.cuota),
          },
        }),
      ),
    ].sort((a, b) => b.en.getTime() - a.en.getTime())
    return {
      entradas,
      anteriores: viejo?.hay === true || correos.length === CORREOS_MAXIMOS || mensajes.some((m) => m.en < desde),
    }
  })
}

export const comunicacionDeCliente = (principal: Principal, partyId: string, desde: Date): Promise<ComunicacionDeCliente> =>
  comunicacionDeClienteCon(sql(), principal, partyId, desde)
