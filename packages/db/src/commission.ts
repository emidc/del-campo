// Comisiones de las compañías (0078_comisiones.sql). Corren con el Ejecutor que les dan: desde
// la app, la transacción restringida de `conDatos`, donde RLS deja pasar sólo a quien las ve.

import type postgres from 'postgres'

type QueryExecutor = postgres.Sql | postgres.TransactionSql

export type CommissionSource = 'MANUAL' | 'AGENTE' | 'CONTAMONEY'

export interface CommissionAccountData {
  readonly company: string
  readonly holder: string | null
  readonly billingNote: string | null
  readonly billByDay: number | null
  readonly monthly: boolean
}

export interface CommissionAccount extends CommissionAccountData {
  readonly id: string
}

/** Lo que se carga de una comisión. Las fechas son `AAAA-MM-DD`; los importes, texto decimal. */
export interface CommissionData {
  readonly accountId: string
  /** El primer día del mes al que corresponde. */
  readonly period: string
  readonly reference: string | null
  readonly settledOn: string | null
  readonly settledAmount: string | null
  readonly invoiceNeeded: boolean
  readonly invoicedOn: string | null
  readonly invoiceNumber: string | null
  readonly collectedOn: string | null
  readonly collectedAmount: string | null
  readonly note: string | null
}

export interface Commission extends CommissionData {
  readonly id: string
  readonly source: CommissionSource
}

export interface ImportedCollection {
  readonly accountId: string
  readonly key: string
  readonly concept: string
  readonly date: string
  readonly amount: string
}

/** Lo cobrado por una cuenta en un mes. */
export interface MonthlyCollection {
  readonly company: string
  readonly holder: string | null
  /** `AAAA-MM`. */
  readonly month: string
  readonly amount: string
  readonly lastOn: string
}

export interface PriceIndex {
  /** `AAAA-MM`. */
  readonly month: string
  readonly value: string
}

export const seesCommissions = async (sql: QueryExecutor): Promise<boolean> => {
  const [fila] = await sql<{ ve: boolean }[]>`select authz.ve_comisiones() as ve`
  return fila?.ve ?? false
}

export const listCommissionAccounts = async (sql: QueryExecutor): Promise<CommissionAccount[]> =>
  sql<CommissionAccount[]>`
    select id, company, holder, billing_note as "billingNote", bill_by_day as "billByDay", monthly
    from commission_account order by lower(company), lower(coalesce(holder, ''))`

export type SaveCommissionResult = 'guardado' | 'repetido' | 'inexistente'

/** Suma una cuenta, o cambia la de `id`. */
export const saveCommissionAccount = async (
  sql: QueryExecutor,
  id: string | null,
  d: CommissionAccountData,
): Promise<{ readonly result: SaveCommissionResult; readonly id: string | null }> => {
  const [otra] = await sql<{ id: string }[]>`
    select id from commission_account
    where lower(company) = lower(${d.company}) and lower(coalesce(holder, '')) = lower(${d.holder ?? ''}) and id is distinct from ${id}`
  if (otra !== undefined) return { result: 'repetido', id: otra.id }
  const [fila] =
    id === null
      ? await sql<{ id: string }[]>`
          insert into commission_account (company, holder, billing_note, bill_by_day, monthly, created_by_user_id)
          values (${d.company}, ${d.holder}, ${d.billingNote}, ${d.billByDay}, ${d.monthly}, authz.usuario()) returning id`
      : await sql<{ id: string }[]>`
          update commission_account set company = ${d.company}, holder = ${d.holder}, billing_note = ${d.billingNote},
            bill_by_day = ${d.billByDay}, monthly = ${d.monthly}, updated_by_user_id = authz.usuario(), updated_at = clock_timestamp()
          where id = ${id} returning id`
  return fila === undefined ? { result: 'inexistente', id: null } : { result: 'guardado', id: fila.id }
}

/**
 * Pasa las comisiones de `ids` a la cuenta de esa compañía y titular, y borra las que quedan
 * vacías. Si esa cuenta no existe, la primera toma el nombre. `repetido` si dos tienen una
 * comisión cargada del mismo mes y detalle: ahí hay que decidir a mano cuál vale.
 */
