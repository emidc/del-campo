// Los correos guardados como los ve y ordena el equipo (T-0073): en la ficha del cliente,
// agrupados por tema; en la página de cada hilo; en la gestión que reúne varios hilos; y en
// «Por vincular». Todo por `conDatos`, como `broker_app` y a nombre de quien mira: la base
// decide con RLS (sólo el equipo).
//
// Un tema es una gestión con sus hilos, bajo el título de la gestión, o un hilo suelto,
// bajo su propio título. Cada correo se guarda una vez y se muestra con lo citado aparte.

import { conDatos, type Ejecutor } from '../acceso/datos.ts'
import type { Conexion } from '../comunicacion/persistence/database.ts'
import { sql as baseDeLaApp } from '../db.ts'
import { esUuid } from '../polizas/edicion.ts'
import type { Principal } from '../session/admission.ts'
import { separarCitado } from './citado.ts'

export const TITULO_MAXIMO = 200

export interface AdjuntoDeCorreo {
  readonly id: string
  readonly nombre: string
  readonly tipo: string
  readonly tamano: number
}

export interface CorreoDeTema {
  readonly id: string
  readonly hiloId: string
  /** El Message-ID: con él se abre el mismo correo en el Gmail de cualquiera que lo tenga. */
  readonly messageId: string
  readonly de: { readonly direccion: string; readonly nombre: string | null }
  readonly para: readonly string[]
  readonly cc: readonly string[]
  readonly enviado: Date
  readonly asunto: string
  /** Lo que escribió quien lo envió. */
  readonly propio: string
  /** Lo citado de correos anteriores, para mostrar plegado. */
  readonly citado: string | null
  /** Sólo nombre, tipo y tamaño: el archivo se abre en Gmail. */
  readonly adjuntos: readonly AdjuntoDeCorreo[]
}

export interface MarcaDeHilo {
  readonly userId: string
  readonly en: Date
}

export interface HiloDeCorreo {
  readonly id: string
  readonly titulo: string
  /** El asunto del primer correo, sin «RE:»: el título cuando nadie lo cambió. */
  readonly asunto: string
  readonly partyId: string | null
  readonly partyName: string | null
  readonly gestionId: string | null
  readonly gestionTitulo: string | null
  /** Nulo con `vinculadoEn`: lo vinculó Broker OS por el remitente. */
  readonly vinculadoPor: string | null
  readonly vinculadoEn: Date | null
  readonly marcas: readonly MarcaDeHilo[]
  readonly correos: readonly CorreoDeTema[]
}

interface ResumenDeHilo {
  readonly id: string
  readonly titulo: string
  readonly gestionId: string | null
  readonly gestionTitulo: string | null
  readonly ultimo: Date
  readonly correos: number
  readonly marcadoPor: readonly string[]
}

export type TemaDeCorreo =
  | {
      readonly tipo: 'GESTION'
      /** El id de la gestión. */
      readonly id: string
      readonly titulo: string
      readonly hilos: number
      readonly correos: number
      readonly ultimo: Date
      readonly marcadoPor: readonly string[]
    }
  | {
      readonly tipo: 'HILO'
      readonly id: string
      readonly titulo: string
      readonly hilos: 1
      readonly correos: number
      readonly ultimo: Date
      readonly marcadoPor: readonly string[]
    }

export interface HiloPorVincular {
  readonly id: string
  readonly titulo: string
  /** Quien escribió el primer correo. */
  readonly remitente: string
  readonly ultimo: Date
  readonly correos: number
  readonly marcadoPor: readonly string[]
}

export type ResultadoDeHilo = 'guardado' | 'inexistente' | 'invalido'

export const MENSAJE_DE_HILO: Readonly<Record<ResultadoDeHilo, string>> = {
  guardado: 'Guardado.',
  inexistente: 'Ese hilo ya no está.',
  invalido: 'No se pudo guardar: revisá lo elegido.',
}

// ── Lectura ──────────────────────────────────────────────────────────────────

