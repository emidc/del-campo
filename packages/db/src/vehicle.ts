// Automotores de un cliente y de sus pólizas (0035 y 0082). Cada uno lleva patente o
// chasis, y ninguno se repite en todo Broker OS; un automotor es de un solo cliente y puede estar en varias pólizas. Corren
// con el Ejecutor que les dan: desde la app, la transacción restringida de `conDatos`.

import type postgres from 'postgres'

type QueryExecutor = postgres.Sql | postgres.TransactionSql

export interface VehicleData {
  /** `null` en un 0 km que todavía no la tiene; en ese caso lleva chasis. */
  readonly plate: string | null
  readonly chassis: string | null
  readonly engine: string | null
  readonly brand: string | null
  readonly model: string | null
  readonly year: number | null
}

export interface Vehicle extends VehicleData {
  readonly id: string
  readonly partyId: string
}

/** La patente como se guarda: mayúsculas, sin espacios, guiones ni puntos. `null` si no sirve. */
export const normalizePlate = (raw: string): string | null => {
  const plate = raw.toUpperCase().replace(/[\s.-]/g, '')
  return /^[A-Z0-9]{2,12}$/.test(plate) ? plate : null
}

/** Un número de chasis o de motor como se guarda. `null` si está vacío, `undefined` si no sirve. */
const numero = (raw: string, forma: RegExp): string | null | undefined => {
  const valor = raw.toUpperCase().replace(/[\s.*/-]/g, '')
  if (valor === '') return null
  return forma.test(valor) ? valor : undefined
}

/** El chasis como se guarda. `null` si está vacío, `undefined` si no sirve. */
export const normalizeChassis = (raw: string): string | null | undefined => numero(raw, /^[A-Z0-9]{4,25}$/)

const texto = (raw: string, max: number): string | null | undefined => {
  const valor = raw.trim().replace(/\s+/g, ' ')
  if (valor === '') return null
  return valor.length <= max ? valor : undefined
}

/**
 * Los datos de un automotor listos para guardar, o `null` si algo no sirve: lleva
 * patente o chasis; motor, marca, modelo y año son opcionales. El año, de 1900 al año que viene.
 */
export const cleanVehicle = (raw: Readonly<Record<keyof VehicleData, string>>): VehicleData | null => {
  const plate = raw.plate.trim() === '' ? null : normalizePlate(raw.plate)
  if (plate === null && raw.plate.trim() !== '') return null
  const chassis = normalizeChassis(raw.chassis)
  const engine = numero(raw.engine, /^[A-Z0-9]{2,30}$/)
  const brand = texto(raw.brand, 80)
  const model = texto(raw.model, 120)
  if (chassis === undefined || engine === undefined || brand === undefined || model === undefined) return null
  if (plate === null && chassis === null) return null
  const a = raw.year.trim()
  if (a === '') return { plate, chassis, engine, brand, model, year: null }
  const n = /^\d{4}$/.test(a) ? Number(a) : NaN
  if (!(n >= 1900 && n <= new Date().getFullYear() + 1)) return null
  return { plate, chassis, engine, brand, model, year: n }
}

/** Los automotores de un cliente, por patente; al final, los que no tienen. */
export const listVehicles = async (sql: QueryExecutor, partyId: string): Promise<Vehicle[]> =>
  sql<Vehicle[]>`select id, party_id as "partyId", plate, chassis, engine, brand, model, year from vehicle where party_id = ${partyId} order by plate, chassis`

/** Los automotores de una póliza, por patente; al final, los que no tienen. */
export const listPolicyVehicles = async (sql: QueryExecutor, policyId: string): Promise<Vehicle[]> =>
  sql<Vehicle[]>`
    select v.id, v.party_id as "partyId", v.plate, v.chassis, v.engine, v.brand, v.model, v.year
    from policy_vehicle pv join vehicle v on v.id = pv.vehicle_id
    where pv.policy_id = ${policyId}
    order by v.plate, v.chassis`

/** Si la patente o el chasis ya están en otro automotor. */
const tomado = async (sql: QueryExecutor, { plate, chassis }: VehicleData, salvo: string | null): Promise<boolean> => {
  const [fila] = await sql<{ n: number }[]>`
    select count(*)::int as n from vehicle
    where (plate = ${plate}::text or chassis = ${chassis}::text) and (${salvo}::uuid is null or id <> ${salvo}::uuid)`
  return (fila?.n ?? 0) > 0
}

export type VehicleResult = { readonly kind: 'ok'; readonly id: string } | { readonly kind: 'duplicate' } | { readonly kind: 'not_found' }

/** Agrega un automotor a un cliente. Si la patente o el chasis ya están en Broker OS, no agrega nada. */
export const addVehicle = async (sql: QueryExecutor, partyId: string, data: VehicleData): Promise<VehicleResult> => {
  if (await tomado(sql, data, null)) return { kind: 'duplicate' }
  const [row] = await sql<{ id: string }[]>`
    insert into vehicle (party_id, plate, chassis, engine, brand, model, year, created_by_user_id)
    values (${partyId}, ${data.plate}, ${data.chassis}, ${data.engine}, ${data.brand}, ${data.model}, ${data.year}, authz.usuario())
    returning id`
  if (row === undefined) throw new Error('el automotor no se guardó')
  return { kind: 'ok', id: row.id }
}

