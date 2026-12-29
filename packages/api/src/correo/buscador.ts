// El buscador de correos de una gestión: el «+» de la sección Correos. Junta lo que el equipo
// ya guardó en Broker OS con el Gmail de quien mira, leído en el momento, y vincula el elegido
// al cliente y a la gestión de una sola vez. Buscar no guarda nada.

import { conDatos } from '../acceso/datos.ts'
import { esUuid } from '../polizas/edicion.ts'
import type { Principal } from '../session/admission.ts'
import { BUSQUEDA_MAXIMA, correosRecientesCon, guardarRecienteCon, type Recientes } from './recientes.ts'
import type { Dependencias } from './sincronizar.ts'
import { sumarHiloAGestionCon } from './temas.ts'

/** Cuántos hilos guardados se muestran, además de los de Gmail. */
const GUARDADOS = 20
/** Con cuántos mails del cliente se arma la primera lista. */
const MAILS_DEL_CLIENTE = 3

export interface CorreoParaVincular {
  /** Un hilo ya guardado, o uno del Gmail de quien mira. */
  readonly origen: 'GUARDADO' | 'GMAIL'
  readonly id: string
  readonly asunto: string
  readonly de: string
  readonly fecha: Date
  readonly fragmento: string
  readonly correos: number
  /** `VINCULADO`: ya está en esta gestión. `OTRO_CLIENTE` y `QUITADO` se muestran sin poder vincularlos. */
  readonly situacion: 'LIBRE' | 'VINCULADO' | 'OTRA_GESTION' | 'OTRO_CLIENTE' | 'QUITADO'
  /** El nombre de la otra gestión o del otro cliente. */
  readonly donde: string | null
}

export type EstadoDeGmail = Recientes['estado']

export interface ResultadoDeBusqueda {
  /** Cómo está el Gmail de quien mira: si no se pudo leer, la lista trae sólo lo guardado. */
  readonly gmail: EstadoDeGmail
  /** Del más reciente al más viejo; al abrir, los que no tienen cliente van al final. */
  readonly correos: readonly CorreoParaVincular[]
}

export type ResultadoDeVincular = 'VINCULADO' | 'OTRO_CLIENTE' | 'QUITADO' | 'VACIO' | 'ERROR' | 'SIN_CONFIGURAR' | 'SIN_CONECTAR' | 'RECONECTAR'

interface FilaGuardada {
  readonly id: string
  readonly asunto: string
  readonly de: string
  readonly fecha: Date
  readonly fragmento: string
  readonly correos: number
  readonly partyId: string | null
  readonly cliente: string | null
  readonly gestionId: string | null
  readonly gestion: string | null
}

const sinAcentos = (texto: string): string =>
  texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()

/** Lo que se busca en Gmail al abrir: los correos con el cliente o, si no tiene mails, los últimos. */
const delCliente = (mails: readonly string[]): string => (mails.length === 0 ? '' : `{${mails.map((m) => `from:${m} to:${m}`).join(' ')}}`)