const resumenes = async (tx: Ejecutor, filtro: { readonly partyId?: string; readonly porVincular?: true }): Promise<ResumenDeHilo[]> =>
  tx<ResumenDeHilo[]>`
    select t.id, coalesce(t.title, t.subject) as titulo, t.service_case_id as "gestionId", sc.title as "gestionTitulo",
           t.last_message_at as ultimo,
           (select count(*)::int from communication.email_message m where m.email_thread_id = t.id) as correos,
           (select coalesce(array_agg(distinct s.marked_by_user_id::text), '{}')
              from communication.email_thread_source s where s.email_thread_id = t.id) as "marcadoPor"
    from communication.email_thread t
    left join public.service_case sc on sc.id = t.service_case_id
    where t.removed_at is null
      and ${filtro.porVincular === true ? tx`t.party_id is null` : tx`t.party_id = ${filtro.partyId ?? null}`}
    order by t.last_message_at desc, t.id`

/** Los temas de un cliente, el más reciente primero. */
export const temasDeClienteCon = async (conexion: Conexion, principal: Principal, partyId: string): Promise<TemaDeCorreo[]> => {
  if (!esUuid(partyId)) return []
  const hilos = await conDatos(conexion, principal, (tx) => resumenes(tx, { partyId }))
  const temas: TemaDeCorreo[] = []
  const porGestion = new Map<string, ResumenDeHilo[]>()
  for (const h of hilos) {
    if (h.gestionId === null) {
      temas.push({ tipo: 'HILO', id: h.id, titulo: h.titulo, hilos: 1, correos: h.correos, ultimo: h.ultimo, marcadoPor: h.marcadoPor })
    } else {
      porGestion.set(h.gestionId, [...(porGestion.get(h.gestionId) ?? []), h])
    }
  }
  for (const [gestionId, grupo] of porGestion) {
    const [primero] = grupo
    if (primero === undefined) continue
    temas.push({
      tipo: 'GESTION',
      id: gestionId,
      titulo: primero.gestionTitulo ?? primero.titulo,
      hilos: grupo.length,
      correos: grupo.reduce((n, h) => n + h.correos, 0),
      ultimo: new Date(Math.max(...grupo.map((h) => h.ultimo.getTime()))),
      marcadoPor: [...new Set(grupo.flatMap((h) => h.marcadoPor))],
    })
  }
  return temas.sort((a, b) => b.ultimo.getTime() - a.ultimo.getTime())
}

const correosDe = async (tx: Ejecutor, hilos: readonly string[]): Promise<CorreoDeTema[]> => {
  const filas = await tx<
    {
      id: string
      hiloId: string
      messageId: string
      direccion: string
      nombre: string | null
      para: string[]
      cc: string[]
      enviado: Date
      asunto: string
      texto: string
    }[]
  >`
    select m.id, m.email_thread_id as "hiloId", m.rfc_message_id as "messageId", m.from_address as direccion, m.from_name as nombre,
           m.to_addresses as para, m.cc_addresses as cc, m.sent_at as enviado, m.subject as asunto, m.body_text as texto
    from communication.email_message m
    where m.email_thread_id = any(${[...hilos]}::uuid[])
    order by m.sent_at, m.id`
  const adjuntos = await tx<(AdjuntoDeCorreo & { correoId: string })[]>`
    select a.id, a.email_message_id as "correoId", a.filename as nombre, a.mime_type as tipo, a.size_bytes as tamano
    from communication.email_attachment a
    where a.email_message_id = any(${filas.map((f) => f.id)}::uuid[])
    order by a.filename, a.id`
  return filas.map((f) => {
    const { propio, citado } = separarCitado(f.texto)
    return {
      id: f.id,
      hiloId: f.hiloId,
      messageId: f.messageId,
      de: { direccion: f.direccion, nombre: f.nombre },
      para: f.para,
      cc: f.cc,
      enviado: f.enviado,
      asunto: f.asunto,
      propio,
      citado,
      adjuntos: adjuntos.filter((a) => a.correoId === f.id).map(({ id, nombre, tipo, tamano }) => ({ id, nombre, tipo, tamano })),
    }
  })
}

