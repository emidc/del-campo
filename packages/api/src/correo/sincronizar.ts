// La sincronización del correo (T-0073): al abrir Broker OS y una vez por día, por cada casilla conectada,
// lee los cambios de Gmail desde la última vez y guarda los hilos que alguien marcó con la
// etiqueta «Broker OS», más los correos nuevos de los hilos ya guardados. Corre con la
// conexión dueña, sin persona detrás, como el receptor de WhatsApp.
//
// Todo es repetible: un correo se guarda una vez por su Message-ID, un hilo de una casilla
// una vez por su id de Gmail, y el punto de lectura avanza sólo después de guardar. Si una
// corrida se corta, la siguiente repite el trabajo sin duplicar nada.

import { createHash } from 'node:crypto'

import type { Almacen } from './almacen.ts'
import { descifrar } from './cifrado.ts'
import { DOMINIOS_DEL_EQUIPO } from './config.ts'
import { HistorialVencido, PermisoRevocado, type Gmail, type GmailThread } from './gmail.ts'
import { leerCorreo, seGuarda, titulo, type CorreoLeido } from './mime.ts'
import { enTransaccion, type Conexion } from '../comunicacion/persistence/database.ts'

/** Hasta cuántos hilos con la etiqueta se traen al conectar una casilla. */
export const LIMITE_INICIAL = 200
/** Si se perdió el historial, se revisan los hilos de estos últimos días. */
export const DIAS_DE_RESINCRONIZACION = 30
/** Una casilla se copia como mucho una vez en este lapso, la pida quien la pida. */
export const SEGUNDOS_ENTRE_COPIAS = 60

export interface Casilla {
  readonly id: string
  readonly userId: string
  readonly emailAddress: string
  readonly refreshToken: Uint8Array
  readonly labelId: string
  readonly historyId: string
  /** Nulo: todavía no se sincronizó desde que se conectó. */
  readonly lastSyncAt: Date | null
}

export interface Dependencias {
  readonly sql: Conexion
  readonly clave: Buffer
  readonly almacen: Almacen
  /** El token de acceso a partir del permiso guardado. Lanza `PermisoRevocado`. */
  readonly tokenDeAcceso: (refreshToken: string) => Promise<string>
  readonly gmail: (accessToken: string) => Gmail
}

export type ResultadoDeCasilla =
  | { readonly estado: 'ok'; readonly hilos: number; readonly correos: number }
  | { readonly estado: 'reconectar' }
  | { readonly estado: 'error'; readonly error: string }

// ── Base ─────────────────────────────────────────────────────────────────────

export const casillasActivas = async (sql: Conexion): Promise<Casilla[]> =>
  sql<Casilla[]>`
    select id, user_id as "userId", email_address as "emailAddress", refresh_token as "refreshToken",
           label_id as "labelId", history_id as "historyId", last_sync_at as "lastSyncAt"
    from communication.mailbox
    where status = 'ACTIVE'
    order by last_sync_at nulls first, id`

/**
 * Reclama las casillas activas que nadie copió en el último minuto. El `update` es atómico:
 * si dos pedidos llegan juntos, cada casilla queda para uno solo.
 */
export const reclamarCasillas = async (sql: Conexion): Promise<Casilla[]> => {
  const casillas = await sql<Casilla[]>`
    update communication.mailbox set sync_claimed_at = now()
    where status = 'ACTIVE'
      and (sync_claimed_at is null or sync_claimed_at <= now() - make_interval(secs => ${SEGUNDOS_ENTRE_COPIAS}))
    returning id, user_id as "userId", email_address as "emailAddress", refresh_token as "refreshToken",
              label_id as "labelId", history_id as "historyId", last_sync_at as "lastSyncAt"`
  // Primero las que nunca se copiaron y después las más atrasadas.
  return casillas.sort((a, b) => (a.lastSyncAt?.getTime() ?? 0) - (b.lastSyncAt?.getTime() ?? 0) || a.id.localeCompare(b.id))
}

const hilosGuardados = async (sql: Conexion, casilla: string, ids: readonly string[]): Promise<Set<string>> =>
  new Set(
    (
      await sql<{ id: string }[]>`
        select gmail_thread_id as id from communication.email_thread_source
        where mailbox_id = ${casilla} and gmail_thread_id = any(${[...ids]}::text[])`
    ).map((r) => r.id),
  )

