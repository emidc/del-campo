// Gestión comercial (0073_gestion_comercial.sql): una oportunidad es una gestión COMERCIAL con
// etapas, próximo contacto y propuesta. La etapa no se guarda: es la del primer requisito
// pendiente. Corren con el Ejecutor que les dan: desde la app, la transacción restringida de
// `conDatos`, donde RLS decide y `authz.usuario()` es quien actúa.

import type postgres from 'postgres'

import { setClaimRequirementNotApplicable } from './claim.ts'
import { addServiceCaseNote, changeServiceCaseStatus, createServiceCase, setClaimRequirementDone } from './service-case.ts'

type QueryExecutor = postgres.Sql | postgres.TransactionSql

export const COMMERCIAL_STAGES = ['CONTACTO', 'DATOS', 'COTIZACION', 'PROPUESTA', 'CIERRE'] as const
export type CommercialStage = (typeof COMMERCIAL_STAGES)[number]

export const COMMERCIAL_STAGE_LABELS: Readonly<Record<CommercialStage, string>> = {
  CONTACTO: 'Contacto',
  DATOS: 'Datos',
  COTIZACION: 'Cotización',
  PROPUESTA: 'Propuesta',
  CIERRE: 'Cierre',
}

export const COMMERCIAL_ORIGINS = ['REFERIDO', 'CLIENTE', 'CAMPANA', 'WEB', 'INSTAGRAM'] as const
export type CommercialOrigin = (typeof COMMERCIAL_ORIGINS)[number]

export const COMMERCIAL_CHANNELS = ['WHATSAPP', 'LLAMADA', 'MAIL', 'VISITA', 'REUNION'] as const
export type CommercialChannel = (typeof COMMERCIAL_CHANNELS)[number]

export const ART = 'ART'

/** Lo que hace falta para cotizar cada cobertura, además de la visita. */
const DATA_BY_COVERAGE: Readonly<Record<string, readonly string[]>> = {
  [ART]: ['Formulario F.931 actualizado', 'Siniestros de los últimos años'],
  'Integral de comercio': ['Actividad y superficie', 'Sumas: edificio, contenido, robo y RC'],
  'Todo riesgo operativo': ['Pólizas actuales', 'Sumas aseguradas al día'],
  'Responsabilidad civil': ['Detalle de la actividad', 'Habilitación municipal'],
  'Vida colectivo': ['Cantidad de empleados y edades'],
  'Transporte de mercaderías': ['Tipo de carga y volumen anual', 'Valor máximo por embarque', 'Siniestros de 3 a 5 años'],
  Caución: ['Contrato o borrador', 'Balance'],
  Otra: ['Datos del riesgo'],
}
export const COMMERCIAL_COVERAGES: readonly string[] = Object.keys(DATA_BY_COVERAGE)

/** Los requisitos que la app trata distinto, por su nombre. */
export const COMMERCIAL_REQUIREMENTS = {
  primerContacto: 'Primer contacto hecho',
  actual: 'Compañía actual y vencimiento',
  decide: 'Quién decide',
  busca: 'Qué lo haría cambiar',
  visita: 'Visita o reunión',
  pedida: 'Pedida a las compañías',
  respuestas: 'Respuestas recibidas',
  comparativa: 'Comparativa lista',
  presentada: 'Presentada a quien decide',
  respuesta: 'Respuesta del cliente',
  emision: 'Emisión pedida',
  cargada: 'Póliza cargada en Broker OS',
  posterior: 'Contacto posterior: confirmar que quedó bien asegurado',
} as const

const R = COMMERCIAL_REQUIREMENTS

/** Los que se cumplen escribiendo un dato. */
export const COMMERCIAL_ANSWERED: ReadonlySet<string> = new Set([R.actual, R.decide, R.busca])
/** Los que no se tildan a mano: los cumple un contacto o la respuesta del cliente. */
export const COMMERCIAL_AUTOMATIC: ReadonlySet<string> = new Set([R.primerContacto, R.respuesta])

