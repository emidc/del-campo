// Las refacturaciones de Zoho ya importadas como endosos pasan a cambiar la póliza, como
// cuando el equipo registra una refacturación en Broker OS (`registerRebilling`): cada una
// cierra la versión abierta el día en que rige y abre otra con el fin de vigencia del
// endoso. El inicio de vigencia, el tomador y el resto de las condiciones siguen; la prima
// y el premio son los del endoso cuando el export los trae.
//
// Sólo aplica endosos que rigen después de la versión abierta: si el equipo ya registró
// una refacturación en Broker OS, las de Zoho anteriores quedan como historia. Una póliza
// Renovada o Anulada conserva su estado; las demás quedan Vigentes o Vencidas según el
// nuevo fin de vigencia. Correrlo dos veces no cambia nada.

import { POLICY_STATUS, parseAmount, todayInMendoza } from '../policy-edit.ts'
import type { Ejecutor } from './db.ts'

/** Importes del endoso en Zoho, por su «ID de registro» (= `endorsement.source_reference`). */
export type ImportesDeEndoso = ReadonlyMap<string, { readonly prima: string | null; readonly premio: string | null }>

export const importesDeEndosos = (filas: readonly Readonly<Record<string, string | undefined>>[]): ImportesDeEndoso =>
  new Map(
    filas
      .filter((f) => (f['ID de registro']?.trim() ?? '') !== '')
      .map((f) => [
        f['ID de registro']?.trim() ?? '',
        { prima: parseAmount(f.Prima ?? '') ?? null, premio: parseAmount(f.Premio ?? '') ?? null },
      ]),
  )

export interface ResumenRefacturaciones {
  readonly polizas: number
  readonly versiones: number
  readonly conImportes: number
  readonly pasanAVigente: number
  /** Refacturaciones de Zoho que no se aplican: rigen antes de la versión abierta o tienen fechas incompletas. */
  readonly omitidas: number
}

interface Endoso {
  readonly id: string
  readonly policy_id: string
  readonly source_reference: string
  readonly desde: string | null
  readonly hasta: string | null
}

interface Version {
  readonly id: string
  readonly version_number: number
  readonly effective_from: string
  readonly holder_party_id: string
  readonly product_reference: string | null
  readonly term_start_date: string
  readonly term_end_date: string
  readonly renewal_mode: string
  readonly premium: string | null
  readonly currency: string | null
  readonly status: string | null
  readonly producer: string | null
  readonly total_premium: string | null
  readonly sum_insured: string | null
  readonly payment_method: string | null
}

const CONSERVAN_ESTADO = new Set<string>([POLICY_STATUS.renovada, POLICY_STATUS.anulada])

/**
 * @param soloEndosos si se pasa, sólo aplica las refacturaciones con esos «ID de registro»
 *   de Zoho (por ejemplo, las de las pólizas que se acaban de cargar).
 */
export const aplicarRefacturaciones = async (
  sql: Ejecutor,
  importes: ImportesDeEndoso,
  soloEndosos?: readonly string[],
): Promise<ResumenRefacturaciones> => {
  const hoy = todayInMendoza()
  const endosos = await sql<Endoso[]>`
    select e.id::text as id, e.policy_id::text as policy_id, e.source_reference,
      to_char(e.effective_from, 'YYYY-MM-DD') as desde, to_char(e.effective_to, 'YYYY-MM-DD') as hasta
    from endorsement e
    where e.source_reference not like 'broker-os:%'
      and lower(btrim(e.kind)) like 'refacturaci%'
      and not exists (select 1 from policy_version pv where pv.endorsement_id = e.id)
      and (${soloEndosos === undefined}::boolean or e.source_reference = any(${soloEndosos ?? []}::text[]))
    order by e.policy_id, e.effective_from, e.source_reference`

  const porPoliza = new Map<string, Endoso[]>()
  for (const e of endosos) porPoliza.set(e.policy_id, [...(porPoliza.get(e.policy_id) ?? []), e])

  let polizas = 0
  let versiones = 0
  let conImportes = 0
  let pasanAVigente = 0
  let omitidas = 0

  for (const [policyId, lista] of porPoliza) {
    const [inicial] = await sql<Version[]>`
      select id::text as id, version_number, to_char(effective_from, 'YYYY-MM-DD') as effective_from, holder_party_id::text as holder_party_id,
        product_reference, to_char(term_start_date, 'YYYY-MM-DD') as term_start_date, to_char(term_end_date, 'YYYY-MM-DD') as term_end_date,
        renewal_mode, premium::text as premium, currency, status, producer, total_premium::text as total_premium,
        sum_insured::text as sum_insured, payment_method
      from policy_version where policy_id = ${policyId} and effective_to is null
      order by version_number desc limit 1
      for update`
    if (inicial === undefined) {
      omitidas += lista.length
      continue
    }
    const estadoInicial = inicial.status
    let actual: Version = inicial
    let cambio = false
    for (const e of lista) {
      if (e.desde === null || e.hasta === null || e.hasta <= e.desde || e.desde <= actual.effective_from || e.hasta <= actual.term_start_date) {
        omitidas += 1
        continue
      }
      const montos = importes.get(e.source_reference)
      if (montos !== undefined && (montos.prima !== null || montos.premio !== null)) conImportes += 1
      const status =
        actual.status !== null && CONSERVAN_ESTADO.has(actual.status) ? actual.status : e.hasta >= hoy ? POLICY_STATUS.vigente : POLICY_STATUS.vencida
      const siguiente: Version = {
        ...actual,
        version_number: actual.version_number + 1,
        effective_from: e.desde,
        term_end_date: e.hasta,
        premium: montos?.prima ?? actual.premium,
        total_premium: montos?.premio ?? actual.total_premium,
        status,
      }
      await sql`update policy_version set effective_to = ${e.desde}::date where id = ${actual.id}`
      const [creada] = await sql<{ id: string }[]>`
        insert into policy_version (
          policy_id, version_number, effective_from, effective_to, holder_party_id, product_reference,
          term_start_date, term_end_date, renewal_mode, premium, currency, status, endorsement_id,
          producer, total_premium, sum_insured, payment_method, source_event_type, source_event_id
        ) values (
          ${policyId}, ${siguiente.version_number}, ${siguiente.effective_from}::date, null, ${siguiente.holder_party_id},
          ${siguiente.product_reference}, ${siguiente.term_start_date}::date, ${siguiente.term_end_date}::date,
          ${siguiente.renewal_mode}, ${siguiente.premium}::numeric, ${siguiente.currency}, ${siguiente.status}, ${e.id},
          ${siguiente.producer}, ${siguiente.total_premium}::numeric, ${siguiente.sum_insured}::numeric, ${siguiente.payment_method},
          'Zoho.refacturacion', ${e.source_reference}
        )
        returning id::text as id`
      if (creada === undefined) throw new Error('la versión no se guardó')
      actual = { ...siguiente, id: creada.id }
      versiones += 1
      cambio = true
    }
    if (cambio) {
      polizas += 1
      if (estadoInicial !== POLICY_STATUS.vigente && actual.status === POLICY_STATUS.vigente) pasanAVigente += 1
    }
  }

  return { polizas, versiones, conImportes, pasanAVigente, omitidas }
}
