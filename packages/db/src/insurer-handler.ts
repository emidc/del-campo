// Gestores de cada compañía (0067_gestores_de_compania.sql): nombre, teléfono y mail de quien
// lleva los siniestros en la compañía. La ficha de la compañía los lista y sugiere los que ya
// aparecen como interlocutores o en los correos de sus siniestros. Corren con el Ejecutor que
// les dan: desde la app, la transacción restringida de `conDatos`, donde RLS decide.

import type postgres from 'postgres'

type QueryExecutor = postgres.Sql | postgres.TransactionSql

export interface InsurerHandler {
  readonly id: string
  readonly name: string
  readonly phone: string | null
  readonly email: string | null
}

export interface InsurerHandlerInput {
  readonly name: string
  readonly phone: string
  readonly email: string
}

export interface InsurerHandlerData {
  readonly name: string
  readonly phone: string | null
  readonly email: string | null
}

export type InsurerHandlerProblem = 'nombre' | 'telefono' | 'mail'

export type CleanInsurerHandlerResult =
  | { readonly kind: 'ok'; readonly data: InsurerHandlerData }
  | { readonly kind: 'invalid'; readonly problem: InsurerHandlerProblem }

const unaLinea = (texto: string): string => texto.replace(/\s+/g, ' ').trim()

const MAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const MAIL_EN_TEXTO = /[^\s<>()[\]·;,:"']+@[^\s<>()[\]·;,:"']+\.[^\s<>()[\]·;,:"']+/g
const DIGITOS = /\d/g

/** Un teléfono tiene al menos seis dígitos; puede llevar +, espacios, guiones, paréntesis e «int.». */
const esTelefono = (texto: string): boolean => (texto.match(DIGITOS)?.length ?? 0) >= 6 && /^[\d\s+()./-]+(\s*(int\.?|interno)\s*\d+)?$/i.test(texto)

/** Los datos como se guardan, o qué falta. El mail queda en minúsculas. */
export const cleanInsurerHandler = (input: InsurerHandlerInput): CleanInsurerHandlerResult => {
  const name = unaLinea(input.name)
  if (name === '' || name.length > 120) return { kind: 'invalid', problem: 'nombre' }
  const phone = unaLinea(input.phone)
  if (phone !== '' && (phone.length > 60 || !esTelefono(phone))) return { kind: 'invalid', problem: 'telefono' }
  const email = input.email.trim().toLowerCase()
  if (email !== '' && (email.length > 200 || !MAIL.test(email))) return { kind: 'invalid', problem: 'mail' }
  return { kind: 'ok', data: { name, phone: phone === '' ? null : phone, email: email === '' ? null : email } }
}

/** Los gestores de una compañía, por nombre. */
export const listInsurerHandlers = async (sql: QueryExecutor, partyId: string): Promise<InsurerHandler[]> =>
  sql<InsurerHandler[]>`
    select id, name, phone, email from insurer_handler
    where party_id = ${partyId}
    order by lower(name), created_at, id`

export interface HandlersOfClaim {
  /** La ficha de la compañía del siniestro; `null` sin compañía cargada. */
  readonly company: { readonly partyId: string; readonly name: string } | null
  readonly handlers: InsurerHandler[]
}

/** La compañía de un siniestro y sus gestores, para elegir al interlocutor «Gestor». */
export const listHandlersOfClaim = async (sql: QueryExecutor, caseId: string): Promise<HandlersOfClaim> => {
  const [compania] = await sql<{ partyId: string; name: string }[]>`
    select i.organization_party_id as "partyId", coalesce(nullif(btrim(p.display_name_cache), ''), i.canonical_name) as name
    from claim c join insurer i on i.id = c.insurer_id join party p on p.id = i.organization_party_id
    where c.service_case_id = ${caseId}`
  if (compania === undefined) return { company: null, handlers: [] }
  return { company: compania, handlers: await listInsurerHandlers(sql, compania.partyId) }
}

export type SaveInsurerHandlerResult = 'guardado' | 'repetido' | 'inexistente'

