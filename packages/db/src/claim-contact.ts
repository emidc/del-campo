// T-0053 — Interlocutores del siniestro (0018_siniestro_interlocutores.sql). Cada uno tiene
// rol, nombre, contacto, responsable interno, último contacto y pendiente; lo que cambia
// queda en la historia de la gestión (evento INTERLOCUTOR). Desde 0054 puede apuntar a una
// Party de la base (el cliente, uno de sus contactos o un proveedor) y entonces trae sus
// teléfonos y correos. Corren con el Ejecutor que les dan: desde la app, la transacción
// restringida de `conDatos`, donde RLS decide.

import type postgres from 'postgres'

import type { ProviderCategory } from './provider.ts'
import { PROVIDER_CATEGORIES, partyNameSql } from './provider.ts'

type QueryExecutor = postgres.Sql | postgres.TransactionSql

export const CLAIM_CONTACT_ROLES = [
  'CLIENTE',
  'COMPANIA',
  'GESTOR',
  'PERITO',
  'TALLER',
  'LIQUIDADOR',
  'ABOGADO',
  'TERCERO',
  'OTRO',
] as const
export type ClaimContactRole = (typeof CLAIM_CONTACT_ROLES)[number]

export const CLAIM_CONTACT_ROLE_LABELS: Readonly<Record<ClaimContactRole, string>> = {
  CLIENTE: 'Cliente',
  COMPANIA: 'Compañía',
  GESTOR: 'Gestor',
  PERITO: 'Perito',
  TALLER: 'Taller',
  LIQUIDADOR: 'Liquidador',
  ABOGADO: 'Abogado',
  TERCERO: 'Tercero',
  OTRO: 'Otro',
}

export interface ClaimContact {
  readonly id: string
  readonly role: ClaimContactRole
  readonly name: string
  /** La Party de la base a la que apunta, si la hay. */
  readonly partyId: string | null
  /** Sus teléfonos y correos vigentes. */
  readonly phones: readonly string[]
  readonly emails: readonly string[]
  readonly contact: string | null
  readonly assignedUserId: string | null
  readonly assignedEmail: string | null
  readonly assignedToMe: boolean
  readonly lastContactOn: string | null
  /** `null`: no hace falta intervenir. */
  readonly pending: string | null
}