export const commercialRequirementsFor = (coverage: string): readonly { readonly stage: CommercialStage; readonly name: string }[] => {
  const art = coverage === ART
  const porEtapa: Readonly<Record<CommercialStage, readonly string[]>> = {
    CONTACTO: [R.primerContacto, 'Hay interés en avanzar', R.actual, R.decide, R.busca, ...(art ? ['Lleva más de un año en la ART actual'] : [])],
    DATOS: [...(art ? [] : [R.visita]), ...(DATA_BY_COVERAGE[coverage] ?? [])],
    COTIZACION: [R.pedida, R.respuestas, R.comparativa],
    PROPUESTA: [R.presentada, R.respuesta],
    CIERRE: [R.emision, R.cargada, R.posterior],
  }
  return COMMERCIAL_STAGES.flatMap((stage) => porEtapa[stage].map((name) => ({ stage, name })))
}

export interface CommercialRequirement {
  readonly id: string
  readonly stage: CommercialStage
  readonly name: string
  readonly done: boolean
  readonly notApplicable: boolean
  readonly answer: string | null
}

export interface Opportunity {
  readonly id: string
  readonly partyId: string
  readonly partyName: string
  /** El nombre de pila, si es una persona. */
  readonly firstName: string | null
  readonly isProspect: boolean
  readonly phone: string | null
  readonly coverage: string
  readonly origin: CommercialOrigin
  readonly assignedUserId: string | null
  readonly nextContactOn: string
  readonly nextStep: string | null
  readonly goal: string | null
  readonly pauseReason: string | null
  readonly currentPolicyEndsOn: string | null
  readonly dataRequested: boolean
  readonly proposal: string | null
  readonly proposalSentOn: string | null
  readonly proposalValidUntil: string | null
  readonly unanswered: number
  readonly acceptanceSent: boolean
  readonly stageAdvancedAt: string | null
  readonly result: 'GANADA' | 'PERDIDA' | null
  /** El día de Mendoza en que se cerró. */
  readonly closedOn: string | null
  readonly outcome: string | null
  /** Lo último que se contó: un contacto o una nota. */
  readonly lastNote: string | null
  readonly requirements: readonly CommercialRequirement[]
}

export interface OpportunityEvent {
  readonly id: string
  readonly kind: string
  readonly body: string | null
  readonly channel: CommercialChannel | null
  readonly goal: string | null
  readonly nextStep: string | null
  readonly authorUserId: string
  /** Con la hora de Mendoza. */
  readonly createdAt: string
}

export interface OpportunityDetail extends Opportunity {
  readonly events: readonly OpportunityEvent[]
}