export const mergeCommissionAccounts = async (sql: QueryExecutor, ids: readonly string[], company: string, holder: string | null): Promise<SaveCommissionResult> => {
  const [destino] = await sql<{ id: string }[]>`
    select id from commission_account
    where (lower(company) = lower(${company}) and lower(coalesce(holder, '')) = lower(${holder ?? ''})) or id = any(${[...ids]}::uuid[])
    order by (lower(company) = lower(${company}) and lower(coalesce(holder, '')) = lower(${holder ?? ''})) desc, created_at, id limit 1`
  if (destino === undefined) return 'inexistente'
  const otras = ids.filter((id) => id !== destino.id)
  const [choque] = await sql`
    select 1 from commission where source <> 'CONTAMONEY' and account_id = any(${[destino.id, ...otras]}::uuid[])
    group by period, lower(coalesce(reference, '')) having count(*) > 1 limit 1`
  if (choque !== undefined) return 'repetido'
  await sql`
    update commission set account_id = ${destino.id}, updated_by_user_id = authz.usuario(), updated_at = clock_timestamp()
    where account_id = any(${otras}::uuid[])`
  await sql`
    update commission_account d set company = ${company}, holder = ${holder},
      monthly = d.monthly or coalesce(o.monthly, false), billing_note = coalesce(d.billing_note, o.billing_note), bill_by_day = coalesce(d.bill_by_day, o.bill_by_day),
      updated_by_user_id = authz.usuario(), updated_at = clock_timestamp()
    from (select bool_or(monthly) as monthly, max(billing_note) as billing_note, min(bill_by_day) as bill_by_day from commission_account where id = any(${otras}::uuid[])) o
    where d.id = ${destino.id}`
  for (const id of otras) {
    await sql`delete from commission_account where id = ${id}`
    await sql`
      insert into audit_event (actor_user_id, origin, action, object_type, object_id, outcome)
      values (authz.usuario(), 'app', 'commission_account.merge', 'commission_account', ${id}, 'ok')`
  }
  return 'guardado'
}

const columnas = (sql: QueryExecutor) => sql`
  id, account_id as "accountId", period::text as period, reference, settled_on::text as "settledOn", settled_amount::text as "settledAmount",
  invoice_needed as "invoiceNeeded", invoiced_on::text as "invoicedOn", invoice_number as "invoiceNumber",
  collected_on::text as "collectedOn", collected_amount::text as "collectedAmount", note, source`

/** Las cargadas en Broker OS, a mano o por un agente. Las importadas son sólo historia. */
export const listCommissions = async (sql: QueryExecutor): Promise<Commission[]> =>
  sql<Commission[]>`select ${columnas(sql)} from commission where source <> 'CONTAMONEY' order by period desc, created_at desc, id`

export const findCommission = async (sql: QueryExecutor, accountId: string, period: string, reference: string | null): Promise<Commission | null> => {
  const [fila] = await sql<Commission[]>`
    select ${columnas(sql)} from commission
    where source <> 'CONTAMONEY' and account_id = ${accountId} and period = ${period} and lower(coalesce(reference, '')) = lower(${reference ?? ''})`
  return fila ?? null
}

/** Suma una comisión, o cambia la de `id`. `repetido` si ya hay otra de esa cuenta, mes y referencia. */
export const saveCommission = async (
  sql: QueryExecutor,
  id: string | null,
  d: CommissionData,
  source: 'MANUAL' | 'AGENTE',
): Promise<SaveCommissionResult> => {
  const otra = await findCommission(sql, d.accountId, d.period, d.reference)
  if (otra !== null && otra.id !== id) return 'repetido'
  const filas =
    id === null
      ? await sql`
          insert into commission (account_id, period, reference, settled_on, settled_amount, invoice_needed, invoiced_on, invoice_number,
            collected_on, collected_amount, note, source, created_by_user_id)
          select a.id, ${d.period}, ${d.reference}, ${d.settledOn}, ${d.settledAmount}, ${d.invoiceNeeded}, ${d.invoicedOn}, ${d.invoiceNumber},
            ${d.collectedOn}, ${d.collectedAmount}, ${d.note}, ${source}, authz.usuario()
          from commission_account a where a.id = ${d.accountId}
          returning id`
      : await sql`
          update commission set account_id = ${d.accountId}, period = ${d.period}, reference = ${d.reference}, settled_on = ${d.settledOn},
            settled_amount = ${d.settledAmount}, invoice_needed = ${d.invoiceNeeded}, invoiced_on = ${d.invoicedOn}, invoice_number = ${d.invoiceNumber},
            collected_on = ${d.collectedOn}, collected_amount = ${d.collectedAmount}, note = ${d.note},
            updated_by_user_id = authz.usuario(), updated_at = clock_timestamp()
          where id = ${id} and source <> 'CONTAMONEY'
          returning id`
  return filas.length === 1 ? 'guardado' : 'inexistente'
}

/** Borra una cargada en Broker OS. `false` si no existe o es importada. */
export const deleteCommission = async (sql: QueryExecutor, id: string): Promise<boolean> => {
  const filas = await sql`delete from commission where id = ${id} and source <> 'CONTAMONEY' returning id`
  if (filas.length !== 1) return false
  await sql`
    insert into audit_event (actor_user_id, origin, action, object_type, object_id, outcome)
    values (authz.usuario(), 'app', 'commission.delete', 'commission', ${id}, 'ok')`
  return true
}