const hilosRecientes = async (sql: Conexion, casilla: string): Promise<string[]> =>
  (
    await sql<{ id: string }[]>`
      select s.gmail_thread_id as id
      from communication.email_thread_source s
      join communication.email_thread t on t.id = s.email_thread_id
      where s.mailbox_id = ${casilla}
        and t.last_message_at > now() - make_interval(days => ${DIAS_DE_RESINCRONIZACION})`
  ).map((r) => r.id)

// ── Vinculación ──────────────────────────────────────────────────────────────

const delEquipo = (direccion: string): boolean =>
  DOMINIOS_DEL_EQUIPO.some((dominio) => direccion.endsWith(`@${dominio}`))

/** Las direcciones de afuera del equipo que participan del hilo. */
export const participantes = (correos: readonly CorreoLeido[], propia: string): string[] =>
  [...new Set(correos.flatMap((c) => [c.from.address, ...c.to, ...c.cc]))]
    .filter((d) => d !== propia.toLowerCase() && !delEquipo(d))
    .sort()

/**
 * Los clientes a los que pertenecen esas direcciones, según los mails cargados en Broker OS.
 * El mail de un contacto vale por las empresas de las que es contacto; el de alguien que no
 * es contacto de ninguna, por esa persona. Las aseguradoras y el propio equipo no cuentan.
 */
export const clientesPorDireccion = async (sql: Conexion, direcciones: readonly string[]): Promise<string[]> =>
  direcciones.length === 0
    ? []
    : (
        await sql<{ id: string }[]>`
          with duenos as (
            select distinct cp.party_id
            from contact_point cp
            where cp.channel = 'EMAIL' and cp.status = 'ACTIVE'
              and (cp.valid_to is null or cp.valid_to > now())
              and lower(btrim(cp.value)) = any(${[...direcciones]}::text[])
          ), candidatos as (
            select coalesce(m.organization_party_id, d.party_id) as id
            from duenos d
            left join organization_membership m
              on m.person_party_id = d.party_id and (m.valid_to is null or m.valid_to > now())
          )
          select distinct c.id from candidatos c
          where not exists (select 1 from insurer i where i.organization_party_id = c.id)
            and not exists (select 1 from app_user u where u.party_id = c.id)
          order by c.id`
      ).map((r) => r.id)

// ── Guardar un hilo ──────────────────────────────────────────────────────────

const sha256 = (datos: Buffer): Buffer => createHash('sha256').update(datos).digest()

interface AdjuntoListo {
  readonly rfcMessageId: string
  readonly filename: string
  readonly mimeType: string
  readonly size: number
  readonly sha256: Buffer
  readonly storageKey: string
}

/**
 * Guarda el hilo de Gmail `hilo` de la casilla. `marcado`: llegó por la etiqueta; si no, es
 * un hilo ya guardado que recibió correos. Devuelve cuántos correos nuevos guardó.
 */