/** Corrige un automotor de ese cliente. La patente y el chasis no pueden estar en otro automotor. */
export const updateVehicle = async (sql: QueryExecutor, partyId: string, id: string, data: VehicleData): Promise<VehicleResult> => {
  if (await tomado(sql, data, id)) return { kind: 'duplicate' }
  const rows = await sql<{ id: string }[]>`
    update vehicle
    set plate = ${data.plate}, chassis = ${data.chassis}, engine = ${data.engine}, brand = ${data.brand}, model = ${data.model}, year = ${data.year},
        updated_by_user_id = authz.usuario(), updated_at = clock_timestamp()
    where id = ${id} and party_id = ${partyId}
    returning id`
  return rows.length === 1 ? { kind: 'ok', id } : { kind: 'not_found' }
}

/** Borra un automotor de ese cliente, y con él sus vínculos con pólizas. `false` si no era suyo. */
export const deleteVehicle = async (sql: QueryExecutor, partyId: string, id: string): Promise<boolean> => {
  const rows = await sql<{ id: string }[]>`delete from vehicle where id = ${id} and party_id = ${partyId} returning id`
  return rows.length === 1
}

/**
 * Suma a la póliza un automotor del cliente indicado (el tomador). `false` si el automotor
 * no es de ese cliente. Si ya estaba en la póliza, no hace nada.
 */
export const linkVehicle = async (sql: QueryExecutor, policyId: string, partyId: string, vehicleId: string): Promise<boolean> => {
  const [propio] = await sql<{ id: string }[]>`select id from vehicle where id = ${vehicleId} and party_id = ${partyId}`
  if (propio === undefined) return false
  await sql`
    insert into policy_vehicle (policy_id, vehicle_id, created_by_user_id)
    values (${policyId}, ${vehicleId}, authz.usuario())
    on conflict do nothing`
  return true
}

/** Quita un automotor de la póliza. El automotor sigue en su cliente. */
export const unlinkVehicle = async (sql: QueryExecutor, policyId: string, vehicleId: string): Promise<boolean> => {
  const rows = await sql<{ id: string }[]>`
    delete from policy_vehicle where policy_id = ${policyId} and vehicle_id = ${vehicleId} returning vehicle_id as id`
  return rows.length === 1
}

const sinAcentos = (valor: string): string =>
  valor
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()

const TIPOS_CON_AUTOMOTORES = new Set(['automotor', 'motovehiculo', 'flota automotor', 'trailer'])

/** Si una póliza con ese tipo de riesgo lleva la sección Automotores. */
export const riskTypeHasVehicles = (riskType: string | null): boolean => riskType !== null && TIPOS_CON_AUTOMOTORES.has(sinAcentos(riskType))

export interface VehicleOwner {
  readonly vehicle: Vehicle
  readonly ownerName: string | null
  readonly policies: readonly { readonly policyId: string; readonly policyNumber: string; readonly insurer: string }[]
}

/**
 * Los automotores con esa patente o ese chasis (ya normalizados), con su cliente y sus pólizas.
 * Ninguno si no están en Broker OS; dos si la patente es de uno y el chasis de otro.
 */
export const findVehicles = async (sql: QueryExecutor, { plate, chassis }: Pick<VehicleData, 'plate' | 'chassis'>): Promise<VehicleOwner[]> => {
  const vehicles = await sql<(Vehicle & { ownerName: string | null })[]>`
    select v.id, v.party_id as "partyId", v.plate, v.chassis, v.engine, v.brand, v.model, v.year,
      coalesce(p.display_name_cache, o.legal_name, pp.first_name || ' ' || pp.last_name) as "ownerName"
    from vehicle v
    join party p on p.id = v.party_id
    left join organization_profile o on o.party_id = p.id
    left join person_profile pp on pp.party_id = p.id
    where v.plate = ${plate}::text or v.chassis = ${chassis}::text`
  if (vehicles.length === 0) return []
  const policies = await sql<{ vehicleId: string; policyId: string; policyNumber: string; insurer: string }[]>`
    select pv.vehicle_id as "vehicleId", po.id as "policyId", po.policy_number as "policyNumber", i.canonical_name as insurer
    from policy_vehicle pv join policy po on po.id = pv.policy_id join insurer i on i.id = po.insurer_id
    where pv.vehicle_id in ${sql(vehicles.map((v) => v.id))}
    order by po.created_at`
  return vehicles.map(({ ownerName, ...vehicle }) => ({
    vehicle,
    ownerName,
    policies: policies.filter((p) => p.vehicleId === vehicle.id).map(({ policyId, policyNumber, insurer }) => ({ policyId, policyNumber, insurer })),
  }))
}

/** El tomador de la póliza: el de la versión abierta o, si no hay, el de la más reciente. */
export const policyHolder = async (sql: QueryExecutor, policyId: string): Promise<string | null> => {
  const [fila] = await sql<{ holder: string }[]>`
    select holder_party_id as holder from policy_version
    where policy_id = ${policyId}
    order by (effective_to is null) desc, version_number desc
    limit 1`
  return fila?.holder ?? null
}
