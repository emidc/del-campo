// Contactos editables desde la app (0023_polizas_y_contactos_editables.sql): nombre y DNI
// de una persona, asociación a una empresa existente y borrado definitivo de un contacto
// sin vínculos. Corren con el Ejecutor que les dan: desde la app, la transacción
// restringida de `conDatos`, donde RLS decide y `authz.usuario()` es quien actúa.

import type postgres from 'postgres'

import type { DeleteBlocker } from './policy-edit.ts'
import { formatCuit, properName, sentenceCase } from './text-format.ts'
import { classifyDriveUrl } from './zoho-links/drive-url.ts'

type QueryExecutor = postgres.Sql | postgres.TransactionSql

export type PartyEditResult =
  | { readonly kind: 'ok' }
  | { readonly kind: 'invalid'; readonly message: string }
  | { readonly kind: 'not_found' }

const auditar = async (sql: QueryExecutor, accion: string, partyId: string): Promise<void> => {
  await sql`
    insert into audit_event (actor_user_id, origin, action, object_type, object_id, outcome)
    values (authz.usuario(), 'app', ${accion}, 'party', ${partyId}, 'ok')`
}

/** Largo máximo del nombre completo de una persona: nombre y apellido juntos. */
export const PERSON_NAME_MAX = 100

/** Largo máximo de la descripción de un cliente. */
export const DESCRIPTION_MAX = 150

/** Largo máximo de la actividad de una empresa. */
export const ACTIVITY_MAX = 500

export const RATINGS = ['A', 'AA', 'AAA'] as const
export type Rating = (typeof RATINGS)[number]

/** Nombre y apellido de una persona, como nombre propio. El encabezado y las búsquedas leen de acá. */
export const updatePersonName = async (
  sql: QueryExecutor,
  partyId: string,
  firstName: string,
  lastName: string,
): Promise<PartyEditResult> => {
  const nombre = properName(firstName)
  const apellido = properName(lastName)
  if (nombre === '' && apellido === '') return { kind: 'invalid', message: 'El nombre no puede quedar vacío.' }
  const completo = [nombre, apellido].filter((p) => p !== '').join(' ')
  if (completo.length > PERSON_NAME_MAX) return { kind: 'invalid', message: `El nombre completo va con hasta ${String(PERSON_NAME_MAX)} caracteres.` }
  const filas = await sql`
    update person_profile set first_name = ${nombre}, last_name = ${apellido} where party_id = ${partyId} returning party_id`
  if (filas.length === 0) return { kind: 'not_found' }
  await sql`
    update party set display_name_cache = ${completo}, updated_at = now()
    where id = ${partyId}`
  await auditar(sql, 'party.update_name', partyId)
  return { kind: 'ok' }
}

/** DNI de una persona: sólo dígitos, de 6 a 9. Vacío lo borra. */
export const updatePersonDni = async (sql: QueryExecutor, partyId: string, dni: string): Promise<PartyEditResult> => {
  const digitos = dni.replace(/[\s.-]/g, '')
  if (digitos !== '' && !/^\d{6,9}$/.test(digitos)) return { kind: 'invalid', message: 'El DNI va con 6 a 9 dígitos, sin letras.' }
  const filas = await sql`
    update person_profile set dni = ${digitos === '' ? null : digitos} where party_id = ${partyId} returning party_id`
  if (filas.length === 0) return { kind: 'not_found' }
  await auditar(sql, 'party.update_dni', partyId)
  return { kind: 'ok' }
}

/** CUIT o CUIL de una persona: 11 dígitos, se guardan sin guiones. Vacío lo borra. */
export const updatePersonCuil = async (sql: QueryExecutor, partyId: string, cuil: string): Promise<PartyEditResult> => {
  const digitos = cuil.replace(/[\s.-]/g, '')
  if (digitos !== '' && !/^\d{11}$/.test(digitos)) return { kind: 'invalid', message: 'El CUIT o CUIL va con 11 dígitos, por ejemplo 20-12345678-9.' }
  const filas = await sql`
    update person_profile set cuil = ${digitos === '' ? null : digitos} where party_id = ${partyId} returning party_id`
  if (filas.length === 0) return { kind: 'not_found' }
  await auditar(sql, 'party.update_cuil', partyId)
  return { kind: 'ok' }
}

