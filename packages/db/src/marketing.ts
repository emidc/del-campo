// Vista Marketing (0060_marketing.sql). Lee la cartera tal como la ve la persona y guarda lo
// que el equipo marca: el permiso para ofertas, el seguimiento de una oportunidad, el umbral
// de «Aumento fuerte» y los momentos saludados por otro medio. Corre con el Ejecutor que le
// dan: desde la app, la transacción restringida de `conDatos`, donde RLS decide y
// `authz.usuario()` es quien actúa. Las reglas (qué es una oportunidad, quién está en riesgo,
// cada indicador) viven en `packages/api/src/marketing`, sobre lo que devuelve `marketingSnapshot`.

import type postgres from 'postgres'

type QueryExecutor = postgres.Sql | postgres.TransactionSql

export type OpportunityKind = 'RIESGO_SIN_TRANSFERIR' | 'EMPRESA_SIN_RC' | 'AUTO_SIN_HOGAR'
export type OpportunityStatus = 'OFRECIDA' | 'COTIZADA' | 'GANADA' | 'DESCARTADA'
export type ConsentChannel = 'EMAIL' | 'WHATSAPP' | 'TELEFONO' | 'PERSONAL'

export const OPPORTUNITY_KINDS: readonly OpportunityKind[] = ['RIESGO_SIN_TRANSFERIR', 'EMPRESA_SIN_RC', 'AUTO_SIN_HOGAR']
export const OPPORTUNITY_STATUSES: readonly OpportunityStatus[] = ['OFRECIDA', 'COTIZADA', 'GANADA', 'DESCARTADA']
export const CONSENT_CHANNELS: readonly ConsentChannel[] = ['EMAIL', 'WHATSAPP', 'TELEFONO', 'PERSONAL']

/** Una póliza vigente: versión abierta en estado Vigente y fin de vigencia desde hoy. */
export interface MarketingPolicy {
  readonly partyId: string
  readonly policyId: string
  readonly policyNumber: string
  readonly insurerName: string
  readonly productReference: string | null
  readonly termEndDate: string
  /** Cuándo se cargó en Broker OS. */
  readonly createdAt: Date
}

/** Un cliente: quien fue tomador de alguna póliza. */
export interface MarketingClient {
  readonly partyId: string
  readonly kind: 'PERSON' | 'ORGANIZATION'
  readonly name: string
  readonly birthDate: string | null
  /** El responsable de sus mensajes (0031), por su nombre. */
  readonly responsible: string | null
  /** Permiso para ofertas: `null` si no se pidió. */
  readonly consent: boolean | null
  readonly consentChannel: ConsentChannel | null
  readonly consentOn: string | null
  readonly doNotContact: boolean
  /** Cuándo se cargó su primera póliza en Broker OS, y si alguna renueva a otra. */
  readonly firstPolicyAt: Date | null
  readonly hasRenewal: boolean
  /** El último saludo de cumpleaños y la bienvenida, por cualquier canal y con cualquier póliza suya. */
  readonly lastBirthday: Date | null
  readonly welcomedAt: Date | null
  /** El inicio de vigencia más viejo de sus pólizas: desde cuándo es cliente. */
  readonly clientSince: string | null
  readonly lastAnniversary: Date | null
  readonly emails: readonly string[]
  readonly phones: readonly string[]
}

export interface MarketingOpportunity {
  readonly id: string
  readonly partyId: string
  readonly kind: OpportunityKind
  readonly riskItemId: string | null
  readonly status: OpportunityStatus
  readonly discardReason: string | null
  readonly wonPolicyId: string | null
  readonly offeredAt: Date | null
  readonly updatedAt: Date
  readonly updatedBy: string | null
}

/** Un ítem de la lista Transferencia sin póliza que lo cubra. */
export interface UntransferredItem {
  readonly itemId: string
  readonly partyId: string
  readonly code: string
  readonly risks: string | null
  readonly coverage: string | null
  readonly createdAt: Date
}

/** Una póliza que se perdió: anulada, o vencida sin renovar. */
export interface LostPolicy {
  readonly partyId: string
  readonly policyId: string
  readonly policyNumber: string
  readonly insurerName: string
  readonly productReference: string | null
  readonly reason: 'ANULADA' | 'NO_RENOVADA'
  readonly lostOn: string
}