export interface CommercialReview {
  /** `null`: nadie eligió todavía; la app propone. */
  readonly ids: readonly string[] | null
  readonly improvement: string
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** La etapa del primer requisito pendiente; con todo cumplido, Cierre. */
export const commercialStage = (o: Pick<Opportunity, 'requirements'>): CommercialStage =>
  COMMERCIAL_STAGES.find((e) => o.requirements.some((r) => r.stage === e && !r.done)) ?? 'CIERRE'

const leer = async (sql: QueryExecutor, id: string | null): Promise<Opportunity[]> => {
  const filas = await sql<Omit<Opportunity, 'requirements'>[]>`
    select c.id, c.party_id as "partyId",
      coalesce(nullif(concat_ws(' ', pp.first_name, pp.last_name), ''), op.trade_name, op.legal_name, pa.display_name_cache, 'Sin nombre') as "partyName",
      nullif(btrim(pp.first_name), '') as "firstName",
      exists (select 1 from party_role r where r.party_id = c.party_id and r.role = 'PROSPECT' and r.valid_to is null) as "isProspect",
      (select t.value from contact_point t
        where t.party_id = c.party_id and t.channel in ('PHONE', 'WHATSAPP') and t.status = 'ACTIVE' and (t.valid_to is null or t.valid_to > now())
        order by t.channel = 'WHATSAPP' desc, t.is_primary desc, t.created_at limit 1) as phone,
      o.coverage, o.origin, c.assigned_user_id as "assignedUserId",
      to_char(o.next_contact_on, 'YYYY-MM-DD') as "nextContactOn", o.next_step as "nextStep", o.goal, o.pause_reason as "pauseReason",
      to_char(o.current_policy_ends_on, 'YYYY-MM-DD') as "currentPolicyEndsOn",
      o.data_requested_at is not null as "dataRequested", o.proposal,
      to_char(o.proposal_sent_on, 'YYYY-MM-DD') as "proposalSentOn",
      to_char(o.proposal_valid_until, 'YYYY-MM-DD') as "proposalValidUntil",
      o.unanswered, o.acceptance_sent_at is not null as "acceptanceSent",
      to_char(o.stage_advanced_at at time zone 'America/Argentina/Mendoza', 'YYYY-MM-DD') as "stageAdvancedAt",
      o.result, to_char(c.closed_at at time zone 'America/Argentina/Mendoza', 'YYYY-MM-DD') as "closedOn", c.outcome,
      (select e.body from service_case_event e
        where e.service_case_id = c.id and e.kind in ('CONTACTO', 'NOTA') order by e.created_at desc limit 1) as "lastNote"
    from service_case c
    join commercial_opportunity o on o.service_case_id = c.id
    join party pa on pa.id = c.party_id
    left join person_profile pp on pp.party_id = c.party_id
    left join organization_profile op on op.party_id = c.party_id
    where (${id}::uuid is null or c.id = ${id}::uuid)
    order by c.closed_at desc nulls first, o.next_contact_on, c.created_at
    limit 1000`
  if (filas.length === 0) return []
  const requisitos = await sql<(CommercialRequirement & { caseId: string })[]>`
    select r.service_case_id as "caseId", r.id, r.stage, r.name, r.done_at is not null as done,
      r.not_applicable as "notApplicable", r.answer
    from service_case_requirement r
    where r.service_case_id = any(${filas.map((f) => f.id)}::uuid[])
    order by r.position, r.created_at`
  const porGestion = new Map<string, CommercialRequirement[]>()
  for (const { caseId, ...r } of requisitos) porGestion.set(caseId, [...(porGestion.get(caseId) ?? []), r])
  return filas.map((f) => ({
    ...f,
    requirements: [...(porGestion.get(f.id) ?? [])].sort((a, b) => COMMERCIAL_STAGES.indexOf(a.stage) - COMMERCIAL_STAGES.indexOf(b.stage)),
  }))
}

/** Todas: las abiertas por próximo contacto y después las cerradas, la última primero. */
export const listOpportunities = (sql: QueryExecutor): Promise<Opportunity[]> => leer(sql, null)

export const getOpportunity = async (sql: QueryExecutor, id: string): Promise<OpportunityDetail | null> => {
  if (!UUID.test(id)) return null
  const [o] = await leer(sql, id)
  if (o === undefined) return null
  const events = await sql<OpportunityEvent[]>`
    select id, kind, body, channel, goal, next_step as "nextStep", author_user_id as "authorUserId", to_char(created_at at time zone 'America/Argentina/Mendoza', 'YYYY-MM-DD HH24:MI:SS') as "createdAt"
    from service_case_event where service_case_id = ${id} order by created_at, id`
  return { ...o, events }
}

export interface NewOpportunity {
  readonly partyId: string
  readonly coverage: string
  readonly origin: CommercialOrigin
  readonly nextContactOn: string
}

/** Crea la oportunidad a nombre de quien actúa, con los requisitos de su cobertura. */
export const createOpportunity = async (sql: QueryExecutor, input: NewOpportunity): Promise<string> => {
  if (!COMMERCIAL_COVERAGES.includes(input.coverage)) throw new Error('cobertura desconocida')
  const id = await createServiceCase(sql, {
    kind: 'COMERCIAL',
    title: input.coverage === 'Otra' ? 'Oportunidad' : `Oportunidad de ${input.coverage}`,
    partyId: input.partyId,
    policyId: null,
    dueDate: null,
    note: null,
  })
  await sql`
    insert into commercial_opportunity (service_case_id, coverage, origin, next_contact_on)
    values (${id}, ${input.coverage}, ${input.origin}, ${input.nextContactOn})`
  const filas = commercialRequirementsFor(input.coverage).map((r, i) => ({ service_case_id: id, stage: r.stage, name: r.name, position: i + 1 }))
  await sql`insert into service_case_requirement ${sql(filas)}`
  return id
}

/** Bloquea la gestión y la lee: dos cambios a la vez no se pisan. */
const abierta = async (sql: QueryExecutor, id: string): Promise<Opportunity> => {
  if (!UUID.test(id)) throw new Error('oportunidad inexistente o fuera de alcance')
  await sql`select 1 from service_case where id = ${id} for update`
  const [o] = await leer(sql, id)
  if (o === undefined) throw new Error('oportunidad inexistente o fuera de alcance')
  if (o.closedOn !== null) throw new Error('la oportunidad está cerrada')
  return o
}

const requisito = (o: Opportunity, nombre: string): CommercialRequirement | undefined => o.requirements.find((r) => r.name === nombre)

const marcar = async (sql: QueryExecutor, o: Opportunity, nombre: string, cumplido: boolean): Promise<void> => {
  const r = requisito(o, nombre)
  if (r !== undefined) await setClaimRequirementDone(sql, r.id, cumplido)
}

export type StageChange = { readonly stage: CommercialStage; readonly won: boolean } | null

/**
 * Después de cambiar requisitos: si cambió la etapa lo deja en la historia; si avanzó, lo
 * acordado antes ya no vale. Con todo cumplido, la oportunidad queda ganada.
 */
const asentar = async (sql: QueryExecutor, antes: Opportunity): Promise<StageChange> => {
  const [ahora] = await leer(sql, antes.id)
  if (ahora === undefined) return null
  if (ahora.requirements.every((r) => r.done)) {
    await sql`update commercial_opportunity set result = 'GANADA', next_step = null, goal = null, pause_reason = null, stage_advanced_at = now(), updated_at = now() where service_case_id = ${antes.id}`
    await changeServiceCaseStatus(sql, antes.id, 'CERRADA', 'Póliza emitida y cargada en Broker OS')
    return { stage: 'CIERRE', won: true }
  }
  const desde = commercialStage(antes)
  const hasta = commercialStage(ahora)
  if (desde === hasta) return null
  await sql`
    insert into service_case_event (service_case_id, kind, body, author_user_id)
    values (${antes.id}, 'ETAPA', ${`${COMMERCIAL_STAGE_LABELS[desde]} → ${COMMERCIAL_STAGE_LABELS[hasta]}`}, authz.usuario())`
  if (COMMERCIAL_STAGES.indexOf(hasta) < COMMERCIAL_STAGES.indexOf(desde)) return null
  await sql`update commercial_opportunity set next_step = null, goal = null, stage_advanced_at = now(), updated_at = now() where service_case_id = ${antes.id}`
  return { stage: hasta, won: false }
}

/** Cumple un requisito, lo marca «No aplica» o lo vuelve a pendiente. */
export const setCommercialRequirement = async (
  sql: QueryExecutor,
  id: string,
  requirementId: string,
  to:
    | { readonly kind: 'CUMPLIDO'; readonly answer?: string | null; readonly currentPolicyEndsOn?: string | null }
    | { readonly kind: 'NO_APLICA' | 'PENDIENTE' },
  today: string,
): Promise<StageChange> => {
  const o = await abierta(sql, id)
  const r = o.requirements.find((x) => x.id === requirementId)
  if (r === undefined) throw new Error('requisito inexistente o fuera de alcance')
  if (COMMERCIAL_AUTOMATIC.has(r.name)) throw new Error('ese requisito no se marca a mano')
  const answer = to.kind === 'CUMPLIDO' ? (to.answer?.trim().slice(0, 200) ?? '') : ''
  if (to.kind === 'CUMPLIDO' && COMMERCIAL_ANSWERED.has(r.name) && answer === '') throw new Error('falta el dato')
  if (to.kind === 'NO_APLICA') await setClaimRequirementNotApplicable(sql, r.id, true)
  else await setClaimRequirementDone(sql, r.id, to.kind === 'CUMPLIDO')
  if (COMMERCIAL_ANSWERED.has(r.name)) await sql`update service_case_requirement set answer = ${answer === '' ? null : answer} where id = ${r.id}`
  if (r.name === R.actual)
    await sql`update commercial_opportunity set current_policy_ends_on = ${to.kind === 'CUMPLIDO' ? (to.currentPolicyEndsOn ?? null) : null}::date where service_case_id = ${id}`
  if (r.name === R.presentada)
    await sql`
      update commercial_opportunity set
        proposal_sent_on = ${to.kind === 'CUMPLIDO' ? today : null}::date, proposal_valid_until = null, unanswered = 0
      where service_case_id = ${id}`
  return asentar(sql, o)
}

export interface NewContact {
  readonly channel: CommercialChannel
  readonly answered: boolean
  readonly what: string
  readonly goal: string
  readonly nextStep: string
  readonly nextContactOn: string
}

const contacto = async (
  sql: QueryExecutor,
  id: string,
  e: { readonly channel: CommercialChannel; readonly body: string; readonly goal: string | null; readonly nextStep: string | null },
): Promise<void> => {
  await sql`
    insert into service_case_event (service_case_id, kind, body, channel, goal, next_step, author_user_id)
    values (${id}, 'CONTACTO', ${e.body}, ${e.channel}, ${e.goal}, ${e.nextStep}, authz.usuario())`
  await sql`update service_case set updated_at = now() where id = ${id}`
}

/** Anota un contacto y fija el próximo. Saca de la pausa y cumple el primer contacto. */
export const recordCommercialContact = async (sql: QueryExecutor, id: string, c: NewContact): Promise<StageChange> => {
  const o = await abierta(sql, id)
  const goal = c.answered ? c.goal.trim() : (o.goal ?? 'Que responda')
  const nextStep = c.nextStep.trim()
  if (nextStep === '' || (c.answered && (c.what.trim() === '' || goal === ''))) throw new Error('faltan datos del contacto')
  await contacto(sql, id, { channel: c.channel, body: c.answered ? c.what.trim() : 'No respondió.', goal, nextStep })
  await marcar(sql, o, R.primerContacto, true)
  const cambio = await asentar(sql, o)
  await sql`
    update commercial_opportunity set
      next_contact_on = ${c.nextContactOn}::date, next_step = ${nextStep}, goal = ${goal}, pause_reason = null,
      unanswered = case when ${c.answered} then 0 when ${commercialStage(o) === 'PROPUESTA'} then unanswered + 1 else unanswered end,
      updated_at = now()
    where service_case_id = ${id}`
  return cambio
}

export interface SentMessage {
  readonly channel: 'MAIL' | 'WHATSAPP'
  readonly body: string
  readonly nextContactOn: string
  /** Qué era el mensaje, para saber cuál sigue. */
  readonly about: 'PEDIDO_DE_DATOS' | 'PROPUESTA' | 'SEGUIMIENTO' | 'ACEPTACION' | 'OTRO'
  readonly proposalValidUntil?: string | null
  /** El requisito que cumple el envío. */
  readonly requirement?: string | null
  readonly today: string
}

/** Deja en la historia un mensaje enviado desde la ficha, con lo que cambia. */
export const recordCommercialMessage = async (sql: QueryExecutor, id: string, m: SentMessage): Promise<StageChange> => {
  const o = await abierta(sql, id)
  await contacto(sql, id, { channel: m.channel, body: m.body, goal: null, nextStep: null })
  await sql`
    update commercial_opportunity set
      next_contact_on = ${m.nextContactOn}::date, next_step = null, goal = null, pause_reason = null,
      data_requested_at = case when ${m.about === 'PEDIDO_DE_DATOS'} then now() else data_requested_at end,
      acceptance_sent_at = case when ${m.about === 'ACEPTACION'} then now() else acceptance_sent_at end,
      unanswered = case when ${m.about === 'PROPUESTA'} then 0
        when ${m.about === 'SEGUIMIENTO' && commercialStage(o) === 'PROPUESTA'} then unanswered + 1 else unanswered end,
      proposal_sent_on = case when ${m.about === 'PROPUESTA'} then ${m.today}::date else proposal_sent_on end,
      proposal_valid_until = case when ${m.about === 'PROPUESTA'} then ${m.proposalValidUntil ?? null}::date else proposal_valid_until end,
      updated_at = now()
    where service_case_id = ${id}`
  const r = o.requirements.find((x) => x.id === m.requirement && !x.done)
  if (r !== undefined) await setClaimRequirementDone(sql, r.id, true)
  return asentar(sql, o)
}

/** El cliente contestó la propuesta: la aceptó, o pide un ajuste y se vuelve a cotizar. */
export const answerProposal = async (sql: QueryExecutor, id: string, answer: 'ACEPTO' | 'AJUSTE', today: string): Promise<StageChange> => {
  const o = await abierta(sql, id)
  if (commercialStage(o) !== 'PROPUESTA') throw new Error('la oportunidad no está en Propuesta')
  if (answer === 'ACEPTO') {
    await marcar(sql, o, R.presentada, true)
    await marcar(sql, o, R.respuesta, true)
    await sql`
      update commercial_opportunity set unanswered = 0, acceptance_sent_at = null, proposal_sent_on = coalesce(proposal_sent_on, ${today}::date), updated_at = now()
      where service_case_id = ${id}`
  } else {
    for (const nombre of [R.presentada, R.comparativa, R.respuestas]) await marcar(sql, o, nombre, false)
    await sql`
      update commercial_opportunity set
        proposal_sent_on = null, proposal_valid_until = null, unanswered = 0, next_step = null, goal = null,
        next_contact_on = ${today}::date, updated_at = now()
      where service_case_id = ${id}`
  }
  return asentar(sql, o)
}

/** Saca la oportunidad del tablero hasta una fecha: ese día vuelve sola. */
export const pauseOpportunity = async (sql: QueryExecutor, id: string, reason: string, until: string): Promise<void> => {
  await abierta(sql, id)
  await sql`update commercial_opportunity set pause_reason = ${reason.trim()}, next_contact_on = ${until}::date, updated_at = now() where service_case_id = ${id}`
  await addServiceCaseNote(sql, id, `En pausa hasta el ${until.split('-').reverse().join('/')}: ${reason.trim().toLocaleLowerCase('es')}.`)
}

export const resumeOpportunity = async (sql: QueryExecutor, id: string, today: string): Promise<void> => {
  await abierta(sql, id)
  await sql`update commercial_opportunity set pause_reason = null, next_contact_on = ${today}::date, updated_at = now() where service_case_id = ${id}`
}

/** Cierra como perdida. Con fecha, deja otra en pausa para volver a ofrecerle. */
export const loseOpportunity = async (sql: QueryExecutor, id: string, reason: string, offerAgainOn: string | null): Promise<void> => {
  const o = await abierta(sql, id)
  await sql`update commercial_opportunity set result = 'PERDIDA', pause_reason = null, updated_at = now() where service_case_id = ${id}`
  await changeServiceCaseStatus(sql, id, 'CERRADA', reason)
  if (offerAgainOn === null) return
  const nueva = await createOpportunity(sql, { partyId: o.partyId, coverage: o.coverage, origin: o.origin, nextContactOn: offerAgainOn })
  await sql`
    update commercial_opportunity set pause_reason = 'Volver a ofrecerle', next_step = 'Volver a ofrecerle', goal = 'Ver si cambió la situación'
    where service_case_id = ${nueva}`
  await sql`update service_case set assigned_user_id = ${o.assignedUserId} where id = ${nueva}`
  await addServiceCaseNote(sql, nueva, `Se cerró una oportunidad anterior: ${reason.toLocaleLowerCase('es')}.`)
}

/** Reabre una cerrada, para hoy. Una ganada vuelve con el último requisito pendiente. */
export const reopenOpportunity = async (sql: QueryExecutor, id: string, today: string): Promise<void> => {
  const o = await getOpportunity(sql, id)
  if (o === null) throw new Error('oportunidad inexistente o fuera de alcance')
  if (o.closedOn === null) return
  await changeServiceCaseStatus(sql, id, 'EN_CURSO', null)
  await sql`update commercial_opportunity set result = null, next_contact_on = ${today}::date, updated_at = now() where service_case_id = ${id}`
  if (o.requirements.every((r) => r.done)) await marcar(sql, o, R.posterior, false)
}

/** Lo que se le propuso, en una línea, y hasta cuándo vale la cotización. */
export const updateProposal = async (
  sql: QueryExecutor,
  id: string,
  change: { readonly proposal: string | null } | { readonly validUntil: string | null },
): Promise<void> => {
  await abierta(sql, id)
  if ('proposal' in change) {
    const texto = change.proposal?.trim().slice(0, 500) ?? ''
    await sql`update commercial_opportunity set proposal = ${texto === '' ? null : texto}, updated_at = now() where service_case_id = ${id}`
  } else await sql`update commercial_opportunity set proposal_valid_until = ${change.validUntil}::date, updated_at = now() where service_case_id = ${id}`
}

export const getCommercialReview = async (sql: QueryExecutor, weekStart: string): Promise<CommercialReview> => {
  const [r] = await sql<{ ids: string[] | null; improvement: string | null }[]>`
    select service_case_ids as ids, improvement from commercial_review where week_start = ${weekStart}::date`
  return { ids: r?.ids ?? null, improvement: r?.improvement ?? '' }
}

export const saveCommercialReview = async (
  sql: QueryExecutor,
  weekStart: string,
  change: { readonly ids: readonly string[] } | { readonly improvement: string },
): Promise<void> => {
  if ('ids' in change)
    await sql`
      insert into commercial_review (week_start, service_case_ids, updated_by_user_id) values (${weekStart}::date, ${[...change.ids]}::uuid[], authz.usuario())
      on conflict (week_start) do update set service_case_ids = excluded.service_case_ids, updated_by_user_id = excluded.updated_by_user_id, updated_at = now()`
  else
    await sql`
      insert into commercial_review (week_start, improvement, updated_by_user_id) values (${weekStart}::date, ${change.improvement.trim().slice(0, 300)}, authz.usuario())
      on conflict (week_start) do update set improvement = excluded.improvement, updated_by_user_id = excluded.updated_by_user_id, updated_at = now()`
}

/** Los mails de los gestores de todas las compañías, para ofrecerlos al escribir. */
export const listInsurerMails = (sql: QueryExecutor): Promise<{ mail: string; nombre: string }[]> =>
  sql<{ mail: string; nombre: string }[]>`
    select h.email as mail, concat_ws(' · ', h.name, i.canonical_name) as nombre
    from insurer_handler h join insurer i on i.organization_party_id = h.party_id
    where h.email is not null order by i.canonical_name, h.name`
