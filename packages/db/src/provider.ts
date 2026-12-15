// Proveedores (0054_proveedores.sql): compañías de seguro, estudios liquidadores, de riesgo
// y de abogados, talleres y otros. Un proveedor es una Party con un `party_role` PROVEEDOR
// vigente y su categoría; no se lista entre los clientes. Las aseguradoras son proveedores de
// categoría Compañía y se suman desde su catálogo, no desde acá. Corren con el Ejecutor que les
// dan: desde la app, la transacción restringida de `conDatos`, donde RLS decide.

import type postgres from 'postgres'

import { addContactPoint, cleanContact } from './contact-point.ts'
import type { PartyEditResult } from './party-edit.ts'
import { properName } from './text-format.ts'

type QueryExecutor = postgres.Sql | postgres.TransactionSql

export const PROVIDER_CATEGORIES = ['COMPANIA', 'LIQUIDADOR', 'ESTUDIO_DE_RIESGO', 'ABOGADOS', 'TALLER', 'OTRO'] as const
export type ProviderCategory = (typeof PROVIDER_CATEGORIES)[number]

export const PROVIDER_CATEGORY_LABELS: Readonly<Record<ProviderCategory, string>> = {
  COMPANIA: 'Compañía de seguros',
  LIQUIDADOR: 'Estudio liquidador',
  ESTUDIO_DE_RIESGO: 'Estudio de riesgo',
  ABOGADOS: 'Estudio de abogados',
  TALLER: 'Taller mecánico',
  OTRO: 'Otro',
}

/** Las que el equipo carga a mano: una compañía entra por el catálogo de aseguradoras. */
export const MANUAL_PROVIDER_CATEGORIES = PROVIDER_CATEGORIES.filter((c) => c !== 'COMPANIA')

export const isProviderCategory = (valor: unknown): valor is ProviderCategory =>
  typeof valor === 'string' && (PROVIDER_CATEGORIES as readonly string[]).includes(valor)

/** El nombre de una Party para mostrar: la aseguradora, la empresa o la persona. */
export const partyNameSql = (sql: QueryExecutor) => sql`
  coalesce(
    (select i.canonical_name from insurer i where i.organization_party_id = p.id order by i.canonical_name limit 1),
    op.trade_name,
    op.legal_name,
    nullif(concat_ws(' ', pp.first_name, pp.last_name), ''),
    p.display_name_cache,
    'sin nombre'
  )`

export interface ProviderListItem {
  readonly partyId: string
  readonly name: string
  readonly category: ProviderCategory
  readonly phones: readonly string[]
  readonly emails: readonly string[]
}

export interface ProviderList {
  readonly providers: readonly ProviderListItem[]
  readonly total: number
}

