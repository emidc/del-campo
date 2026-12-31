// Cargar coberturas sin duplicarlas (0083_coberturas_sin_duplicar.sql). Primero se compara lo
// pedido con todo lo que la póliza ya tiene y después, si nada lo impide, se guarda sólo lo nuevo.
// Un reintento, una carga parcial y una comprobación previa son la misma comparación.
//
// Broker OS compara textos, no los interpreta: si cambia el detalle, lo revisa una persona.

import type postgres from 'postgres'

import type { LoadedCoverage, NewCoverage } from './riesgos.ts'
import { listLocations, readCoverages, recordCoverage, voidCoverage } from './riesgos.ts'

type QueryExecutor = postgres.Sql | postgres.TransactionSql

export interface CoverageRequest extends Omit<NewCoverage, 'policyId' | 'occurrence'> {
  /** Cómo la nombra esta llamada, para que otra fila la reemplace. No se guarda. */
  readonly ref: string | null
  /** La fila de esta misma llamada que reemplaza, por su `ref`. */
  readonly replacesRef: string | null
  /** Una ubicación que todavía no se creó. Sólo sirve para comprobar. */
  readonly locationRef: string | null
  /** Cuál de las coberturas iguales del contrato es. */
  readonly occurrence: number
  /** Se carga aunque una igual esté anulada: una persona confirmó que la anulación fue el error. */
  readonly evenIfVoided?: boolean
}

export type CoverageRowStatus = 'NEW' | 'EXISTING' | 'OTHER_REFERENCE' | 'CONTRACT_DIFFERENCE' | 'CONFLICT' | 'MISSING_REFERENCE'

export interface CoverageRowDifference {
  readonly field: 'monto' | 'moneda' | 'base_del_limite' | 'franquicia' | 'detalle' | 'documento' | 'pagina_o_clausula'
  readonly existing: string | null
  readonly requested: string | null
}

export interface CoverageRowPlan {
  readonly status: CoverageRowStatus
  /** La que ya está cargada y corresponde a esta fila. */
  readonly existingId: string | null
  readonly occurrence: number
  readonly differences: readonly CoverageRowDifference[]
  readonly reason: string | null
}

/** Una fila cargada por error que hay que anular. */
export interface CoverageVoid {
  readonly coverageId: string
  readonly reason: string
}

export interface CoverageVoidPlan {
  readonly coverageId: string
  readonly status: 'TO_VOID' | 'ALREADY_VOIDED' | 'CONFLICT' | 'MISSING_REFERENCE'
  readonly reason: string | null
}