/** Una renovación, con el premio de las dos pólizas para comparar el aumento. */
export interface RenewalPremium {
  readonly partyId: string
  readonly policyId: string
  readonly policyNumber: string
  readonly insurerName: string
  readonly productReference: string | null
  readonly termStartDate: string
  readonly premium: string | null
  readonly termDays: number
  readonly currency: string | null
  readonly previousPremium: string | null
  readonly previousTermDays: number
  readonly previousCurrency: string | null
}

export interface OpenClaim {
  readonly partyId: string
  readonly caseId: string
  readonly title: string
  readonly openedOn: string
}

/** Las pólizas que vencieron en los últimos 12 meses, por riesgo y compañía. */
export interface RenewalTally {
  readonly productReference: string | null
  readonly insurerName: string
  readonly expired: number
  readonly renewed: number
}

export interface MarketingSnapshot {
  readonly strongIncreasePct: number
  readonly policies: readonly MarketingPolicy[]
  readonly clients: readonly MarketingClient[]
  readonly opportunities: readonly MarketingOpportunity[]
  readonly untransferred: readonly UntransferredItem[]
  readonly lost: readonly LostPolicy[]
  readonly renewals: readonly RenewalPremium[]
  readonly claims: readonly OpenClaim[]
  readonly renewalTally: readonly RenewalTally[]
  /** Clientes con una póliza vigente hace un año, y cuántos de ellos la siguen teniendo. */
  readonly retention: { readonly before: number; readonly kept: number }
}

/** El umbral de aumento, si la persona no puede leer la configuración. */
const DEFAULT_INCREASE_PCT = 40

/** Ventana de «Póliza perdida» y de las renovaciones que se comparan. */
export const LOST_DAYS = 60

/** Lo que decide a quién llamar en una renovación: el umbral de aumento y las pólizas con un siniestro abierto. */
export const renewalCallSignals = async (sql: QueryExecutor): Promise<{ readonly strongIncreasePct: number; readonly openClaimPolicies: readonly string[] }> => {
  const [setting] = await sql<{ pct: number }[]>`select strong_increase_pct as pct from marketing_setting`
  const claims = await sql<{ id: string }[]>`
    select distinct policy_id as id from service_case
    where kind = 'SINIESTRO' and status <> 'CERRADA' and policy_id is not null`
  return { strongIncreasePct: setting?.pct ?? DEFAULT_INCREASE_PCT, openClaimPolicies: claims.map((c) => c.id) }
}

const ULTIMA_VERSION = (alias: string) => `
  select v.* from policy_version v where v.policy_id = ${alias}.id
  order by (v.effective_to is null) desc, v.version_number desc limit 1`