// ── Historia ───────────────────────────────────────────────────────────────────────────────

/** A qué cuenta fue cada concepto ya importado, para proponerla la próxima vez. */
export const listImportedConcepts = async (sql: QueryExecutor): Promise<{ readonly concept: string; readonly accountId: string }[]> =>
  sql<{ concept: string; accountId: string }[]>`
    select distinct on (imported_concept) imported_concept as concept, account_id as "accountId"
    from commission where source = 'CONTAMONEY' order by imported_concept, created_at desc, id`

/**
 * Suma los cobros que no estaban. Saltea los ya importados y los que ya se cargaron en Broker
 * OS: la misma cuenta y el mismo importe con hasta cinco días de diferencia.
 */
export const importCollections = async (sql: QueryExecutor, filas: readonly ImportedCollection[]): Promise<number> => {
  const nuevas = await sql`
    insert into commission (account_id, collected_on, collected_amount, invoice_needed, source, import_key, imported_concept, created_by_user_id)
    select f.account_id, f.dia, f.importe, false, 'CONTAMONEY', f.clave, f.concepto, authz.usuario()
    from unnest(
      ${filas.map((f) => f.accountId)}::uuid[], ${filas.map((f) => f.key)}::text[], ${filas.map((f) => f.concept)}::text[],
      ${filas.map((f) => f.date)}::text[]::date[], ${filas.map((f) => f.amount)}::text[]::numeric[]
    ) as f (account_id, clave, concepto, dia, importe)
    where not exists (
      select 1 from commission c
      where c.source <> 'CONTAMONEY' and c.account_id = f.account_id and c.collected_amount = f.importe and abs(c.collected_on - f.dia) <= 5)
    on conflict (import_key) do nothing
    returning id`
  return nuevas.length
}

/** Un cobro importado que después también se cargó en Broker OS (alias `c`): no se cuenta de nuevo. */
const yaCargado = (sql: QueryExecutor) => sql`
  (c.source = 'CONTAMONEY' and exists (
    select 1 from commission o
    where o.source <> 'CONTAMONEY' and o.account_id = c.account_id and o.collected_amount = c.collected_amount and abs(o.collected_on - c.collected_on) <= 5))`

/** Un cobro, importado o cargado en Broker OS. */
export interface Collection {
  readonly id: string
  readonly accountId: string
  readonly collectedOn: string
  readonly collectedAmount: string
  readonly source: CommissionSource
}

/** Los cobros de un mes (`AAAA-MM`), con los importados. */
export const listCollections = async (sql: QueryExecutor, month: string): Promise<Collection[]> =>
  sql<Collection[]>`
    select c.id, c.account_id as "accountId", c.collected_on::text as "collectedOn", c.collected_amount::text as "collectedAmount", c.source
    from commission c join commission_account a on a.id = c.account_id
    where c.collected_on >= ${`${month}-01`}::date and c.collected_on < ${`${month}-01`}::date + interval '1 month' and not ${yaCargado(sql)}
    order by lower(a.company), lower(coalesce(a.holder, '')), c.collected_on, c.id`

/** Lo cobrado por mes y cuenta. Un cobro importado que después también se cargó en Broker OS cuenta una sola vez. */
export const listMonthlyCollections = async (sql: QueryExecutor): Promise<MonthlyCollection[]> =>
  sql<MonthlyCollection[]>`
    select a.company, a.holder, to_char(c.collected_on, 'YYYY-MM') as month, sum(c.collected_amount)::text as amount, max(c.collected_on)::text as "lastOn"
    from commission c join commission_account a on a.id = c.account_id
    where c.collected_on is not null
      and not ${yaCargado(sql)}
    group by a.id, to_char(c.collected_on, 'YYYY-MM')
    order by month, lower(a.company), lower(coalesce(a.holder, ''))`

export const listPriceIndex = async (sql: QueryExecutor): Promise<PriceIndex[]> =>
  sql<PriceIndex[]>`select to_char(month, 'YYYY-MM') as month, value::text as value from price_index order by month`

/** Carga la inflación del mes que sigue al último, o corrige la del último, en por ciento. `false` si es otro mes. */
export const addMonthlyInflation = async (sql: QueryExecutor, month: string, percent: number): Promise<boolean> => {
  const filas = await sql`
    insert into price_index (month, value)
    select ${`${month}-01`}::date, round(p.value * (1 + ${String(percent)}::numeric / 100), 4)
    from price_index p
    where p.month = (${`${month}-01`}::date - interval '1 month')::date
      and ${`${month}-01`}::date >= (select max(month) from price_index)
    on conflict (month) do update set value = excluded.value
    returning month`
  return filas.length === 1
}