/** Los proveedores vigentes, por categoría y nombre. Filtra por nombre. */
export const listProviders = async (
  sql: QueryExecutor,
  text: string,
  limit: number,
  category: ProviderCategory | null = null,
): Promise<ProviderList> => {
  const needle = text.trim()
  const pattern = `%${needle.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
  const filas = await sql<(ProviderListItem & { total: number })[]>`
    select * , (count(*) over ())::int as total from (
      select p.id as "partyId", ${partyNameSql(sql)} as name, r.provider_category as category,
        coalesce((
          select array_agg(cp.value order by cp.is_primary desc, cp.created_at)
          from contact_point cp
          where cp.party_id = p.id and cp.channel <> 'EMAIL' and cp.status = 'ACTIVE' and (cp.valid_to is null or cp.valid_to > now())
        ), '{}') as phones,
        coalesce((
          select array_agg(cp.value order by cp.is_primary desc, cp.created_at)
          from contact_point cp
          where cp.party_id = p.id and cp.channel = 'EMAIL' and cp.status = 'ACTIVE' and (cp.valid_to is null or cp.valid_to > now())
        ), '{}') as emails
      from party_role r
      join party p on p.id = r.party_id
      left join person_profile pp on pp.party_id = p.id
      left join organization_profile op on op.party_id = p.id
      where r.role = 'PROVEEDOR' and r.valid_to is null and p.status = 'ACTIVE' and p.merged_into_party_id is null
        and (${category}::text is null or r.provider_category = ${category})
    ) s
    where ${needle} = '' or s.name ilike ${pattern}
    order by array_position(${PROVIDER_CATEGORIES}::text[], s.category), lower(s.name), s."partyId"
    limit ${limit}`
  return {
    providers: filas.map(({ total: _total, ...p }) => p),
    total: filas[0]?.total ?? 0,
  }
}

export interface ProviderStatus {
  readonly category: ProviderCategory
  /** Es una aseguradora del catálogo: su categoría no cambia. */
  readonly insurer: boolean
}

/** Si la Party es proveedor hoy y de qué categoría; `null` si no lo es. */
export const getProviderStatus = async (sql: QueryExecutor, partyId: string): Promise<ProviderStatus | null> => {
  const [fila] = await sql<{ category: ProviderCategory; insurer: boolean }[]>`
    select r.provider_category as category,
      exists (select 1 from insurer i where i.organization_party_id = r.party_id) as insurer
    from party_role r
    where r.party_id = ${partyId} and r.role = 'PROVEEDOR' and r.valid_to is null`
  return fila ?? null
}

export interface NewProvider {
  readonly category: ProviderCategory
  readonly name: string
  readonly phone: string
  readonly email: string
}

export type NewProviderResult = { readonly kind: 'ok'; readonly partyId: string } | { readonly kind: 'invalid'; readonly message: string }

/** Crea el proveedor como empresa, con su teléfono y su mail si vienen. */
export const createProvider = async (sql: QueryExecutor, datos: NewProvider): Promise<NewProviderResult> => {
  if (!(MANUAL_PROVIDER_CATEGORIES as readonly string[]).includes(datos.category))
    return { kind: 'invalid', message: 'Elegí una categoría de la lista.' }
  const nombre = properName(datos.name)
  if (nombre === '') return { kind: 'invalid', message: 'Cargá el nombre del proveedor.' }
  if (nombre.length > 160) return { kind: 'invalid', message: 'El nombre es demasiado largo.' }
  const telefono = datos.phone.trim() === '' ? null : cleanContact('PHONE', datos.phone)
  if (telefono === null && datos.phone.trim() !== '') return { kind: 'invalid', message: 'El teléfono va con característica, por ejemplo 261 555 0101.' }
  const mail = datos.email.trim() === '' ? null : cleanContact('EMAIL', datos.email)
  if (mail === null && datos.email.trim() !== '') return { kind: 'invalid', message: 'El mail va con la forma nombre@dominio.com.' }
  const [party] = await sql<{ id: string }[]>`
    insert into party (kind, display_name_cache) values ('ORGANIZATION', ${nombre}) returning id`
  if (party === undefined) throw new Error('el proveedor no se guardó')
  await sql`insert into organization_profile (party_id, legal_name) values (${party.id}, ${nombre})`
  await sql`
    insert into party_role (party_id, role, provider_category, created_by_user_id)
    values (${party.id}, 'PROVEEDOR', ${datos.category}, authz.usuario())`
  if (telefono !== null) await addContactPoint(sql, party.id, 'PHONE', telefono)
  if (mail !== null) await addContactPoint(sql, party.id, 'EMAIL', mail)
  await sql`
    insert into audit_event (actor_user_id, origin, action, object_type, object_id, outcome)
    values (authz.usuario(), 'app', 'party.create_provider', 'party', ${party.id}, 'ok')`
  return { kind: 'ok', partyId: party.id }
}

/** Cambia la categoría de un proveedor. Una aseguradora sigue siendo Compañía. */
export const updateProviderCategory = async (sql: QueryExecutor, partyId: string, category: string): Promise<PartyEditResult> => {
  if (!isProviderCategory(category) || category === 'COMPANIA') return { kind: 'invalid', message: 'Elegí una categoría de la lista.' }
  const actual = await getProviderStatus(sql, partyId)
  if (actual === null) return { kind: 'not_found' }
  if (actual.insurer) return { kind: 'invalid', message: 'Una aseguradora del catálogo es siempre Compañía de seguros.' }
  await sql`
    update party_role set provider_category = ${category}
    where party_id = ${partyId} and role = 'PROVEEDOR' and valid_to is null`
  return { kind: 'ok' }
}