export const marketingSnapshot = async (sql: QueryExecutor, today: string): Promise<MarketingSnapshot> => {
  const [setting] = await sql<{ pct: number }[]>`select strong_increase_pct as pct from marketing_setting`

  const policies = await sql<MarketingPolicy[]>`
    select pv.holder_party_id as "partyId", p.id as "policyId", p.policy_number as "policyNumber",
           i.canonical_name as "insurerName", pv.product_reference as "productReference",
           to_char(pv.term_end_date, 'YYYY-MM-DD') as "termEndDate", p.created_at as "createdAt"
    from policy p
    join insurer i on i.id = p.insurer_id
    join lateral (${sql.unsafe(ULTIMA_VERSION('p'))}) pv on true
    where pv.effective_to is null and pv.status = 'ACTIVE' and pv.term_end_date >= ${today}::date
    order by pv.term_end_date, p.policy_number`

  const clients = await sql<(Omit<MarketingClient, 'emails' | 'phones'> & { emails: string[] | null; phones: string[] | null })[]>`
    with tomador as (
      select v.holder_party_id as party_id, min(p.created_at) as primera, bool_or(p.renewed_from_policy_id is not null) as renueva,
             min(v.term_start_date) as cliente_desde
      from policy p join policy_version v on v.policy_id = p.id
      group by v.holder_party_id
    ),
    momento as (
      select v.holder_party_id as party_id,
             max(d.sent_at) filter (where d.reason = 'CUMPLEANOS') as cumple,
             max(d.sent_at) filter (where d.reason = 'BIENVENIDA') as bienvenida,
             max(d.sent_at) filter (where d.reason = 'ANIVERSARIO') as aniversario
      from communication.policy_delivery d
      join policy_version v on v.policy_id = d.policy_id
      where d.reason in ('CUMPLEANOS', 'BIENVENIDA', 'ANIVERSARIO')
      group by v.holder_party_id
    )
    select pa.id as "partyId", pa.kind,
           coalesce(nullif(concat_ws(' ', pp.first_name, pp.last_name), ''), op.trade_name, op.legal_name, pa.display_name_cache, 'sin nombre') as name,
           to_char(pp.birth_date, 'YYYY-MM-DD') as "birthDate",
           authz.nombre_integrante(pa.message_owner_user_id) as responsible,
           m.offers_consent as consent, m.consent_channel as "consentChannel", to_char(m.consent_on, 'YYYY-MM-DD') as "consentOn",
           coalesce(m.do_not_contact, false) as "doNotContact",
           t.primera as "firstPolicyAt", t.renueva as "hasRenewal",
           mo.cumple as "lastBirthday", mo.bienvenida as "welcomedAt",
           to_char(t.cliente_desde, 'YYYY-MM-DD') as "clientSince", mo.aniversario as "lastAnniversary",
           (select array_agg(c.value order by c.is_primary desc, c.created_at) from contact_point c
            where c.party_id = pa.id and c.channel = 'EMAIL' and c.status = 'ACTIVE' and (c.valid_to is null or c.valid_to > now())) as emails,
           (select array_agg(c.value order by c.is_primary desc, c.created_at) from contact_point c
            where c.party_id = pa.id and c.channel in ('PHONE', 'WHATSAPP') and c.status = 'ACTIVE' and (c.valid_to is null or c.valid_to > now())) as phones
    from tomador t
    join party pa on pa.id = t.party_id
    left join person_profile pp on pp.party_id = pa.id
    left join organization_profile op on op.party_id = pa.id
    left join party_marketing m on m.party_id = pa.id
    left join momento mo on mo.party_id = pa.id
    where pa.status = 'ACTIVE'`

  const opportunities = await sql<MarketingOpportunity[]>`
    select o.id, o.party_id as "partyId", o.kind, o.risk_item_id as "riskItemId", o.status, o.discard_reason as "discardReason",
           o.won_policy_id as "wonPolicyId", o.offered_at as "offeredAt", o.updated_at as "updatedAt",
           authz.nombre_integrante(o.updated_by_user_id) as "updatedBy"
    from marketing_opportunity o`

  const untransferred = await sql<UntransferredItem[]>`
    select r.id as "itemId", r.party_id as "partyId", r.code, nullif(btrim(r.fields ->> 'riesgos'), '') as risks,
           nullif(btrim(r.fields ->> 'cobertura'), '') as coverage, r.created_at as "createdAt"
    from risk_item_current r
    where r.list = 'TRANSFERENCIA' and not r.retired and r.fields ->> 'estado' in ('No cubierto', 'Sin póliza')
    order by r.created_at, r.code`

  const lost = await sql<LostPolicy[]>`
    select * from (
      select pv.holder_party_id as "partyId", p.id as "policyId", p.policy_number as "policyNumber", i.canonical_name as "insurerName",
             pv.product_reference as "productReference",
             case when pv.status = 'CANCELLED' then 'ANULADA' else 'NO_RENOVADA' end as reason,
             to_char(case when pv.status = 'CANCELLED' then (
               select max(a.occurred_at)::date from audit_event a
               where a.object_type = 'policy' and a.object_id = p.id::text and a.action = 'policy.cancel'
             ) else pv.term_end_date end, 'YYYY-MM-DD') as "lostOn"
      from policy p
      join insurer i on i.id = p.insurer_id
      join lateral (${sql.unsafe(ULTIMA_VERSION('p'))}) pv on true
      where not exists (select 1 from policy s where s.renewed_from_policy_id = p.id)
        and (
          pv.status in ('CANCELLED', 'NOT_RENEWED')
          -- Una automática sin la nueva cargada suele estar renovada en la compañía: no cuenta.
          or (pv.status in ('ACTIVE', 'EXPIRED') and pv.renewal_mode = 'MANUAL' and pv.term_end_date < ${today}::date)
        )
    ) x
    where x."lostOn" is not null and x."lostOn"::date between ${today}::date - ${LOST_DAYS}::int and ${today}::date
    order by x."lostOn" desc`

  const renewals = await sql<RenewalPremium[]>`
    select sv.holder_party_id as "partyId", s.id as "policyId", s.policy_number as "policyNumber", i.canonical_name as "insurerName",
           sv.product_reference as "productReference", to_char(sv.term_start_date, 'YYYY-MM-DD') as "termStartDate",
           sv.premium::text as premium, (sv.term_end_date - sv.term_start_date) as "termDays", sv.currency,
           ov.premium::text as "previousPremium", (ov.term_end_date - ov.term_start_date) as "previousTermDays", ov.currency as "previousCurrency"
    from policy s
    join policy o on o.id = s.renewed_from_policy_id
    join insurer i on i.id = s.insurer_id
    join lateral (${sql.unsafe(ULTIMA_VERSION('s'))}) sv on true
    join lateral (${sql.unsafe(ULTIMA_VERSION('o'))}) ov on true
    where sv.term_start_date between ${today}::date - ${LOST_DAYS}::int and ${today}::date + ${LOST_DAYS}::int
      and sv.status is distinct from 'CANCELLED'
    order by sv.term_start_date`

  const claims = await sql<OpenClaim[]>`
    select c.party_id as "partyId", c.id as "caseId", c.title, to_char(c.created_at, 'YYYY-MM-DD') as "openedOn"
    from service_case c
    where c.kind = 'SINIESTRO' and c.status <> 'CERRADA'
    order by c.created_at`

  const renewalTally = await sql<RenewalTally[]>`
    select pv.product_reference as "productReference", i.canonical_name as "insurerName", count(*)::int as expired,
           count(*) filter (where exists (select 1 from policy s where s.renewed_from_policy_id = p.id))::int as renewed
    from policy p
    join insurer i on i.id = p.insurer_id
    join lateral (${sql.unsafe(ULTIMA_VERSION('p'))}) pv on true
    where pv.term_end_date >= ${today}::date - 365 and pv.term_end_date < ${today}::date and pv.status is distinct from 'CANCELLED'
    group by 1, 2`

  const [retention] = await sql<{ before: number; kept: number }[]>`
    with antes as (
      select distinct v.holder_party_id as party_id from policy_version v
      where v.term_start_date <= ${today}::date - 365 and v.term_end_date > ${today}::date - 365
    ),
    ahora as (
      select distinct pv.holder_party_id as party_id
      from policy p join lateral (${sql.unsafe(ULTIMA_VERSION('p'))}) pv on true
      where pv.effective_to is null and pv.status = 'ACTIVE' and pv.term_end_date >= ${today}::date
    )
    select (select count(*) from antes)::int as before,
           (select count(*) from antes a where a.party_id in (select party_id from ahora))::int as kept`

  return {
    strongIncreasePct: setting?.pct ?? DEFAULT_INCREASE_PCT,
    policies,
    clients: clients.map((c) => ({ ...c, emails: c.emails ?? [], phones: c.phones ?? [] })),
    opportunities,
    untransferred,
    lost,
    renewals,
    claims,
    renewalTally,
    retention: retention ?? { before: 0, kept: 0 },
  }
}