export const guardarHilo = async (
  deps: Dependencias,
  gmail: Gmail,
  casilla: Casilla,
  hilo: GmailThread,
  marcado: boolean,
): Promise<number> => {
  const correos = (hilo.messages ?? []).filter(seGuarda).map(leerCorreo)
  if (correos.length === 0) return 0
  // Un hilo que el equipo quitó por marcado por error no se vuelve a copiar.
  const [quitado] = await deps.sql`
    select 1 from communication.email_thread_source s
    join communication.email_thread t on t.id = s.email_thread_id
    where s.mailbox_id = ${casilla.id} and s.gmail_thread_id = ${hilo.id} and t.removed_at is not null`
  if (quitado !== undefined) return 0

  // Los adjuntos de los correos que faltan se suben antes de abrir la transacción: subir
  // dos veces el mismo contenido no hace daño, y la transacción queda corta.
  const yaEstan = new Set(
    (
      await deps.sql<{ id: string }[]>`
        select rfc_message_id as id from communication.email_message
        where rfc_message_id = any(${correos.map((c) => c.rfcMessageId)}::text[])`
    ).map((r) => r.id),
  )
  const adjuntos: AdjuntoListo[] = []
  for (const correo of correos.filter((c) => !yaEstan.has(c.rfcMessageId))) {
    for (const adjunto of correo.adjuntos) {
      const datos = adjunto.data ?? (adjunto.attachmentId === null ? null : await gmail.adjunto(correo.gmailId, adjunto.attachmentId))
      if (datos === null) continue
      const hash = sha256(datos)
      const storageKey = `adjuntos/${hash.toString('hex')}`
      await deps.almacen.guardar(storageKey, datos, adjunto.mimeType)
      adjuntos.push({ rfcMessageId: correo.rfcMessageId, filename: adjunto.filename, mimeType: adjunto.mimeType, size: datos.length, sha256: hash, storageKey })
    }
  }

  return enTransaccion(deps.sql, async (tx) => {
    // Una sola escritura de hilos a la vez: dos casillas con el mismo correo (gestion@ es
    // un Grupo) no crean dos hilos aunque dos corridas se superpongan.
    await tx`select pg_advisory_xact_lock(hashtext('communication.email_thread'))`

    const [fuente] = await tx<{ threadId: string }[]>`
      select email_thread_id as "threadId" from communication.email_thread_source
      where mailbox_id = ${casilla.id} and gmail_thread_id = ${hilo.id}`
    if (fuente === undefined && !marcado) return 0

    const [existente] = await tx<{ threadId: string }[]>`
      select email_thread_id as "threadId" from communication.email_message
      where rfc_message_id = any(${correos.map((c) => c.rfcMessageId)}::text[])
      order by captured_at limit 1`
    const ultimo = new Date(Math.max(...correos.map((c) => c.sentAt.getTime())))

    let threadId = fuente?.threadId ?? existente?.threadId
    if (threadId === undefined) {
      const [nuevo] = await tx<{ id: string }[]>`
        insert into communication.email_thread (subject, last_message_at)
        values (${titulo(correos[0]?.subject ?? '')}, ${ultimo}) returning id`
      if (nuevo === undefined) throw new Error('no se creó el hilo')
      threadId = nuevo.id
    }
    if (fuente === undefined) {
      await tx`
        insert into communication.email_thread_source (mailbox_id, gmail_thread_id, email_thread_id, marked_by_user_id)
        values (${casilla.id}, ${hilo.id}, ${threadId}, ${casilla.userId})
        on conflict do nothing`
    }

    let nuevos = 0
    for (const c of correos) {
      const [fila] = await tx<{ id: string }[]>`
        insert into communication.email_message (
          email_thread_id, rfc_message_id, in_reply_to, references_ids, from_address, from_name,
          to_addresses, cc_addresses, subject, sent_at, body_text, body_html, mailbox_id, gmail_message_id)
        values (${threadId}, ${c.rfcMessageId}, ${c.inReplyTo}, ${c.references}, ${c.from.address}, ${c.from.name},
          ${[...c.to]}::text[], ${[...c.cc]}::text[], ${c.subject}, ${c.sentAt}, ${c.bodyText}, ${c.bodyHtml},
          ${casilla.id}, ${c.gmailId})
        on conflict (rfc_message_id) do nothing
        returning id`
      if (fila === undefined) continue
      nuevos += 1
      for (const a of adjuntos.filter((x) => x.rfcMessageId === c.rfcMessageId)) {
        await tx`
          insert into communication.email_attachment (email_message_id, filename, mime_type, size_bytes, sha256, storage_key)
          values (${fila.id}, ${a.filename}, ${a.mimeType}, ${a.size}, ${a.sha256}, ${a.storageKey})`
      }
    }

    const [estado] = await tx<{ partyId: string | null }[]>`
      update communication.email_thread set last_message_at = greatest(last_message_at, ${ultimo})
      where id = ${threadId} returning party_id as "partyId"`
    if (estado?.partyId === null) {
      // Sin cliente todavía: si las direcciones de afuera llevan a uno solo, se vincula.
      const clientes = await clientesPorDireccion(tx, participantes(correos, casilla.emailAddress))
      if (clientes.length === 1) {
        await tx`
          update communication.email_thread set party_id = ${clientes[0] ?? null}, linked_at = now()
          where id = ${threadId} and party_id is null`
      }
    }
    return nuevos
  })
}

// ── Una casilla ──────────────────────────────────────────────────────────────

interface Cambios {
  readonly marcados: Set<string>
  readonly conCorreosNuevos: Set<string>
  readonly historyId: string
}