/** Sin `deps` (el correo no está configurado), busca sólo en lo guardado. */
export const buscarCorreosCon = async (
  sql: Dependencias['sql'],
  deps: Dependencias | null,
  principal: Principal,
  gestionId: string,
  busqueda: string,
): Promise<ResultadoDeBusqueda> => {
  const buscado = busqueda.trim().slice(0, BUSQUEDA_MAXIMA)
  const [gestion] = esUuid(gestionId)
    ? await conDatos(
        sql,
        principal,
        (tx) => tx<{ partyId: string; mails: string[] }[]>`
          select c.party_id as "partyId", array(
            select distinct lower(btrim(cp.value)) from public.contact_point cp
            where cp.channel = 'EMAIL' and cp.status = 'ACTIVE' and (cp.valid_to is null or cp.valid_to > now())
              and (cp.party_id = c.party_id or cp.party_id in (
                select m.person_party_id from public.organization_membership m
                where m.organization_party_id = c.party_id and (m.valid_to is null or m.valid_to > now())))
            order by 1 limit ${MAILS_DEL_CLIENTE}) as mails
          from public.service_case c where c.id = ${gestionId}`,
      )
    : []
  if (gestion === undefined) throw new Error('gestión inexistente o fuera de alcance')

  const recientes: Recientes =
    deps === null
      ? { estado: 'SIN_CONFIGURAR' }
      : await correosRecientesCon(deps, principal, buscado === '' ? delCliente(gestion.mails) : buscado)
  const deGmail = recientes.estado === 'OK' ? recientes.correos : []
  const yaGuardados = deGmail.flatMap((c) => (c.guardado === null ? [] : [c.guardado]))

  // Lo guardado: lo que coincide con la búsqueda (sin ella, lo del cliente y lo que no tiene
  // cliente) y los que Gmail encontró y ya están en Broker OS.
  const palabras = sinAcentos(buscado).split(/\s+/).filter((p) => p !== '')
  const filas = await conDatos(
    sql,
    principal,
    (tx) => tx<FilaGuardada[]>`
      select t.id, coalesce(t.title, t.subject) as asunto, coalesce(nullif(u.from_name, ''), u.from_address, '') as de,
             t.last_message_at as fecha, left(regexp_replace(coalesce(u.body_text, ''), '\\s+', ' ', 'g'), 160) as fragmento,
             (select count(*)::int from communication.email_message m where m.email_thread_id = t.id) as correos,
             t.party_id as "partyId",
             coalesce(nullif(concat_ws(' ', pp.first_name, pp.last_name), ''), op.trade_name, op.legal_name, pa.display_name_cache) as cliente,
             t.service_case_id as "gestionId", sc.title as gestion
      from communication.email_thread t
      left join lateral (
        select m.from_name, m.from_address, m.body_text from communication.email_message m
        where m.email_thread_id = t.id order by m.sent_at desc, m.id desc limit 1) u on true
      left join public.party pa on pa.id = t.party_id
      left join public.person_profile pp on pp.party_id = t.party_id
      left join public.organization_profile op on op.party_id = t.party_id
      left join public.service_case sc on sc.id = t.service_case_id
      where t.removed_at is null and (t.id = any(${yaGuardados}::uuid[]) or ${
        palabras.length === 0
          ? tx`t.party_id is null or t.party_id = ${gestion.partyId}`
          : tx`not exists (
              select 1 from unnest(${palabras}::text[]) p
              where position(p in translate(lower(concat_ws(' ', t.title, t.subject, op.trade_name, op.legal_name, pp.first_name, pp.last_name,
                (select string_agg(concat_ws(' ', m.from_name, m.from_address, array_to_string(m.to_addresses, ' ')), ' ')
                   from communication.email_message m where m.email_thread_id = t.id))), 'áéíóúüñ', 'aeiouun')) = 0)`
      })
      order by (t.id = any(${yaGuardados}::uuid[])) desc, (t.party_id is not distinct from ${gestion.partyId}) desc, t.last_message_at desc, t.id
      limit ${GUARDADOS + yaGuardados.length}`,
  )

  const guardados = filas.map((f): CorreoParaVincular => {
    const [situacion, donde] =
      f.gestionId === gestionId
        ? (['VINCULADO', null] as const)
        : f.partyId !== null && f.partyId !== gestion.partyId
          ? (['OTRO_CLIENTE', f.cliente] as const)
          : f.gestionId !== null
            ? (['OTRA_GESTION', f.gestion] as const)
            : (['LIBRE', null] as const)
    return { origen: 'GUARDADO', id: f.id, asunto: f.asunto, de: f.de, fecha: f.fecha, fragmento: f.fragmento, correos: f.correos, situacion, donde }
  })
  const nuevos = deGmail
    .filter((c) => c.guardado === null)
    .map(
      (c): CorreoParaVincular => ({
        origen: 'GMAIL',
        id: c.gmailThreadId,
        asunto: c.asunto,
        de: c.de.nombre ?? c.de.direccion,
        fecha: c.fecha,
        fragmento: c.fragmento,
        correos: c.correos,
        situacion: c.quitado ? 'QUITADO' : 'LIBRE',
        donde: null,
      }),
    )
  const alFinal = new Set(palabras.length === 0 ? filas.filter((f) => f.partyId === null).map((f) => f.id) : [])
  return {
    gmail: recientes.estado,
    correos: [...guardados, ...nuevos].sort(
      (a, b) => Number(alFinal.has(a.id)) - Number(alFinal.has(b.id)) || b.fecha.getTime() - a.fecha.getTime(),
    ),
  }
}

/** Con un clic: guarda el hilo si salía de Gmail, y lo vincula al cliente y a la gestión. */
export const vincularCorreoCon = async (
  sql: Dependencias['sql'],
  deps: Dependencias | null,
  principal: Principal,
  gestionId: string,
  correo: { readonly origen: string; readonly id: string },
): Promise<ResultadoDeVincular> => {
  if (correo.origen !== 'GMAIL') return (await sumarHiloAGestionCon(sql, principal, correo.id, gestionId)) === 'guardado' ? 'VINCULADO' : 'OTRO_CLIENTE'
  if (deps === null) return 'SIN_CONFIGURAR'
  // Antes de copiar nada: que la gestión exista y la persona la vea.
  const [gestion] = esUuid(gestionId) ? await conDatos(sql, principal, (tx) => tx`select 1 from public.service_case where id = ${gestionId}`) : []
  if (gestion === undefined) return 'ERROR'
  const guardado = await guardarRecienteCon(deps, principal, correo.id)
  if (guardado.estado !== 'GUARDADO') return guardado.estado
  return (await sumarHiloAGestionCon(sql, principal, guardado.hiloId, gestionId, true)) === 'guardado' ? 'VINCULADO' : 'OTRO_CLIENTE'
}