/** Fecha de nacimiento de una persona, AAAA-MM-DD: desde 1900 y no posterior a hoy. Vacío la borra. */
export const updatePersonBirthDate = async (sql: QueryExecutor, partyId: string, fecha: string, hoy: string): Promise<PartyEditResult> => {
  const valor = fecha.trim()
  const valida = /^\d{4}-\d{2}-\d{2}$/.test(valor) && !Number.isNaN(Date.parse(`${valor}T00:00:00Z`)) && new Date(`${valor}T00:00:00Z`).toISOString().startsWith(valor)
  if (valor !== '' && (!valida || valor < '1900-01-01' || valor > hoy))
    return { kind: 'invalid', message: 'Elegí una fecha de nacimiento válida, no posterior a hoy.' }
  const filas = await sql`
    update person_profile set birth_date = ${valor === '' ? null : valor}::date where party_id = ${partyId} returning party_id`
  if (filas.length === 0) return { kind: 'not_found' }
  await auditar(sql, 'party.update_birth_date', partyId)
  return { kind: 'ok' }
}

/** Razón social de una empresa, como nombre propio con las siglas en mayúsculas. El encabezado la toma de acá: se limpia el nombre de fantasía. */
export const updateOrganizationName = async (sql: QueryExecutor, partyId: string, legalName: string): Promise<PartyEditResult> => {
  const nombre = properName(legalName)
  if (nombre === '') return { kind: 'invalid', message: 'La razón social no puede quedar vacía.' }
  if (nombre.length > 160) return { kind: 'invalid', message: 'La razón social es demasiado larga.' }
  const filas = await sql`
    update organization_profile set legal_name = ${nombre}, trade_name = null where party_id = ${partyId} returning party_id`
  if (filas.length === 0) return { kind: 'not_found' }
  await sql`update party set display_name_cache = ${nombre}, updated_at = now() where id = ${partyId}`
  await auditar(sql, 'party.update_name', partyId)
  return { kind: 'ok' }
}

/** Descripción de un cliente, tipo oración y con hasta 150 caracteres. Vacío la borra. */
export const updatePartyDescription = async (sql: QueryExecutor, partyId: string, description: string): Promise<PartyEditResult> => {
  const texto = sentenceCase(description)
  if (texto.length > DESCRIPTION_MAX)
    return { kind: 'invalid', message: `La descripción va con hasta ${String(DESCRIPTION_MAX)} caracteres.` }
  const filas = await sql`
    update party set description = ${texto === '' ? null : texto}, updated_at = now()
    where id = ${partyId} and status = 'ACTIVE' returning id`
  if (filas.length === 0) return { kind: 'not_found' }
  await auditar(sql, 'party.update_description', partyId)
  return { kind: 'ok' }
}

/** Actividad de una empresa, tipo oración y con hasta 500 caracteres. Vacío la borra. */
export const updateOrganizationActivity = async (sql: QueryExecutor, partyId: string, activity: string): Promise<PartyEditResult> => {
  const texto = sentenceCase(activity)
  if (texto.length > ACTIVITY_MAX) return { kind: 'invalid', message: `La actividad va con hasta ${String(ACTIVITY_MAX)} caracteres.` }
  const filas = await sql`
    update party set activity = ${texto === '' ? null : texto}, updated_at = now()
    where id = ${partyId} and status = 'ACTIVE' and kind = 'ORGANIZATION' returning id`
  if (filas.length === 0) return { kind: 'not_found' }
  await auditar(sql, 'party.update_activity', partyId)
  return { kind: 'ok' }
}

export const isRating = (valor: unknown): valor is Rating => typeof valor === 'string' && (RATINGS as readonly string[]).includes(valor)

/** Calificación de un cliente: A, AA o AAA. Vacío la borra. */
export const updatePartyRating = async (sql: QueryExecutor, partyId: string, rating: string): Promise<PartyEditResult> => {
  const valor = rating.trim()
  if (valor !== '' && !isRating(valor)) return { kind: 'invalid', message: 'Elegí A, AA o AAA.' }
  const filas = await sql`
    update party set rating = ${valor === '' ? null : valor}, updated_at = now()
    where id = ${partyId} and status = 'ACTIVE' returning id`
  if (filas.length === 0) return { kind: 'not_found' }
  await auditar(sql, 'party.update_rating', partyId)
  return { kind: 'ok' }
}