export const hiloCon = async (conexion: Conexion, principal: Principal, id: string): Promise<HiloDeCorreo | null> => {
  if (!esUuid(id)) return null
  return conDatos(conexion, principal, async (tx) => {
    const [fila] = await tx<Omit<HiloDeCorreo, 'marcas' | 'correos'>[]>`
      select t.id, coalesce(t.title, t.subject) as titulo, t.subject as asunto, t.party_id as "partyId",
             coalesce(nullif(concat_ws(' ', pp.first_name, pp.last_name), ''), op.trade_name, op.legal_name, pa.display_name_cache)
               as "partyName",
             t.service_case_id as "gestionId", sc.title as "gestionTitulo",
             t.linked_by_user_id as "vinculadoPor", t.linked_at as "vinculadoEn"
      from communication.email_thread t
      left join public.party pa on pa.id = t.party_id
      left join public.person_profile pp on pp.party_id = t.party_id
      left join public.organization_profile op on op.party_id = t.party_id
      left join public.service_case sc on sc.id = t.service_case_id
      where t.id = ${id} and t.removed_at is null`
    if (fila === undefined) return null
    const marcas = await tx<MarcaDeHilo[]>`
      select marked_by_user_id as "userId", min(marked_at) as en
      from communication.email_thread_source where email_thread_id = ${id}
      group by marked_by_user_id order by en`
    return { ...fila, marcas, correos: await correosDe(tx, [id]) }
  })
}

/** Los correos de todos los hilos de una gestión, como una sola conversación. */
export const correosDeGestionCon = async (
  conexion: Conexion,
  principal: Principal,
  gestionId: string,
): Promise<{ readonly hilos: readonly ResumenDeHilo[]; readonly correos: readonly CorreoDeTema[] }> => {
  if (!esUuid(gestionId)) return { hilos: [], correos: [] }
  return conDatos(conexion, principal, async (tx) => {
    const hilos = await tx<ResumenDeHilo[]>`
      select t.id, coalesce(t.title, t.subject) as titulo, t.service_case_id as "gestionId", null as "gestionTitulo",
             t.last_message_at as ultimo,
             (select count(*)::int from communication.email_message m where m.email_thread_id = t.id) as correos,
             (select coalesce(array_agg(distinct s.marked_by_user_id::text), '{}')
                from communication.email_thread_source s where s.email_thread_id = t.id) as "marcadoPor"
      from communication.email_thread t
      where t.service_case_id = ${gestionId} and t.removed_at is null
      order by t.last_message_at desc, t.id`
    return { hilos, correos: hilos.length === 0 ? [] : await correosDe(tx, hilos.map((h) => h.id)) }
  })
}

/** Los hilos que Broker OS no pudo vincular a un cliente. */
export const porVincularCon = async (conexion: Conexion, principal: Principal): Promise<HiloPorVincular[]> =>
  conDatos(conexion, principal, async (tx) => {
    const hilos = await resumenes(tx, { porVincular: true })
    const remitentes = await tx<{ hiloId: string; remitente: string }[]>`
      select distinct on (m.email_thread_id) m.email_thread_id as "hiloId", coalesce(nullif(m.from_name, ''), m.from_address) as remitente
      from communication.email_message m
      where m.email_thread_id = any(${hilos.map((h) => h.id)}::uuid[])
      order by m.email_thread_id, m.sent_at, m.id`
    const de = new Map(remitentes.map((r) => [r.hiloId, r.remitente]))
    return hilos.map((h) => ({ id: h.id, titulo: h.titulo, remitente: de.get(h.id) ?? '', ultimo: h.ultimo, correos: h.correos, marcadoPor: h.marcadoPor }))
  })

// ── Cambios ──────────────────────────────────────────────────────────────────

/** Un título vacío vuelve al asunto del primer correo. */
export const renombrarHiloCon = async (conexion: Conexion, principal: Principal, id: string, titulo: string): Promise<ResultadoDeHilo> => {
  const limpio = titulo.replace(/\s+/g, ' ').trim()
  if (!esUuid(id) || limpio.length > TITULO_MAXIMO) return 'invalido'
  const filas = await conDatos(
    conexion,
    principal,
    (tx) => tx`
      update communication.email_thread set title = ${limpio === '' ? null : limpio}
      where id = ${id} and removed_at is null returning id`,
  )
  return filas.length === 1 ? 'guardado' : 'inexistente'
}

