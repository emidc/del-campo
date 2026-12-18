// Dirección de un cliente y ubicaciones de una empresa (0058_direccion_y_ubicaciones.sql).
// La dirección son cuatro datos sueltos: domicilio, distrito, provincia y código postal,
// todos opcionales. Una ubicación es lo mismo con un nombre que la distingue («Planta
// Luján», «Depósito»). Corren con el Ejecutor que les dan: desde la app, la transacción
// restringida de `conDatos`, donde RLS decide y `authz.usuario()` es quien actúa.

import type postgres from 'postgres'

import { properName } from './text-format.ts'

type QueryExecutor = postgres.Sql | postgres.TransactionSql

export interface Address {
  /** Domicilio: calle y número. */
  readonly address: string | null
  /** Distrito (la «Ciudad» de Zoho). */
  readonly locality: string | null
  /** Provincia (el «Estado» de Zoho). */
  readonly province: string | null
  readonly postalCode: string | null
}

export interface AddressInput {
  readonly address: string
  readonly locality: string
  readonly province: string
  readonly postalCode: string
}

const LARGOS = { address: 300, locality: 120, province: 120, postalCode: 20 } as const

/** Domicilio, distrito y provincia como nombre propio; el código postal en mayúsculas y sin espacios. Vacío es `null`. */
export const cleanAddress = (raw: AddressInput): Address | { readonly error: string } => {
  const nombre = (t: string): string | null => {
    const v = properName(t)
    return v === '' ? null : v
  }
  const cp = raw.postalCode.toUpperCase().replace(/\s+/g, '')
  const limpio: Address = {
    address: nombre(raw.address),
    locality: nombre(raw.locality),
    province: nombre(raw.province),
    postalCode: cp === '' ? null : cp,
  }
  if ((limpio.address?.length ?? 0) > LARGOS.address) return { error: `El domicilio va con hasta ${String(LARGOS.address)} caracteres.` }
  if ((limpio.locality?.length ?? 0) > LARGOS.locality) return { error: `El distrito va con hasta ${String(LARGOS.locality)} caracteres.` }
  if ((limpio.province?.length ?? 0) > LARGOS.province) return { error: `La provincia va con hasta ${String(LARGOS.province)} caracteres.` }
  if ((limpio.postalCode?.length ?? 0) > LARGOS.postalCode) return { error: `El código postal va con hasta ${String(LARGOS.postalCode)} caracteres.` }
  return limpio
}

/** «Domicilio, Distrito, Provincia (CP)», o `null` si no hay nada cargado. */
export const formatAddress = (a: Address): string | null => {
  const linea = [a.address, a.locality, a.province].filter((p) => p !== null).join(', ')
  const cp = a.postalCode === null ? '' : `(${a.postalCode})`
  const todo = [linea, cp].filter((p) => p !== '').join(' ')
  return todo === '' ? null : todo
}

export type AddressResult = { readonly kind: 'ok' } | { readonly kind: 'invalid'; readonly message: string } | { readonly kind: 'not_found' }

/** La dirección de un cliente. Los cuatro datos se guardan juntos: lo vacío se borra. */
export const updatePartyAddress = async (sql: QueryExecutor, partyId: string, raw: AddressInput): Promise<AddressResult> => {
  const a = cleanAddress(raw)
  if ('error' in a) return { kind: 'invalid', message: a.error }
  const filas = await sql`
    update party set address = ${a.address}, locality = ${a.locality}, province = ${a.province}, postal_code = ${a.postalCode},
      updated_at = now()
    where id = ${partyId} and status = 'ACTIVE' returning id`
  if (filas.length === 0) return { kind: 'not_found' }
  await sql`
    insert into audit_event (actor_user_id, origin, action, object_type, object_id, outcome)
    values (authz.usuario(), 'app', 'party.update_address', 'party', ${partyId}, 'ok')`
  return { kind: 'ok' }
}

// ── Ubicaciones ──────────────────────────────────────────────────────────────

export interface ClientLocation extends Address {
  readonly id: string
  readonly name: string
}

export type LocationResult = 'ok' | 'invalid' | 'not_found' | 'in_use'

/** Las ubicaciones de una empresa, por nombre. */
export const listClientLocations = async (sql: QueryExecutor, partyId: string): Promise<ClientLocation[]> =>
  sql<ClientLocation[]>`
    select id, name, address, locality, province, postal_code as "postalCode"
    from client_location where party_id = ${partyId} order by name, id`

const nombreDeUbicacion = (raw: string): string | null => {
  const v = raw.trim().replace(/\s+/g, ' ')
  return v === '' || v.length > 200 ? null : v
}

/** Agrega una ubicación a una empresa. El nombre es obligatorio. */
export const addClientLocation = async (sql: QueryExecutor, partyId: string, name: string, raw: AddressInput): Promise<LocationResult> => {
  const n = nombreDeUbicacion(name)
  const a = cleanAddress(raw)
  if (n === null || 'error' in a) return 'invalid'
  const [empresa] = await sql`select id from party where id = ${partyId} and status = 'ACTIVE' and kind = 'ORGANIZATION'`
  if (empresa === undefined) return 'not_found'
  await sql`
    insert into client_location (party_id, name, address, locality, province, postal_code, created_by_user_id)
    values (${partyId}, ${n}, ${a.address}, ${a.locality}, ${a.province}, ${a.postalCode}, authz.usuario())`
  return 'ok'
}

/** Corrige una ubicación de esa empresa. */
export const updateClientLocation = async (
  sql: QueryExecutor,
  partyId: string,
  id: string,
  name: string,
  raw: AddressInput,
): Promise<LocationResult> => {
  const n = nombreDeUbicacion(name)
  const a = cleanAddress(raw)
  if (n === null || 'error' in a) return 'invalid'
  const filas = await sql`
    update client_location
    set name = ${n}, address = ${a.address}, locality = ${a.locality}, province = ${a.province}, postal_code = ${a.postalCode},
        updated_by_user_id = authz.usuario(), updated_at = clock_timestamp()
    where id = ${id} and party_id = ${partyId}
    returning id`
  return filas.length === 1 ? 'ok' : 'not_found'
}

/** Borra una ubicación de esa empresa, salvo que tenga datos de riesgos cargados. */
export const deleteClientLocation = async (sql: QueryExecutor, partyId: string, id: string): Promise<LocationResult> => {
  const [uso] = await sql<{ usada: boolean }[]>`
    select exists (select 1 from location_fact where location_id = ${id})
        or exists (select 1 from survey where location_id = ${id})
        or exists (select 1 from risk_conclusion where location_id = ${id})
        or exists (select 1 from policy_coverage where location_id = ${id}) as usada`
  if (uso?.usada === true) return 'in_use'
  const filas = await sql`delete from client_location where id = ${id} and party_id = ${partyId} returning id`
  return filas.length === 1 ? 'ok' : 'not_found'
}