/** La misma regla que `cobertura_comparable` en la base. */
const comparable = (t: string | null | undefined): string =>
  (t ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

/** El detalle conserva las tildes: sólo se ignoran mayúsculas y espacios. */
const mismoDetalle = (a: string | null | undefined, b: string | null | undefined): boolean => {
  const limpio = (t: string | null | undefined) => (t ?? '').replace(/\s+/g, ' ').trim().toLowerCase()
  return limpio(a) === limpio(b)
}

const importe = (n: number | string | null | undefined): number | null => (n === null || n === undefined ? null : Number(n))
const enTexto = (n: number | string | null | undefined): string | null => (n === null || n === undefined ? null : String(n))

const diferencias = (e: LoadedCoverage, c: CoverageRequest) => {
  const campo = (field: CoverageRowDifference['field'], existing: string | null, requested: string | null | undefined, igual: boolean) =>
    igual ? [] : [{ field, existing, requested: requested ?? null }]
  return {
    economicas: [
      ...campo('monto', e.limitAmount, enTexto(c.limitAmount), importe(e.limitAmount) === importe(c.limitAmount)),
      ...campo('moneda', e.currency, c.currency, (e.currency ?? null) === (c.currency ?? null)),
      ...campo('base_del_limite', e.limitBasis, c.limitBasis, comparable(e.limitBasis) === comparable(c.limitBasis)),
      ...campo('franquicia', e.deductible, c.deductible, comparable(e.deductible) === comparable(c.deductible)),
    ],
    detalle: campo('detalle', e.detail, c.detail, mismoDetalle(e.detail, c.detail)),
    referencia: [
      ...campo('documento', e.sourceDocument, c.sourceDocument, comparable(e.sourceDocument) === comparable(c.sourceDocument)),
      ...campo('pagina_o_clausula', e.sourceLocation, c.sourceLocation, comparable(e.sourceLocation) === comparable(c.sourceLocation)),
    ],
  }
}

export interface CoverageContext {
  /** Sin las anuladas. */
  readonly existing: readonly LoadedCoverage[]
  /** Las anuladas antes de esta llamada: la que las anula puede volver a cargarlas corregidas. */
  readonly voided: readonly LoadedCoverage[]
  /** Las ubicaciones de los titulares de la póliza. */
  readonly locationIds: ReadonlySet<string>
  readonly endorsementIds: ReadonlySet<string>
}

const plan = (status: CoverageRowStatus, occurrence: number, resto: Partial<CoverageRowPlan> = {}): CoverageRowPlan => ({
  status, occurrence, existingId: null, differences: [], reason: null, ...resto,
})

/** Qué pasaría con cada anulación. Una fila que otra reemplazó sólo se anula junto con esa otra. */
export const planVoids = (voids: readonly CoverageVoid[], history: readonly LoadedCoverage[]): readonly CoverageVoidPlan[] => {
  const pedidas = new Set(voids.map((v) => v.coverageId))
  return voids.map(({ coverageId }) => {
    const c = history.find((e) => e.id === coverageId)
    if (c === undefined) return { coverageId, status: 'MISSING_REFERENCE', reason: 'La cobertura no existe o no es de esa póliza.' }
    if (c.voidedAt !== null) return { coverageId, status: 'ALREADY_VOIDED', reason: null }
    if (c.confirmed) return { coverageId, status: 'CONFLICT', reason: 'El equipo ya confirmó esa cobertura: la corrige una persona.' }
    const siguiente = history.find((e) => e.replacesId === coverageId && e.voidedAt === null)
    return siguiente !== undefined && !pedidas.has(siguiente.id)
      ? { coverageId, status: 'CONFLICT', reason: `La reemplaza ${siguiente.id}: anular también esa y volver a cargarla.` }
      : { coverageId, status: 'TO_VOID', reason: null }
  })
}

/** Una baja no describe la cobertura: es la que termina, sin condiciones económicas. */
const completarBajas = (rows: readonly CoverageRequest[], existing: readonly LoadedCoverage[]): readonly CoverageRequest[] => {
  const completa = (r: CoverageRequest, vistas: ReadonlySet<string>): CoverageRequest => {
    if (r.isRemoval !== true) return r
    const enLlamada = r.replacesRef === null || vistas.has(r.replacesRef) ? undefined : rows.find((x) => x.ref === r.replacesRef)
    const de = enLlamada === undefined ? existing.find((e) => e.id === r.replacesId) : completa(enLlamada, new Set([...vistas, r.replacesRef ?? '']))
    if (de === undefined) return r
    return {
      ...r, kind: de.kind, coverage: de.coverage, locationId: de.locationId ?? null, locationRef: 'locationRef' in de ? de.locationRef : null,
      itemNumber: de.itemNumber ?? null, asset: de.asset ?? null,
    }
  }
  return rows.map((r) => completa(r, new Set()))
}

/** Qué pasaría con cada fila, en el orden en que vino. No escribe. */
export const planCoverages = (requested: readonly CoverageRequest[], ctx: CoverageContext): readonly CoverageRowPlan[] => {
  const rows = completarBajas(requested, ctx.existing)
  const planes: (CoverageRowPlan | undefined)[] = rows.map(() => undefined)
  const pedida = (i: number): CoverageRequest => {
    const r = rows[i]
    if (r === undefined) throw new Error(`no hay fila ${String(i)}`)
    return r
  }
  const porId = new Map(ctx.existing.map((e) => [e.id, e]))
  const reemplazadaPor = new Map(ctx.existing.flatMap((e) => (e.replacesId === null ? [] : [[e.replacesId, e] as const])))
  const porRef = new Map(rows.flatMap((r, i) => (r.ref === null ? [] : [[r.ref, i] as const])))

  // Qué reemplaza cada fila: el id de una cargada, o `fila:n` si es una nueva de esta llamada.
  const reemplazaA = (i: number): string | null => {
    const r = rows[i]
    if (r === undefined) return null
    if (r.replacesRef === null) return r.replacesId ?? null
    const j = porRef.get(r.replacesRef)
    return j === undefined ? null : (planes[j]?.existingId ?? `fila:${String(j)}`)
  }

  // Lo que hace que una cobertura sea esa y no otra, sin el número de repetición.
  const lugar = (c: Pick<LoadedCoverage, 'kind' | 'coverage'> & Pick<CoverageRequest, 'locationId' | 'itemNumber' | 'asset' | 'isRemoval'>, ubicacion: string | null) =>
    [c.kind, comparable(c.coverage), ubicacion ?? '', comparable(c.itemNumber), comparable(c.asset), c.isRemoval === true ? 'baja' : ''].join('|')
  const ubicacionDe = (r: CoverageRequest): string | null => r.locationId ?? (r.locationRef === null ? null : `ref:${r.locationRef}`)
  const identidad = (l: string, endoso: string | null, desde: string, reemplaza: string | null) => [l, endoso ?? '', desde, reemplaza ?? ''].join('|')

  const cargadas = new Map<string, LoadedCoverage[]>()
  for (const e of ctx.existing) {
    const k = identidad(lugar(e, e.locationId), e.endorsementId, e.effectiveFrom, e.replacesId)
    cargadas.set(k, [...(cargadas.get(k) ?? []), e])
  }

  /** Lo que impide siquiera comparar la fila. */
  const falta = (r: CoverageRequest): string | null => {
    if (r.locationId !== null && r.locationId !== undefined && !ctx.locationIds.has(r.locationId)) return 'La ubicación no existe o no es de un titular de la póliza.'
    if (r.endorsementId !== null && !ctx.endorsementIds.has(r.endorsementId)) return 'El endoso no existe o no es de esa póliza.'
    if (r.replacesId !== null && r.replacesId !== undefined && !porId.has(r.replacesId)) return 'La cobertura que se reemplaza no existe o no es de esa póliza.'
    if (r.replacesRef !== null && !porRef.has(r.replacesRef)) return `Ninguna fila de esta llamada tiene ref "${r.replacesRef}".`
    return null
  }

  const pendientes = new Set(rows.keys())
  for (const [i, r] of rows.entries()) {
    const motivo = falta(r)
    if (motivo === null) continue
    planes[i] = plan('MISSING_REFERENCE', r.occurrence, { reason: motivo })
    pendientes.delete(i)
  }

  const comparar = (indices: readonly number[], iguales: readonly LoadedCoverage[]): void => {
    const libres = new Set(iguales)
    const usar = (i: number, e: LoadedCoverage) => {
      const d = diferencias(e, pedida(i))
      libres.delete(e)
      const base = { existingId: e.id }
      planes[i] =
        d.economicas.length > 0
          ? plan('CONFLICT', e.occurrence, { ...base, differences: [...d.economicas, ...d.detalle, ...d.referencia], reason: 'Ya está cargada con otras condiciones económicas.' })
          : d.detalle.length > 0
            ? plan('CONTRACT_DIFFERENCE', e.occurrence, { ...base, differences: [...d.detalle, ...d.referencia], reason: 'Ya está cargada con otro detalle contractual: tiene que revisarlo una persona.' })
            : plan(d.referencia.length > 0 ? 'OTHER_REFERENCE' : 'EXISTING', e.occurrence, { ...base, differences: d.referencia })
    }
    // Primero las que dicen lo mismo, sin mirar el número: el orden de las filas no importa.
    const sinPar: number[] = []
    for (const i of indices) {
      const r = pedida(i)
      const iguala = [...libres].filter((e) => {
        const d = diferencias(e, r)
        return d.economicas.length + d.detalle.length === 0
      })
      const e = iguala.find((x) => x.occurrence === r.occurrence) ?? iguala[0]
      if (e === undefined) sinPar.push(i)
      else usar(i, e)
    }
    const ocupados = new Set(iguales.map((e) => e.occurrence))
    for (const i of sinPar) {
      const r = pedida(i)
      // El número pedido es de una cargada: se compara con ésa o, si ya tiene par, con la que quede sin par.
      const e = ocupados.has(r.occurrence) ? ([...libres].find((x) => x.occurrence === r.occurrence) ?? [...libres][0]) : undefined
      if (e !== undefined) {
        usar(i, e)
        continue
      }
      let numero = r.occurrence
      if (ocupados.has(numero)) for (numero = 1; ocupados.has(numero); ) numero += 1
      ocupados.add(numero)
      planes[i] = plan('NEW', numero)
    }
  }

  const anuladas = new Map<string, LoadedCoverage[]>()
  for (const e of ctx.voided) {
    const k = [lugar(e, e.locationId), e.effectiveFrom].join('|')
    anuladas.set(k, [...(anuladas.get(k) ?? []), e])
  }

  /** Una fila nueva que la base rechazaría o que casi seguro es un error. */
  const objecion = (i: number, reemplaza: string | null): Partial<CoverageRowPlan> | null => {
    const r = pedida(i)
    const l = lugar({ ...r, itemNumber: r.itemNumber ?? null }, ubicacionDe(r))
    // Repetir una carga vieja no puede traer de vuelta el error que ya se corrigió.
    const anulada = r.evenIfVoided === true ? undefined : anuladas.get([l, r.effectiveFrom].join('|'))?.find((e) => {
      const d = diferencias(e, r)
      return d.economicas.length + d.detalle.length === 0
    })
    if (anulada !== undefined)
      return { existingId: anulada.id, reason: `Una igual se anuló por error de carga${anulada.voidReason === null ? '' : `: ${anulada.voidReason}`}. Si corresponde cargarla, mandar aunque_anulada.` }
    if (reemplaza === null) {
      if (r.occurrence > 1) return null
      const otra = ctx.existing.find((e) => !reemplazadaPor.has(e.id) && lugar(e, e.locationId) === l && (e.effectiveFrom !== r.effectiveFrom || e.endorsementId !== r.endorsementId))
      return otra === undefined
        ? null
        : { existingId: otra.id, reason: 'Esa cobertura ya está cargada con otra fecha de efecto o endoso. Si la cambia, mandar reemplaza_id; si el contrato la repite, declarar repeticion.' }
    }
    const anterior = reemplaza.startsWith('fila:') ? rows[Number(reemplaza.slice(5))] : porId.get(reemplaza)
    if (anterior === undefined) return null
    if (anterior.effectiveFrom > r.effectiveFrom) return { reason: 'El reemplazo no puede regir antes que la cobertura que reemplaza.' }
    if (anterior.isRemoval === true) return { reason: 'La cobertura ya está dada de baja. Si vuelve a regir, es una fila nueva, sin reemplazar.' }
    const ya = reemplazadaPor.get(reemplaza)
    if (ya !== undefined) return { existingId: ya.id, reason: 'La cobertura que se reemplaza ya fue reemplazada por otra: reemplazar la vigente.' }
    const cargada = porId.get(reemplaza)
    if (cargada !== undefined && r.isRemoval !== true && lugar(cargada, cargada.locationId) === l) {
      const d = diferencias(cargada, r)
      if (d.economicas.length + d.detalle.length === 0) return { existingId: cargada.id, reason: 'El reemplazo no cambia nada de la cobertura que reemplaza.' }
    }
    return null
  }

  // Una fila que reemplaza a otra de la llamada espera a que esa tenga su lugar.
  const lugarDeReemplazo = new Map<string, number>()
  while (pendientes.size > 0) {
    const listas = [...pendientes].filter((i) => {
      const ref = rows[i]?.replacesRef ?? null
      return ref === null || planes[porRef.get(ref) ?? -1] !== undefined
    })
    if (listas.length === 0) {
      for (const i of pendientes) planes[i] = plan('CONFLICT', rows[i]?.occurrence ?? 1, { reason: 'Las filas se reemplazan entre sí en círculo.' })
      break
    }
    const grupos = new Map<string, number[]>()
    for (const i of listas) {
      const r = pedida(i)
      const k = identidad(lugar({ ...r, itemNumber: r.itemNumber ?? null }, ubicacionDe(r)), r.endorsementId, r.effectiveFrom, reemplazaA(i))
      grupos.set(k, [...(grupos.get(k) ?? []), i])
      pendientes.delete(i)
    }
    for (const [k, indices] of grupos) {
      const numeros = indices.map((i) => rows[i]?.occurrence)
      if (new Set(numeros).size < numeros.length) {
        for (const i of indices) planes[i] = plan('CONFLICT', rows[i]?.occurrence ?? 1, { reason: 'La llamada trae filas iguales con el mismo número. Si el contrato las repite, declarar repeticion 1, 2, 3…' })
        continue
      }
      comparar(indices, cargadas.get(k) ?? [])
    }
    for (const i of listas) {
      const p = planes[i]
      if (p?.status !== 'NEW') continue
      const reemplaza = reemplazaA(i)
      const o = objecion(i, reemplaza)
      if (o !== null) planes[i] = plan('CONFLICT', p.occurrence, o)
      else if (reemplaza !== null) {
        if (lugarDeReemplazo.has(reemplaza)) planes[i] = plan('CONFLICT', p.occurrence, { reason: 'Dos filas de esta llamada reemplazan a la misma cobertura.' })
        else lugarDeReemplazo.set(reemplaza, i)
      }
    }
  }
  return planes.map((p) => p ?? plan('CONFLICT', 1))
}

export interface CoverageLoad {
  readonly rows: readonly (CoverageRowPlan & { /** La guardada o la que ya estaba; `null` si falta resolverla. */ readonly id: string | null })[]
  readonly saved: number
  readonly voids: readonly CoverageVoidPlan[]
}

const FRENAN: ReadonlySet<string> = new Set(['CONFLICT', 'MISSING_REFERENCE'])
const RESUELTAS: ReadonlySet<CoverageRowStatus> = new Set(['EXISTING', 'OTHER_REFERENCE'])

/**
 * Compara las filas con la póliza, anula las que se cargaron por error y guarda las nuevas; con
 * un conflicto o una referencia faltante no cambia nada. `null` si la póliza no existe o no se
 * puede leer. Bloquea la póliza: de dos cargas a la vez, la segunda ve lo que guardó la primera.
 */
export const loadCoverages = async (
  sql: QueryExecutor,
  policyId: string,
  rows: readonly CoverageRequest[],
  { dryRun, voids = [], signature = { agent: null, executionId: null } }: {
    readonly dryRun: boolean
    readonly voids?: readonly CoverageVoid[]
    /** Con qué firma quedan las anulaciones. */
    readonly signature?: { readonly agent: string | null; readonly executionId: string | null }
  },
): Promise<CoverageLoad | null> => {
  if (!dryRun) await sql`select 1 from policy where id = ${policyId} for update`
  const lectura = await readCoverages(sql, policyId, '9999-12-31', true)
  if (lectura === null) return null
  const history = lectura.history ?? []
  const titulares = await sql<{ id: string }[]>`select distinct holder_party_id as id from policy_version where policy_id = ${policyId}`
  const locationIds = new Set<string>()
  for (const t of titulares) for (const l of await listLocations(sql, t.id)) locationIds.add(l.id)
  const endosos = await sql<{ id: string }[]>`select id from endorsement where policy_id = ${policyId}`

  const anulaciones = planVoids(voids, history)
  const voidingNow = new Set(anulaciones.flatMap((v) => (v.status === 'TO_VOID' ? [v.coverageId] : [])))
  const existing = history.filter((e) => e.voidedAt === null && !voidingNow.has(e.id))
  const completas = completarBajas(rows, existing)
  const planes = planCoverages(completas, {
    existing, voided: history.filter((e) => e.voidedAt !== null), locationIds, endorsementIds: new Set(endosos.map((e) => e.id)),
  })

  const ids: (string | null)[] = planes.map((p) => (RESUELTAS.has(p.status) ? p.existingId : null))
  let saved = 0
  const frena = planes.some((p) => FRENAN.has(p.status)) || anulaciones.some((v) => FRENAN.has(v.status))
  if (!dryRun && !frena) {
    // De la más nueva de cada cadena hacia atrás: no se anula una fila que otra todavía reemplaza.
    const pendientes = new Map(history.filter((e) => voidingNow.has(e.id)).map((e) => [e.id, e]))
    while (pendientes.size > 0) {
      const reemplazadas = new Set([...pendientes.values()].map((e) => e.replacesId))
      const listas = [...pendientes.keys()].filter((id) => !reemplazadas.has(id))
      if (listas.length === 0) throw new Error('las anulaciones se reemplazan en círculo')
      for (const id of listas) {
        const motivo = voids.find((v) => v.coverageId === id)?.reason ?? ''
        if (!(await voidCoverage(sql, { coverageId: id, reason: motivo, ...signature }))) throw new Error('la cobertura no se anuló')
        pendientes.delete(id)
      }
    }
    const porRef = new Map(completas.flatMap((r, i) => (r.ref === null ? [] : [[r.ref, i] as const])))
    // Las que reemplazan a otra de la llamada, después de ésa.
    const guardar = async (i: number): Promise<string | null> => {
      const [fila, p] = [completas[i], planes[i]]
      if (fila === undefined || p === undefined) return null
      if (p.status !== 'NEW') return p.existingId
      if (ids[i] !== null && ids[i] !== undefined) return ids[i]
      const j = fila.replacesRef === null ? undefined : porRef.get(fila.replacesRef)
      const replacesId = j === undefined ? (fila.replacesId ?? null) : await guardar(j)
      ids[i] = await recordCoverage(sql, { ...fila, policyId, replacesId, occurrence: p.occurrence })
      saved += 1
      return ids[i]
    }
    for (const i of completas.keys()) await guardar(i)
  }
  return { rows: planes.map((p, i) => ({ ...p, id: ids[i] ?? null })), saved, voids: anulaciones }
}