/** Vincula el hilo a un cliente. Si cambia de cliente, deja de estar bajo la gestión del anterior. */
export const vincularHiloCon = async (conexion: Conexion, principal: Principal, id: string, partyId: string): Promise<ResultadoDeHilo> => {
  if (!esUuid(id) || !esUuid(partyId)) return 'invalido'
  return conDatos(conexion, principal, async (tx) => {
    const [parte] = await tx`select 1 from public.party where id = ${partyId}`
    if (parte === undefined) return 'invalido'
    const filas = await tx`
      update communication.email_thread
      set party_id = ${partyId}, linked_by_user_id = authz.usuario(), linked_at = now(),
          service_case_id = case when party_id = ${partyId} then service_case_id end
      where id = ${id} and removed_at is null returning id`
    return filas.length === 1 ? 'guardado' : 'inexistente'
  })
}

/** Pone el hilo bajo una gestión de su mismo cliente, o lo deja suelto con `null`. */
export const agruparHiloCon = async (conexion: Conexion, principal: Principal, id: string, gestionId: string | null): Promise<ResultadoDeHilo> => {
  if (!esUuid(id) || (gestionId !== null && !esUuid(gestionId))) return 'invalido'
  return conDatos(conexion, principal, async (tx) => {
    const [hilo] = await tx<{ partyId: string | null }[]>`
      select party_id as "partyId" from communication.email_thread where id = ${id} and removed_at is null`
    if (hilo === undefined) return 'inexistente'
    if (gestionId !== null) {
      const [gestion] = await tx`select 1 from public.service_case where id = ${gestionId} and party_id = ${hilo.partyId}`
      if (gestion === undefined) return 'invalido'
    }
    await tx`update communication.email_thread set service_case_id = ${gestionId} where id = ${id}`
    return 'guardado'
  })
}

/**
 * Suma a una gestión un hilo de su mismo cliente o uno que todavía no tenía cliente, que queda
 * vinculado al de la gestión: es lo habitual con los de la compañía o el beneficiario.
 * `recienGuardado`: la persona lo acaba de elegir en su Gmail, y eso vale más que el cliente
 * que Broker OS le haya puesto solo por las direcciones.
 */
export const sumarHiloAGestionCon = async (
  conexion: Conexion,
  principal: Principal,
  id: string,
  gestionId: string,
  recienGuardado = false,
): Promise<ResultadoDeHilo> => {
  if (!esUuid(id) || !esUuid(gestionId)) return 'invalido'
  const filas = await conDatos(
    conexion,
    principal,
    (tx) => tx`
      update communication.email_thread t
      set service_case_id = c.id, party_id = c.party_id,
          linked_by_user_id = case when t.party_id = c.party_id then t.linked_by_user_id else authz.usuario() end,
          linked_at = case when t.party_id = c.party_id then t.linked_at else now() end
      from public.service_case c
      where t.id = ${id} and t.removed_at is null and c.id = ${gestionId}
        and (t.party_id is null or t.party_id = c.party_id
          or (${recienGuardado} and t.linked_by_user_id is null and t.service_case_id is null))
      returning t.id`,
  )
  return filas.length === 1 ? 'guardado' : 'invalido'
}

/**
 * Quita un hilo marcado por error: borra sus correos y adjuntos y deja el hilo como marca,
 * para que la sincronización no lo vuelva a copiar. Devuelve el cliente que tenía, para
 * volver a su ficha.
 */
export const quitarHiloCon = async (
  conexion: Conexion,
  principal: Principal,
  id: string,
): Promise<{ readonly resultado: ResultadoDeHilo; readonly partyId: string | null }> => {
  if (!esUuid(id)) return { resultado: 'invalido', partyId: null }
  return conDatos(conexion, principal, async (tx) => {
    const [hilo] = await tx<{ partyId: string | null }[]>`
      update communication.email_thread set removed_at = now(), removed_by_user_id = authz.usuario(), service_case_id = null
      where id = ${id} and removed_at is null returning party_id as "partyId"`
    if (hilo === undefined) return { resultado: 'inexistente', partyId: null }
    await tx`
      delete from communication.email_attachment
      where email_message_id in (select m.id from communication.email_message m where m.email_thread_id = ${id})`
    await tx`delete from communication.email_message where email_thread_id = ${id}`
    return { resultado: 'guardado', partyId: hilo.partyId }
  })
}