/** Suma un gestor. `repetido` si ese mail ya está cargado en la compañía. */
export const addInsurerHandler = async (sql: QueryExecutor, partyId: string, data: InsurerHandlerData): Promise<SaveInsurerHandlerResult> => {
  const filas = await sql`
    insert into insurer_handler (party_id, name, phone, email, created_by_user_id)
    values (${partyId}, ${data.name}, ${data.phone}, ${data.email}, authz.usuario())
    on conflict (party_id, email) where email is not null do nothing
    returning id`
  return filas.length === 1 ? 'guardado' : 'repetido'
}

/** Cambia los datos de un gestor. `inexistente` si no es de esa compañía; `repetido` si otro ya tiene ese mail. */
export const updateInsurerHandler = async (sql: QueryExecutor, partyId: string, id: string, data: InsurerHandlerData): Promise<SaveInsurerHandlerResult> => {
  if (data.email !== null) {
    const otro = await sql`select 1 from insurer_handler where party_id = ${partyId} and email = ${data.email} and id <> ${id}`
    if (otro.length > 0) return 'repetido'
  }
  const filas = await sql`
    update insurer_handler
    set name = ${data.name}, phone = ${data.phone}, email = ${data.email},
      updated_by_user_id = authz.usuario(), updated_at = clock_timestamp()
    where id = ${id} and party_id = ${partyId}
    returning id`
  return filas.length === 1 ? 'guardado' : 'inexistente'
}

/** Borra el gestor para siempre. `false` si no era de esa compañía. */
export const deleteInsurerHandler = async (sql: QueryExecutor, partyId: string, id: string): Promise<boolean> => {
  const filas = await sql`delete from insurer_handler where id = ${id} and party_id = ${partyId} returning id`
  if (filas.length !== 1) return false
  await sql`
    insert into audit_event (actor_user_id, origin, action, object_type, object_id, outcome)
    values (authz.usuario(), 'app', 'insurer_handler.delete', 'insurer_handler', ${id}, 'ok')`
  return true
}

// ── Sugerencias ────────────────────────────────────────────────────────────────────────────

/** Casillas gratuitas: no dicen de qué compañía es quien escribe. */
export const FREE_MAIL_DOMAINS = [
  'gmail.com',
  'hotmail.com',
  'hotmail.com.ar',
  'outlook.com',
  'outlook.com.ar',
  'live.com',
  'live.com.ar',
  'yahoo.com',
  'yahoo.com.ar',
  'icloud.com',
] as const

/** Un interlocutor «Gestor» o «Compañía» de un siniestro de la compañía. */
export interface HandlerFromClaimContact {
  readonly name: string
  readonly contact: string | null
  /** Los de su ficha, si apunta a una Party que no es la compañía. */
  readonly emails: readonly string[]
  readonly phones: readonly string[]
  readonly caseId: string
  readonly at: Date
}

/** Una dirección de los correos de los siniestros de la compañía, del dominio de la compañía. */
export interface HandlerFromEmail {
  readonly email: string
  /** El nombre con el que firmó su último correo, si escribió. */
  readonly name: string | null
  readonly caseIds: readonly string[]
  readonly lastAt: Date
}

export interface InsurerHandlerSuggestion {
  readonly name: string
  readonly phone: string | null
  readonly email: string | null
  /** En cuántos siniestros aparece. */
  readonly claims: number
  readonly lastSeen: Date
  readonly fromClaimContacts: boolean
  readonly fromEmails: boolean
}

const normal = (texto: string): string =>
  unaLinea(texto)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()

/** «juan.perez» → «Juan Perez»: el nombre cuando la dirección nunca escribió. */
export const nameFromAddress = (email: string): string =>
  (email.split('@')[0] ?? email)
    .split(/[._-]+/)
    .filter((parte) => parte !== '')
    .map((parte) => parte.charAt(0).toUpperCase() + parte.slice(1))
    .join(' ')

/** Separa un contacto escrito a mano en sus mails y sus teléfonos. */
export const splitContact = (contacto: string | null): { emails: string[]; phones: string[] } => {
  const texto = contacto ?? ''
  const emails = (texto.match(MAIL_EN_TEXTO) ?? []).map((m) => m.toLowerCase())
  const resto = texto.replace(MAIL_EN_TEXTO, ' ')
  const phones = resto
    .split(/[·;,/|]+|\s{2,}/)
    .map(unaLinea)
    .filter(esTelefono)
  return { emails, phones }
}