/** CUIT de una empresa: 11 dígitos, con o sin guiones; se guardan sólo los dígitos y se muestra 30-12345678-9. Vacío lo borra. */
export const updateOrganizationCuit = async (sql: QueryExecutor, partyId: string, cuit: string): Promise<PartyEditResult> => {
  const digitos = cuit.replace(/[\s.-]/g, '')
  if (digitos !== '' && !/^\d{11}$/.test(digitos)) return { kind: 'invalid', message: 'El CUIT va con 11 dígitos, por ejemplo 30-12345678-9.' }
  const valor = digitos === '' ? null : digitos
  const filas = await sql`update organization_profile set cuit = ${valor} where party_id = ${partyId} returning party_id`
  if (filas.length === 0) return { kind: 'not_found' }
  await auditar(sql, 'party.update_cuit', partyId)
  return { kind: 'ok' }
}

/**
 * Carpeta de Google Drive de un cliente: la URL completa de una carpeta. Reemplaza a las
 * que tenía, incluida la que vino de Zoho. Vacío la quita.
 */
export const updateDriveFolder = async (sql: QueryExecutor, partyId: string, url: string): Promise<PartyEditResult> => {
  const limpia = url.trim()
  const carpeta = classifyDriveUrl(limpia)
  if (limpia !== '' && (!carpeta.ok || carpeta.target !== 'FOLDER'))
    return { kind: 'invalid', message: 'Pegá la URL de una carpeta de Drive, como https://drive.google.com/drive/folders/…' }
  const [cliente] = await sql`select 1 from party where id = ${partyId} and status = 'ACTIVE'`
  if (cliente === undefined) return { kind: 'not_found' }
  await sql`
    delete from document_link where resource_type = 'PARTY' and resource_id = ${partyId} and drive_item_type = 'FOLDER'`
  if (limpia !== '') {
    const id = /\/folders\/([^/?#]+)/.exec(new URL(limpia).pathname)?.[1] ?? limpia
    await sql`
      insert into document_link (resource_type, resource_id, drive_file_id, drive_url, drive_item_type, reconciliation_status, link_level)
      values ('PARTY', ${partyId}, ${id}, ${limpia}, 'FOLDER', 'NOT_REFERENCED', 'HUMAN')`
  }
  await auditar(sql, 'party.update_drive_folder', partyId)
  return { kind: 'ok' }
}

export interface PersonOption {
  readonly partyId: string
  readonly displayName: string
  readonly dni: string | null
}

/** Personas guardadas cuyo nombre, apellido o DNI contiene el texto. Como mucho diez. */
export const searchPersons = async (sql: QueryExecutor, texto: string): Promise<PersonOption[]> => {
  const buscado = texto.trim()
  if (buscado.length < 2) return []
  const patron = `%${buscado.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
  return sql<PersonOption[]>`
    select pp.party_id as "partyId", concat_ws(' ', pp.first_name, pp.last_name) as "displayName", pp.dni
    from person_profile pp
    join party p on p.id = pp.party_id and p.status = 'ACTIVE' and p.merged_into_party_id is null
    where concat_ws(' ', pp.first_name, pp.last_name) ilike ${patron} or pp.dni ilike ${patron}
    order by pp.last_name, pp.first_name, pp.party_id
    limit 10`
}

/** Quita a una persona de una empresa: borra el vínculo. Las dos fichas siguen como estaban. */
export const unlinkOrganization = async (
  sql: QueryExecutor,
  personPartyId: string,
  organizationPartyId: string,
): Promise<PartyEditResult> => {
  const filas = await sql`
    delete from organization_membership
    where person_party_id = ${personPartyId} and organization_party_id = ${organizationPartyId}
    returning id`
  if (filas.length === 0) return { kind: 'not_found' }
  await auditar(sql, 'party.unlink_organization', personPartyId)
  return { kind: 'ok' }
}

export interface OrganizationOption {
  readonly partyId: string
  readonly displayName: string
  readonly cuit: string | null
}

/** Empresas guardadas cuyo nombre o CUIT contiene el texto. Como mucho diez. */
export const searchOrganizations = async (sql: QueryExecutor, texto: string): Promise<OrganizationOption[]> => {
  const buscado = texto.trim()
  if (buscado.length < 2) return []
  const patron = `%${buscado.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
  const digitos = buscado.replace(/\D/g, '')
  const filas = await sql<OrganizationOption[]>`
    select op.party_id as "partyId", coalesce(op.trade_name, op.legal_name) as "displayName", op.cuit
    from organization_profile op
    join party p on p.id = op.party_id and p.status = 'ACTIVE'
    where op.legal_name ilike ${patron} or op.trade_name ilike ${patron}
      or (${digitos} <> '' and regexp_replace(coalesce(op.cuit, ''), '\\D', '', 'g') like ${`%${digitos}%`})
    order by coalesce(op.trade_name, op.legal_name), op.party_id
    limit 10`
  return filas.map((f) => ({ ...f, cuit: formatCuit(f.cuit) }))
}

/** Asocia una persona a una empresa que ya existe en Broker OS. Si ya estaba asociada, no duplica. */
export const linkOrganization = async (
  sql: QueryExecutor,
  personPartyId: string,
  organizationPartyId: string,
): Promise<PartyEditResult> => {
  const [persona] = await sql`select 1 from person_profile where party_id = ${personPartyId}`
  if (persona === undefined) return { kind: 'not_found' }
  const [empresa] = await sql`
    select 1 from organization_profile op join party p on p.id = op.party_id and p.status = 'ACTIVE'
    where op.party_id = ${organizationPartyId}`
  if (empresa === undefined) return { kind: 'invalid', message: 'Elegí una empresa de la lista.' }
  const [ya] = await sql`
    select 1 from organization_membership
    where person_party_id = ${personPartyId} and organization_party_id = ${organizationPartyId}
      and valid_from <= now() and (valid_to is null or valid_to > now())`
  if (ya !== undefined) return { kind: 'invalid', message: 'Ya está asociada a esa empresa.' }
  await sql`
    insert into organization_membership (organization_party_id, person_party_id, kind)
    values (${organizationPartyId}, ${personPartyId}, null)`
  await auditar(sql, 'party.link_organization', personPartyId)
  return { kind: 'ok' }
}

/** Lo que impide borrar un contacto: pólizas, gestiones o tareas vinculadas, en cualquier estado. */
export const contactBlockers = async (sql: QueryExecutor, partyId: string): Promise<DeleteBlocker[]> => {
  const [fila] = await sql<{ bloqueos: DeleteBlocker[] }[]>`select public.bloqueos_de_contacto(${partyId}::uuid) as bloqueos`
  return fila?.bloqueos ?? []
}

/** Borra el contacto para siempre si no tiene vínculos; la base lo vuelve a verificar. */
export const deleteContact = async (sql: QueryExecutor, partyId: string): Promise<DeleteBlocker[]> => {
  const [fila] = await sql<{ bloqueos: DeleteBlocker[] }[]>`select public.eliminar_contacto(${partyId}::uuid) as bloqueos`
  return fila?.bloqueos ?? []
}

/**
 * T-0072 — El integrante del equipo responsable de los mensajes de un cliente: le llegan
 * los avisos de su WhatsApp. `null` lo quita (el aviso pasa a Victoria). La base exige que
 * sea del equipo; acá además tiene que estar activo.
 */
export const updateMessageOwner = async (sql: QueryExecutor, partyId: string, userId: string | null): Promise<PartyEditResult> => {
  if (userId !== null) {
    const [activo] = await sql`select 1 from authz.equipo_visible() e where e.id = ${userId}::uuid`
    if (activo === undefined) return { kind: 'invalid', message: 'Elegí a alguien del equipo.' }
  }
  const filas = await sql`
    update party set message_owner_user_id = ${userId}, updated_at = now()
    where id = ${partyId} and status = 'ACTIVE' returning id`
  if (filas.length === 0) return { kind: 'not_found' }
  await auditar(sql, 'party.update_message_owner', partyId)
  return { kind: 'ok' }
}

/** El responsable de los mensajes de un cliente, o `null` si no tiene. */
export const getMessageOwner = async (sql: QueryExecutor, partyId: string): Promise<string | null> => {
  const [fila] = await sql<{ owner: string | null }[]>`select message_owner_user_id as owner from party where id = ${partyId}`
  return fila?.owner ?? null
}