export interface ConsentInput {
  /** `null` borra el permiso: vuelve a «no se pidió». */
  readonly consent: boolean | null
  readonly channel: ConsentChannel | null
  readonly on: string | null
}

/** Guarda el permiso para ofertas. `false` si la persona no ve al cliente. */
export const saveConsent = async (sql: QueryExecutor, partyId: string, input: ConsentInput): Promise<boolean> => {
  const consent = input.consent
  const channel = consent === null ? null : input.channel
  const on = consent === null ? null : input.on
  const rows = await sql`
    insert into party_marketing (party_id, offers_consent, consent_channel, consent_on, updated_by_user_id)
    select ${partyId}, ${consent}, ${channel}, ${on}::date, authz.usuario()
    where authz.ve_cliente(${partyId}::uuid)
    on conflict (party_id) do update
    set offers_consent = excluded.offers_consent, consent_channel = excluded.consent_channel, consent_on = excluded.consent_on,
        updated_by_user_id = excluded.updated_by_user_id, updated_at = clock_timestamp()
    returning party_id`
  return rows.length > 0
}

/** Marca o desmarca «no contactar». `false` si la persona no ve al cliente. */
export const saveDoNotContact = async (sql: QueryExecutor, partyId: string, value: boolean): Promise<boolean> => {
  const rows = await sql`
    insert into party_marketing (party_id, do_not_contact, updated_by_user_id)
    select ${partyId}, ${value}, authz.usuario()
    where authz.ve_cliente(${partyId}::uuid)
    on conflict (party_id) do update
    set do_not_contact = excluded.do_not_contact, updated_by_user_id = excluded.updated_by_user_id, updated_at = clock_timestamp()
    returning party_id`
  return rows.length > 0
}

