// Accesos de los productores al portal de cada compañía (0056_accesos_a_portales.sql). La
// contraseña entra y sale cifrada: la cifra y la descifra `packages/api` con `PORTALES_KEY`,
// que no vive en la base. Corren con el Ejecutor que les dan: desde la app, la transacción
// restringida de `conDatos`, donde RLS decide y `authz.usuario()` es quien actúa.

import type postgres from 'postgres'

import { productorCanonico } from './valores-canonicos.ts'

type QueryExecutor = postgres.Sql | postgres.TransactionSql

export interface PortalAccess {
  readonly id: string
  readonly producer: string
  readonly username: string
  readonly producerCode: string | null
  readonly portalUrl: string | null
  readonly hasPassword: boolean
  readonly passwordChangedAt: Date | null
  readonly passwordChangedBy: string | null
}

export interface PortalAccessInput {
  readonly producer: string
  readonly username: string
  readonly producerCode: string
  readonly portalUrl: string
}

export interface PortalAccessData {
  readonly producer: string
  readonly username: string
  readonly producerCode: string | null
  readonly portalUrl: string | null
}

export type PortalAccessProblem = 'productor' | 'usuario' | 'codigo' | 'portal'

export type CleanPortalAccessResult =
  | { readonly kind: 'ok'; readonly data: PortalAccessData }
  | { readonly kind: 'invalid'; readonly problem: PortalAccessProblem }

const unaLinea = (texto: string): string => texto.replace(/\s+/g, ' ').trim()

/** La dirección del portal con su `https://`, o `null` si no es una dirección web. */
export const cleanPortalUrl = (texto: string): string | null => {
  const crudo = texto.trim()
  const conEsquema = /^https?:\/\//i.test(crudo) ? crudo : `https://${crudo}`
  let url: URL
  try {
    url = new URL(conEsquema)
  } catch {
    return null
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || !url.hostname.includes('.') || url.username !== '' || url.password !== '') return null
  const limpia = url.toString()
  return limpia.length > 500 ? null : limpia
}

/** Los datos como se guardan, o qué falta. El productor queda con su nombre canónico. */
export const cleanPortalAccess = (input: PortalAccessInput): CleanPortalAccessResult => {
  const producer = productorCanonico(unaLinea(input.producer))
  if (producer === '' || producer.length > 80) return { kind: 'invalid', problem: 'productor' }
  const username = input.username.trim()
  if (username === '' || username.length > 200) return { kind: 'invalid', problem: 'usuario' }
  const codigo = unaLinea(input.producerCode)
  if (codigo.length > 60) return { kind: 'invalid', problem: 'codigo' }
  const portal = input.portalUrl.trim() === '' ? null : cleanPortalUrl(input.portalUrl)
  if (portal === null && input.portalUrl.trim() !== '') return { kind: 'invalid', problem: 'portal' }
  return { kind: 'ok', data: { producer, username, producerCode: codigo === '' ? null : codigo, portalUrl: portal } }
}

/** Los accesos de una compañía, por productor. Sin la contraseña: sólo si está cargada. */
export const listPortalAccesses = async (sql: QueryExecutor, partyId: string): Promise<PortalAccess[]> =>
  sql<PortalAccess[]>`
    select a.id, a.producer, a.username, a.producer_code as "producerCode", a.portal_url as "portalUrl",
      a.password_cipher is not null as "hasPassword",
      a.password_changed_at as "passwordChangedAt",
      authz.nombre_integrante(a.password_changed_by_user_id) as "passwordChangedBy"
    from portal_access a
    where a.party_id = ${partyId}
    order by lower(a.producer), lower(a.username), a.created_at, a.id`

/** Los productores para sugerir al cargar un acceso: los de las pólizas vigentes y los ya cargados. */
export const listPortalProducers = async (sql: QueryExecutor): Promise<string[]> =>
  (
    await sql<{ producer: string }[]>`
      select distinct btrim(producer) as producer from (
        select producer from policy_version where effective_to is null and producer is not null
        union all
        select producer from portal_access
      ) p
      where btrim(producer) <> ''
      order by 1`
  ).map((fila) => fila.producer)

/** Suma un acceso. `cipher` nula: sin contraseña cargada todavía. */
export const addPortalAccess = async (sql: QueryExecutor, partyId: string, data: PortalAccessData, cipher: Uint8Array | null): Promise<string> => {
  const [fila] = await sql<{ id: string }[]>`
    insert into portal_access (party_id, producer, username, producer_code, portal_url,
      password_cipher, password_changed_at, password_changed_by_user_id, created_by_user_id)
    values (${partyId}, ${data.producer}, ${data.username}, ${data.producerCode}, ${data.portalUrl},
      ${cipher === null ? null : Buffer.from(cipher)},
      ${cipher === null ? null : sql`clock_timestamp()`},
      ${cipher === null ? null : sql`authz.usuario()`},
      authz.usuario())
    returning id`
  if (fila === undefined) throw new Error('el acceso no se guardó')
  return fila.id
}

/** Cambia los datos; con `cipher`, también la contraseña. `false` si el acceso no es de esa compañía. */
export const updatePortalAccess = async (
  sql: QueryExecutor,
  partyId: string,
  id: string,
  data: PortalAccessData,
  cipher: Uint8Array | null,
): Promise<boolean> => {
  const filas =
    cipher === null
      ? await sql`
          update portal_access
          set producer = ${data.producer}, username = ${data.username}, producer_code = ${data.producerCode},
            portal_url = ${data.portalUrl}, updated_by_user_id = authz.usuario(), updated_at = clock_timestamp()
          where id = ${id} and party_id = ${partyId}
          returning id`
      : await sql`
          update portal_access
          set producer = ${data.producer}, username = ${data.username}, producer_code = ${data.producerCode},
            portal_url = ${data.portalUrl}, password_cipher = ${Buffer.from(cipher)},
            password_changed_at = clock_timestamp(), password_changed_by_user_id = authz.usuario(),
            updated_by_user_id = authz.usuario(), updated_at = clock_timestamp()
          where id = ${id} and party_id = ${partyId}
          returning id`
  return filas.length === 1
}

/**
 * La contraseña cifrada de un acceso, para mostrarla o copiarla. Deja en la auditoría quién
 * la pidió y cuándo. `null` si el acceso no es de esa compañía o no tiene contraseña.
 */
export const revealPortalPassword = async (sql: QueryExecutor, partyId: string, id: string): Promise<Uint8Array | null> => {
  const [fila] = await sql<{ cipher: Uint8Array }[]>`
    select password_cipher as cipher from portal_access
    where id = ${id} and party_id = ${partyId} and password_cipher is not null`
  if (fila === undefined) return null
  await sql`
    insert into audit_event (actor_user_id, origin, action, object_type, object_id, outcome)
    values (authz.usuario(), 'app', 'portal_access.reveal', 'portal_access', ${id}, 'ok')`
  return fila.cipher
}

/** Borra el acceso para siempre. `false` si no era de esa compañía. */
export const deletePortalAccess = async (sql: QueryExecutor, partyId: string, id: string): Promise<boolean> => {
  const filas = await sql`delete from portal_access where id = ${id} and party_id = ${partyId} returning id`
  if (filas.length !== 1) return false
  await sql`
    insert into audit_event (actor_user_id, origin, action, object_type, object_id, outcome)
    values (authz.usuario(), 'app', 'portal_access.delete', 'portal_access', ${id}, 'ok')`
  return true
}