export interface NewClaimContact {
  readonly role: ClaimContactRole
  /** Una Party de la base; el nombre, si queda vacío, es el suyo. */
  readonly partyId: string | null
  readonly name: string
  readonly contact: string | null
  readonly assignedUserId: string | null
  readonly pending: string | null
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const limpio = (valor: string | null): string | null => {
  const t = valor?.trim() ?? ''
  return t === '' ? null : t
}

const anotar = async (sql: QueryExecutor, caseId: string, body: string): Promise<void> => {
  await sql`
    insert into service_case_event (service_case_id, kind, body, author_user_id)
    values (${caseId}, 'INTERLOCUTOR', ${body}, authz.usuario())
  `
  await sql`update service_case set updated_at = now() where id = ${caseId}`
}

export const listClaimContacts = async (sql: QueryExecutor, caseId: string): Promise<ClaimContact[]> => {
  if (!UUID.test(caseId)) return []
  const rows = await sql<
    {
      id: string
      role: ClaimContactRole
      name: string
      party_id: string | null
      phones: string[]
      emails: string[]
      contact: string | null
      assigned_user_id: string | null
      assigned_email: string | null
      assigned_to_me: boolean
      last_contact_on: string | null
      pending: string | null
    }[]
  >`
    select k.id, k.role, k.name, k.party_id, k.contact, k.assigned_user_id,
      coalesce((
        select array_agg(cp.value order by cp.is_primary desc, cp.created_at) from contact_point cp
        where cp.party_id = k.party_id and cp.channel <> 'EMAIL' and cp.status = 'ACTIVE' and (cp.valid_to is null or cp.valid_to > now())
      ), '{}') as phones,
      coalesce((
        select array_agg(cp.value order by cp.is_primary desc, cp.created_at) from contact_point cp
        where cp.party_id = k.party_id and cp.channel = 'EMAIL' and cp.status = 'ACTIVE' and (cp.valid_to is null or cp.valid_to > now())
      ), '{}') as emails,
      authz.correo_integrante(k.assigned_user_id) as assigned_email,
      coalesce(k.assigned_user_id = authz.usuario(), false) as assigned_to_me,
      to_char(k.last_contact_on, 'YYYY-MM-DD') as last_contact_on, k.pending
    from service_case_contact k
    where k.service_case_id = ${caseId}
    order by array_position(${CLAIM_CONTACT_ROLES}::text[], k.role), k.created_at
  `
  return rows.map((r) => ({
    id: r.id,
    role: r.role,
    name: r.name,
    partyId: r.party_id,
    phones: r.phones,
    emails: r.emails,
    contact: r.contact,
    assignedUserId: r.assigned_user_id,
    assignedEmail: r.assigned_email,
    assignedToMe: r.assigned_to_me,
    lastContactOn: r.last_contact_on,
    pending: r.pending,
  }))
}

/** Suma un interlocutor al siniestro. Devuelve su id. */
export const addClaimContact = async (sql: QueryExecutor, caseId: string, input: NewClaimContact): Promise<string> => {
  let name = input.name.trim()
  if (input.partyId !== null) {
    if (!UUID.test(input.partyId)) throw new Error('contacto inexistente')
    const [p] = await sql<{ name: string }[]>`
      select ${partyNameSql(sql)} as name
      from party p
      left join person_profile pp on pp.party_id = p.id
      left join organization_profile op on op.party_id = p.id
      where p.id = ${input.partyId} and p.status = 'ACTIVE'`
    if (p === undefined) throw new Error('contacto inexistente o fuera de alcance')
    if (name === '') name = p.name.slice(0, 200)
  }
  if (name === '') throw new Error('falta el nombre del interlocutor')
  const [row] = await sql<{ id: string }[]>`
    insert into service_case_contact (service_case_id, role, name, party_id, contact, assigned_user_id, pending)
    values (${caseId}, ${input.role}, ${name}, ${input.partyId}, ${limpio(input.contact)}, ${input.assignedUserId}, ${limpio(input.pending)})
    returning id
  `
  if (row === undefined) throw new Error('el interlocutor no se creó')
  await anotar(sql, caseId, `Sumó a ${CLAIM_CONTACT_ROLE_LABELS[input.role]}: ${name}`)
  return row.id
}

const leer = async (sql: QueryExecutor, contactId: string) => {
  const [k] = await sql<
    { service_case_id: string; role: ClaimContactRole; name: string; assigned_user_id: string | null; pending: string | null }[]
  >`
    select service_case_id, role, name, assigned_user_id, pending
    from service_case_contact where id = ${contactId} for update
  `
  if (k === undefined) throw new Error('interlocutor inexistente o fuera de alcance')
  return k
}

/**
 * Registra un contacto de hoy con un comentario opcional y, si viene, el nuevo pendiente
 * (cadena vacía: ya no hace falta intervenir).
 */
export const recordClaimContact = async (
  sql: QueryExecutor,
  contactId: string,
  note: string | null,
  pending: string | null | undefined,
): Promise<void> => {
  const k = await leer(sql, contactId)
  const nuevo = pending === undefined ? k.pending : limpio(pending)
  await sql`
    update service_case_contact
    set last_contact_on = current_date, pending = ${nuevo}, updated_at = now()
    where id = ${contactId}
  `
  const texto = limpio(note)
  await anotar(
    sql,
    k.service_case_id,
    `Contacto con ${CLAIM_CONTACT_ROLE_LABELS[k.role]} ${k.name}${texto === null ? '' : `: ${texto}`}` +
      (nuevo === k.pending ? '' : ` · Pendiente: ${nuevo ?? 'sin intervención'}`),
  )
}

/** Cambia el pendiente y el responsable interno de un interlocutor. */
export const updateClaimContact = async (
  sql: QueryExecutor,
  contactId: string,
  change: { readonly pending: string | null; readonly assignedUserId: string | null },
): Promise<void> => {
  const k = await leer(sql, contactId)
  const pending = limpio(change.pending)
  if (pending === k.pending && change.assignedUserId === k.assigned_user_id) return
  await sql`
    update service_case_contact
    set pending = ${pending}, assigned_user_id = ${change.assignedUserId}, updated_at = now()
    where id = ${contactId}
  `
  const partes: string[] = []
  if (pending !== k.pending) partes.push(`pendiente: ${pending ?? 'sin intervención'}`)
  if (change.assignedUserId !== k.assigned_user_id) {
    const [d] = await sql<{ email: string | null }[]>`select authz.correo_integrante(${change.assignedUserId}::uuid) as email`
    partes.push(`responsable: ${d?.email ?? 'nadie'}`)
  }
  await anotar(sql, k.service_case_id, `${CLAIM_CONTACT_ROLE_LABELS[k.role]} ${k.name}, ${partes.join(', ')}`)
}

/** Una Party que se puede sumar como interlocutor: del lado del cliente o un proveedor. */
export interface ClaimContactCandidate {
  readonly partyId: string
  readonly name: string
  /** `null`: el cliente o uno de sus contactos. */
  readonly category: ProviderCategory | null
}

/**
 * A quién se puede sumar como interlocutor de un siniestro: el cliente, sus contactos (las
 * personas de la empresa, o las empresas de la persona) y los proveedores vigentes.
 */
export const listClaimContactCandidates = async (sql: QueryExecutor, caseId: string): Promise<ClaimContactCandidate[]> => {
  if (!UUID.test(caseId)) return []
  return sql<ClaimContactCandidate[]>`
    with caso as (select party_id from service_case where id = ${caseId}),
    del_cliente as (
      select party_id as id, 0 as orden from caso
      union
      select om.person_party_id, 1 from organization_membership om, caso
      where om.organization_party_id = caso.party_id and om.valid_to is null
      union
      select om.organization_party_id, 1 from organization_membership om, caso
      where om.person_party_id = caso.party_id and om.valid_to is null
    ),
    todos as (
      select d.id, d.orden, null::text as category from del_cliente d
      union all
      select r.party_id, 2, r.provider_category from party_role r
      where r.role = 'PROVEEDOR' and r.valid_to is null and r.party_id not in (select id from del_cliente)
    )
    select "partyId", name, category from (
      select p.id as "partyId", ${partyNameSql(sql)} as name, t.category, t.orden
      from todos t
      join party p on p.id = t.id and p.status = 'ACTIVE' and p.merged_into_party_id is null
      left join person_profile pp on pp.party_id = p.id
      left join organization_profile op on op.party_id = p.id
    ) s
    order by s.orden, array_position(${PROVIDER_CATEGORIES}::text[], s.category), lower(s.name), s."partyId"`
}