const leerHistorial = async (gmail: Gmail, desde: string, etiqueta: string): Promise<Cambios> => {
  const marcados = new Set<string>()
  const conCorreosNuevos = new Set<string>()
  let historyId = desde
  let pagina: string | undefined
  do {
    const r = await gmail.historial(desde, pagina)
    for (const registro of r.history ?? []) {
      for (const { message, labelIds } of registro.labelsAdded ?? []) {
        if ((labelIds ?? []).includes(etiqueta)) marcados.add(message.threadId)
      }
      for (const { message } of registro.messagesAdded ?? []) {
        conCorreosNuevos.add(message.threadId)
        // Un filtro de Gmail puede poner la etiqueta al llegar el correo.
        if ((message.labelIds ?? []).includes(etiqueta)) marcados.add(message.threadId)
      }
    }
    historyId = r.historyId
    pagina = r.nextPageToken
  } while (pagina !== undefined)
  return { marcados, conCorreosNuevos, historyId }
}

const guardarCursor = async (sql: Conexion, casilla: string, historyId: string): Promise<void> => {
  await sql`
    update communication.mailbox set history_id = ${historyId}, last_sync_at = now(), last_error = null
    where id = ${casilla} and status = 'ACTIVE'`
}

/** Google cortó el permiso: se borra y la persona ve «Reconectar». */
const pedirReconexion = async (sql: Conexion, casilla: string): Promise<void> => {
  await sql`
    update communication.mailbox
    set status = 'RECONNECT', refresh_token = null, last_error = 'Google revocó el permiso'
    where id = ${casilla}`
}

export const sincronizarCasilla = async (deps: Dependencias, casilla: Casilla): Promise<ResultadoDeCasilla> => {
  try {
    const gmail = deps.gmail(await deps.tokenDeAcceso(descifrar(casilla.refreshToken, deps.clave)))

    const cambios = await leerHistorial(gmail, casilla.historyId, casilla.labelId).catch((error: unknown) => {
      if (error instanceof HistorialVencido) return null
      throw error
    })
    const marcados = new Set(cambios?.marcados ?? [])
    const actualizar = await hilosGuardados(deps.sql, casilla.id, [...(cambios?.conCorreosNuevos ?? [])])
    if (casilla.lastSyncAt === null || cambios === null) {
      // Recién conectada, o se perdió el historial: lo que tiene la etiqueta, y los hilos
      // guardados que pudieron recibir correos mientras tanto.
      for (const id of await gmail.hilosConEtiqueta(casilla.labelId, LIMITE_INICIAL)) marcados.add(id)
      for (const id of await hilosRecientes(deps.sql, casilla.id)) actualizar.add(id)
    }
    const cursor = cambios?.historyId ?? (await gmail.perfil()).historyId

    let hilos = 0
    let correos = 0
    for (const id of new Set([...marcados, ...actualizar])) {
      const nuevos = await guardarHilo(deps, gmail, casilla, await gmail.hilo(id), marcados.has(id))
      if (nuevos > 0) hilos += 1
      correos += nuevos
    }
    await guardarCursor(deps.sql, casilla.id, cursor)
    return { estado: 'ok', hilos, correos }
  } catch (error) {
    if (error instanceof PermisoRevocado) {
      await pedirReconexion(deps.sql, casilla.id)
      return { estado: 'reconectar' }
    }
    // Sólo el tipo y el mensaje propio: nunca contenido de correos.
    const motivo = error instanceof Error ? `${error.name}: ${error.message}` : 'error desconocido'
    await deps.sql`update communication.mailbox set last_error = ${motivo.slice(0, 300)} where id = ${casilla.id}`
    return { estado: 'error', error: motivo }
  }
}

/** Todas las casillas, de a una. `hasta`: no empieza otra casilla después de ese momento. */
export const sincronizarTodas = async (deps: Dependencias, hasta: number = Number.POSITIVE_INFINITY): Promise<ResultadoDeCasilla[]> => {
  const resultados: ResultadoDeCasilla[] = []
  const casillas = await reclamarCasillas(deps.sql)
  for (const casilla of casillas) {
    if (Date.now() > hasta) break
    resultados.push(await sincronizarCasilla(deps, casilla))
  }
  // Las que no entraron en el tiempo quedan libres para el próximo pedido.
  const pendientes = casillas.slice(resultados.length).map((c) => c.id)
  if (pendientes.length > 0) {
    await deps.sql`update communication.mailbox set sync_claimed_at = null where id = any(${pendientes}::uuid[])`
  }
  return resultados
}