export interface OpportunityInput {
  readonly partyId: string
  readonly kind: OpportunityKind
  readonly riskItemId: string | null
  readonly status: OpportunityStatus
  readonly discardReason: string | null
  readonly wonPolicyId: string | null
}

/**
 * Guarda el estado de una oportunidad (la crea la primera vez). Al pasar a «Ofrecida» queda
 * la fecha de la oferta. `false` si la persona no ve al cliente.
 */
export const saveOpportunity = async (sql: QueryExecutor, input: OpportunityInput): Promise<boolean> => {
  const ofrecida = input.status === 'OFRECIDA'
  const rows = await sql`
    insert into marketing_opportunity (party_id, kind, risk_item_id, status, discard_reason, won_policy_id, offered_at, updated_by_user_id)
    select ${input.partyId}, ${input.kind}, ${input.riskItemId}, ${input.status}, ${input.discardReason}, ${input.wonPolicyId},
           case when ${ofrecida} then clock_timestamp() end, authz.usuario()
    where authz.ve_cliente(${input.partyId}::uuid)
    on conflict (party_id, kind, coalesce(risk_item_id, '00000000-0000-0000-0000-000000000000'::uuid)) do update
    set status = excluded.status, discard_reason = excluded.discard_reason, won_policy_id = excluded.won_policy_id,
        offered_at = coalesce(excluded.offered_at, marketing_opportunity.offered_at),
        updated_by_user_id = excluded.updated_by_user_id, updated_at = clock_timestamp()
    returning id`
  return rows.length > 0
}

/** La última oferta al cliente por otra oportunidad que no sea ésta, o `null`. */
export const lastOtherOffer = async (sql: QueryExecutor, partyId: string, kind: OpportunityKind, riskItemId: string | null): Promise<Date | null> => {
  const [fila] = await sql<{ en: Date | null }[]>`
    select max(offered_at) as en from marketing_opportunity
    where party_id = ${partyId}
      and not (kind = ${kind} and coalesce(risk_item_id, '00000000-0000-0000-0000-000000000000'::uuid)
               = coalesce(${riskItemId}::uuid, '00000000-0000-0000-0000-000000000000'::uuid))`
  return fila?.en ?? null
}

/** Cambia el umbral de «Aumento fuerte», en por ciento. */
export const saveStrongIncrease = async (sql: QueryExecutor, pct: number): Promise<boolean> => {
  const rows = await sql`
    update marketing_setting set strong_increase_pct = ${pct}, updated_by_user_id = authz.usuario(), updated_at = clock_timestamp()
    returning id`
  return rows.length > 0
}

/**
 * Registra un momento saludado por otro medio (teléfono, en persona), con una póliza del
 * cliente. `false` si la póliza no está.
 */
export const markMoment = async (sql: QueryExecutor, policyId: string, reason: 'CUMPLEANOS' | 'BIENVENIDA' | 'ANIVERSARIO'): Promise<boolean> => {
  const [poliza] = await sql<{ id: string }[]>`select id from policy where id = ${policyId}`
  if (poliza === undefined) return false
  await sql`
    insert into communication.policy_delivery (policy_id, reason, channel, recipient, sent_by_user_id)
    values (${policyId}, ${reason}, 'OTRO', 'Otro medio', authz.usuario())`
  return true
}
