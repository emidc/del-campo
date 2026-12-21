// La pestaña Comunicación de la ficha (propuesta «Comunicación con clientes», 10/12/2026):
// los mensajes de WhatsApp y los correos guardados de un cliente en una sola línea de
// tiempo, del más nuevo al más viejo. Como toda consulta, corre por `conDatos`.

import { conDatos } from '../acceso/datos.ts'
import { separarCitado } from '../correo/citado.ts'
import { sql } from '../db.ts'
import { esUuid } from '../polizas/edicion.ts'
import type { Principal } from '../session/admission.ts'
import { conversationMessages, type ParticipantLabel, type ThreadItem } from './application/conversations.ts'
import { listConversationParties } from './persistence/clientes.ts'
import type { Conexion } from './persistence/database.ts'

/** Cuántos días muestra la pestaña al abrirla; «Ver anteriores» suma otros tantos. */
export const DIAS_DE_COMUNICACION = 90
/** Tope de correos por consulta. Ningún cliente se acerca; si pasa, se corta ahí todo. */
export const CORREOS_MAXIMOS = 1000
/** Lo que se lee de cada correo para sacar sus primeros renglones. */
const LARGO_LEIDO = 4000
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

export interface ConversacionDeCliente {
  readonly id: number
  readonly contacto: ParticipantLabel
}

export interface ComunicacionDeCliente {
  readonly entradas: readonly EntradaDeComunicacion[]
  /** Las conversaciones de WhatsApp del cliente, la del último mensaje primero. */
  readonly conversaciones: readonly ConversacionDeCliente[]
  /** Si hay algo más viejo que lo mostrado. */
  readonly anteriores: boolean
  /** Si se llegó al tope de correos: lo mostrado empieza en el más viejo de ellos. */
  readonly recortado: boolean
}

const extracto = (texto: string): string =>
  separarCitado(texto)
    .propio.split('\n')
    .map((r) => r.trim())
    .filter((r) => r !== '')
    .slice(0, RENGLONES)
    .join('\n')

/** Un tema de los correos del cliente (`temasDeCliente`): una gestión con sus hilos o un hilo suelto. */
export interface TemaElegido {
  readonly tipo: 'GESTION' | 'HILO'
  readonly id: string
}

const motivoDeEnvio = (motivo: string, cuota: number | null): string =>
  motivo === 'PAGO'
    ? `Recordatorio de pago${cuota === null ? '' : `, cuota ${String(cuota)}`}`
    : motivo === 'CUMPLEANOS'
      ? 'Saludo de cumpleaños'
      : motivo === 'BIENVENIDA'
        ? 'Bienvenida'
        : motivo === 'ANIVERSARIO'
          ? 'Aniversario como cliente'
          : 'Póliza renovada enviada'

/**
 * La comunicación de un cliente desde `desde`: WhatsApp de sus teléfonos y correos de su ficha.
 * Con `tema`, sólo los correos de ese tema, de cualquier fecha: WhatsApp no tiene temas.
 */
export const comunicacionDeClienteCon = async (
  conexion: Conexion,
  principal: Principal,
  partyId: string,
  desde: Date,
  tema: TemaElegido | null = null,
): Promise<ComunicacionDeCliente> => {
  if (!esUuid(partyId) || (tema !== null && !esUuid(tema.id))) return { entradas: [], conversaciones: [], anteriores: false, recortado: false }
  return conDatos(conexion, principal, async (tx) => {
    const conversaciones = tema !== null ? [] : [...new Set((await listConversationParties(tx, partyId)).map((c) => c.conversationId))]
    const hilos = (await Promise.all(conversaciones.map((id) => conversationMessages(tx, id)))).filter((h) => h !== null)
    // Del más nuevo al más viejo: así, en un empate del mismo segundo, el orden estable de
    // abajo deja primero al que llegó después.
    const mensajes = hilos
      .flatMap((h) => h.items.map((item): EntradaDeComunicacion => ({ canal: 'WHATSAPP', en: item.at, conversacionId: h.id, item })))
      .reverse()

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
             m.to_addresses as para, m.sent_at as en, left(m.body_text, ${LARGO_LEIDO}) as texto, envio.reason as motivo,
             envio.installment_number as cuota
      from communication.email_message m
      join communication.email_thread t on t.id = m.email_thread_id
      -- El mail de un envío es el primero de su hilo; las respuestas van sin la marca.
      left join lateral (
        select d.reason, d.installment_number from communication.policy_delivery d
        where d.email_thread_id = t.id
          and m.id = (select p.id from communication.email_message p where p.email_thread_id = t.id order by p.sent_at, p.id limit 1)
        order by d.sent_at limit 1
      ) envio on true
      where t.party_id = ${partyId} and t.removed_at is null
        and ${tema === null ? tx`m.sent_at >= ${desde}` : tema.tipo === 'GESTION' ? tx`t.service_case_id = ${tema.id}` : tx`t.id = ${tema.id}`}
      order by m.sent_at desc, m.id
      limit ${CORREOS_MAXIMOS}`
    const [viejo] = tema !== null ? [] : await tx<{ hay: boolean }[]>`
      select exists (
        select 1 from communication.email_message m
        join communication.email_thread t on t.id = m.email_thread_id
        where t.party_id = ${partyId} and t.removed_at is null and m.sent_at < ${desde}
      ) as hay`

    // Con el tope de correos, lo mostrado empieza en el más viejo de ellos, también para WhatsApp.
    const recortado = correos.length === CORREOS_MAXIMOS
    const inicio = recortado ? (correos.at(-1)?.en ?? desde) : desde
    const entradas: EntradaDeComunicacion[] = [
      ...mensajes.filter((m) => m.en >= inicio),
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
    const ultimo = (h: (typeof hilos)[number]): number => h.items.reduce((max, i) => Math.max(max, i.at.getTime()), 0)
    return {
      entradas,
      conversaciones: [...hilos].sort((a, b) => ultimo(b) - ultimo(a)).map((h) => ({ id: h.id, contacto: h.label })),
      anteriores: recortado || viejo?.hay === true || (tema === null && mensajes.some((m) => m.en < desde)),
      recortado,
    }
  })
}

export const comunicacionDeCliente = (
  principal: Principal,
  partyId: string,
  desde: Date,
  tema: TemaElegido | null = null,
): Promise<ComunicacionDeCliente> => comunicacionDeClienteCon(sql(), principal, partyId, desde, tema)