interface Acumulado {
  name: string
  nameFromMail: boolean
  phone: string | null
  email: string | null
  casos: Set<string>
  lastSeen: Date
  fromClaimContacts: boolean
  fromEmails: boolean
}

/**
 * Junta interlocutores y direcciones en una sugerencia por persona: por mail y, si no hay, por
 * nombre. Deja afuera a los ya cargados (mismo mail o mismo nombre) y al interlocutor que es
 * sólo el nombre de la compañía. Primero los que traen mail o teléfono, después los que
 * aparecen en más siniestros.
 */
export const mergeHandlerSuggestions = (
  companyName: string,
  contactos: readonly HandlerFromClaimContact[],
  correos: readonly HandlerFromEmail[],
  cargados: readonly Pick<InsurerHandler, 'name' | 'email'>[],
  tope = 30,
): InsurerHandlerSuggestion[] => {
  const porMail = new Map<string, Acumulado>()
  const porNombre = new Map<string, Acumulado>()
  const compania = normal(companyName)

  const sumar = (a: Acumulado, casos: Iterable<string>, en: Date): void => {
    for (const c of casos) a.casos.add(c)
    if (en > a.lastSeen) a.lastSeen = en
  }

  for (const k of contactos) {
    const partes = splitContact(k.contact)
    const email = [...k.emails.map((m) => m.toLowerCase()), ...partes.emails].find((m) => MAIL.test(m)) ?? null
    const phone = [...k.phones, ...partes.phones][0] ?? null
    const name = unaLinea(k.name)
    if (normal(name) === compania && email === null && phone === null) continue
    const existente = (email === null ? undefined : porMail.get(email)) ?? porNombre.get(normal(name))
    if (existente === undefined) {
      const nuevo: Acumulado = {
        name,
        nameFromMail: false,
        phone,
        email,
        casos: new Set([k.caseId]),
        lastSeen: k.at,
        fromClaimContacts: true,
        fromEmails: false,
      }
      if (email !== null) porMail.set(email, nuevo)
      porNombre.set(normal(name), nuevo)
      continue
    }
    sumar(existente, [k.caseId], k.at)
    existente.phone ??= phone
    if (existente.email === null && email !== null) {
      existente.email = email
      porMail.set(email, existente)
    }
  }

  for (const c of correos) {
    const email = c.email.toLowerCase()
    const existente = porMail.get(email) ?? (c.name === null ? undefined : porNombre.get(normal(c.name)))
    if (existente === undefined) {
      const nuevo: Acumulado = {
        name: c.name === null ? nameFromAddress(email) : unaLinea(c.name),
        nameFromMail: c.name === null,
        phone: null,
        email,
        casos: new Set(c.caseIds),
        lastSeen: c.lastAt,
        fromClaimContacts: false,
        fromEmails: true,
      }
      porMail.set(email, nuevo)
      porNombre.set(normal(nuevo.name), nuevo)
      continue
    }
    sumar(existente, c.caseIds, c.lastAt)
    existente.fromEmails = true
    if (existente.email === null) {
      existente.email = email
      porMail.set(email, existente)
    }
  }

  const mailsCargados = new Set(cargados.flatMap((h) => (h.email === null ? [] : [h.email.toLowerCase()])))
  const nombresCargados = new Set(cargados.map((h) => normal(h.name)))
  const unicos = new Set([...porMail.values(), ...porNombre.values()])
  return [...unicos]
    .filter((a) => !(a.email !== null && mailsCargados.has(a.email)) && !nombresCargados.has(normal(a.name)))
    .sort(
      (x, y) =>
        Number(y.email !== null || y.phone !== null) - Number(x.email !== null || x.phone !== null) ||
        y.casos.size - x.casos.size ||
        y.lastSeen.getTime() - x.lastSeen.getTime() ||
        x.name.localeCompare(y.name, 'es'),
    )
    .slice(0, tope)
    .map((a) => ({
      name: a.name.slice(0, 120),
      phone: a.phone === null ? null : a.phone.slice(0, 60),
      email: a.email,
      claims: a.casos.size,
      lastSeen: a.lastSeen,
      fromClaimContacts: a.fromClaimContacts,
      fromEmails: a.fromEmails,
    }))
}