// ── Enlace a Gmail ───────────────────────────────────────────────────────────

/**
 * Abre el correo en el Gmail de `cuenta` buscándolo por su Message-ID: funciona en la casilla
 * de cualquiera que lo haya recibido, enviado o tenga por `gestion@`. Nulo si el correo no
 * traía Message-ID (Broker OS le inventó uno y Gmail no lo encontraría).
 */
export const enlaceAGmail = (messageId: string, cuenta: string): string | null => {
  const id = messageId.replace(/^<|>$/g, '')
  if (id === '' || id.endsWith('@sin-message-id')) return null
  return `https://mail.google.com/mail/?authuser=${encodeURIComponent(cuenta)}#search/rfc822msgid%3A${encodeURIComponent(id)}`
}

// ── Sugerencia de gestión ────────────────────────────────────────────────────

export interface GestionCandidata {
  readonly id: string
  readonly title: string
  readonly status: string
  readonly policyNumber: string | null
}

const alfanumerico = (texto: string): string =>
  texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^0-9a-z]/g, '')

const palabras = (texto: string): string =>
  texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^0-9a-z]+/g, ' ')
    .trim()

/**
 * La gestión abierta del mismo cliente que más probablemente sea el tema del hilo: la que
 * tiene una póliza cuyo número aparece en el asunto o en el texto, o, si no hay, la que
 * tiene el mismo título que el asunto. Sólo sugiere si hay una sola: la persona confirma.
 */
export const sugerirGestion = (
  hilo: { readonly titulo: string; readonly asunto: string; readonly textos: readonly string[] },
  gestiones: readonly GestionCandidata[],
): string | null => {
  const abiertas = gestiones.filter((g) => g.status !== 'CERRADA')
  const todo = alfanumerico([hilo.asunto, hilo.titulo, ...hilo.textos].join(' '))
  const porPoliza = abiertas.filter((g) => {
    const numero = alfanumerico(g.policyNumber ?? '')
    return numero.length >= 5 && todo.includes(numero)
  })
  if (porPoliza.length === 1) return porPoliza[0]?.id ?? null
  if (porPoliza.length > 1) return null
  const asuntos = [palabras(hilo.asunto), palabras(hilo.titulo)].filter((a) => a.length >= 6)
  const porTitulo = abiertas.filter((g) => {
    const titulo = palabras(g.title)
    return titulo.length >= 6 && asuntos.some((a) => a.includes(titulo) || titulo.includes(a))
  })
  return porTitulo.length === 1 ? (porTitulo[0]?.id ?? null) : null
}

// ── Con la base de la app ────────────────────────────────────────────────────

export const temasDeCliente = (principal: Principal, partyId: string): Promise<TemaDeCorreo[]> => temasDeClienteCon(baseDeLaApp(), principal, partyId)
export const hiloDeCorreo = (principal: Principal, id: string): Promise<HiloDeCorreo | null> => hiloCon(baseDeLaApp(), principal, id)
export const correosDeGestion = (principal: Principal, gestionId: string) => correosDeGestionCon(baseDeLaApp(), principal, gestionId)
export const correosPorVincular = (principal: Principal): Promise<HiloPorVincular[]> => porVincularCon(baseDeLaApp(), principal)
export const renombrarHilo = (principal: Principal, id: string, titulo: string): Promise<ResultadoDeHilo> =>
  renombrarHiloCon(baseDeLaApp(), principal, id, titulo)
export const vincularHilo = (principal: Principal, id: string, partyId: string): Promise<ResultadoDeHilo> =>
  vincularHiloCon(baseDeLaApp(), principal, id, partyId)
export const agruparHilo = (principal: Principal, id: string, gestionId: string | null): Promise<ResultadoDeHilo> =>
  agruparHiloCon(baseDeLaApp(), principal, id, gestionId)