/**
 * Lo que la base sabe de los gestores de una compañía: los interlocutores «Gestor» y «Compañía»
 * de sus siniestros, y las direcciones de los correos de sus siniestros que son del dominio de
 * la compañía. Un dominio es de la compañía si más de la mitad de los siniestros en que
 * aparece son suyos: así quedan afuera los estudios liquidadores, que trabajan para varias.
 * Nunca las del equipo, las casillas gratuitas ni una dirección cargada en otra ficha.
 */
export const suggestInsurerHandlers = async (
  sql: QueryExecutor,
  partyId: string,
  teamDomains: readonly string[],
): Promise<InsurerHandlerSuggestion[]> => {
  const [compania] = await sql<{ name: string }[]>`select coalesce(display_name_cache, '') as name from party where id = ${partyId}`
  if (compania === undefined) return []
  const contactos = await sql<{ name: string; contact: string | null; emails: string[]; phones: string[]; caseId: string; at: Date }[]>`
    select k.name, k.contact, k.service_case_id as "caseId", k.created_at as at,
      coalesce((
        select array_agg(cp.value order by cp.is_primary desc, cp.created_at) from contact_point cp
        where cp.party_id = k.party_id and k.party_id <> ${partyId} and cp.channel = 'EMAIL' and cp.status = 'ACTIVE'
          and (cp.valid_to is null or cp.valid_to > now())
      ), '{}') as emails,
      coalesce((
        select array_agg(cp.value order by cp.is_primary desc, cp.created_at) from contact_point cp
        where cp.party_id = k.party_id and k.party_id <> ${partyId} and cp.channel <> 'EMAIL' and cp.status = 'ACTIVE'
          and (cp.valid_to is null or cp.valid_to > now())
      ), '{}') as phones
    from service_case_contact k
    join claim c on c.service_case_id = k.service_case_id
    join insurer i on i.id = c.insurer_id
    where i.organization_party_id = ${partyId} and k.role in ('GESTOR', 'COMPANIA')`
  const correos = await sql<{ email: string; name: string | null; caseIds: string[]; lastAt: Date }[]>`
    with direcciones as (
      select t.service_case_id as caso, lower(btrim(d.direccion)) as direccion, m.sent_at,
        case when lower(btrim(m.from_address)) = lower(btrim(d.direccion)) then nullif(btrim(m.from_name), '') end as nombre,
        i.organization_party_id = ${partyId} as propia
      from communication.email_thread t
      join communication.email_message m on m.email_thread_id = t.id
      join claim c on c.service_case_id = t.service_case_id
      left join insurer i on i.id = c.insurer_id
      cross join lateral unnest(array[m.from_address] || m.to_addresses || m.cc_addresses) as d (direccion)
      where t.service_case_id is not null and t.removed_at is null and d.direccion like '%@%'
    ),
    dominios as (
      select split_part(direccion, '@', 2) as dominio,
        count(distinct caso) filter (where propia) as propios, count(distinct caso) as todos
      from direcciones group by 1
    )
    select d.direccion as email,
      (array_agg(d.nombre order by d.sent_at desc) filter (where d.nombre is not null))[1] as name,
      array_agg(distinct d.caso) as "caseIds", max(d.sent_at) as "lastAt"
    from direcciones d
    join dominios o on o.dominio = split_part(d.direccion, '@', 2)
    where d.propia and o.propios * 2 > o.todos
      and o.dominio <> all (${[...teamDomains, ...FREE_MAIL_DOMAINS]}::text[])
      and not exists (
        select 1 from contact_point cp
        where cp.channel = 'EMAIL' and lower(btrim(cp.value)) = d.direccion and cp.party_id <> ${partyId})
      and not exists (select 1 from communication.mailbox b where lower(b.email_address) = d.direccion)
    group by d.direccion`
  return mergeHandlerSuggestions(compania.name, contactos, correos, await listInsurerHandlers(sql, partyId))
}
