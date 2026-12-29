// La carpeta de Drive de una gestión (0077_carpeta_de_gestion.sql). La carpeta vive en Drive:
// acá sólo está el enlace. Los siniestros guardan el suyo en `claim`.

import type postgres from 'postgres'

import { cleanClaimDriveFolder } from './claim.ts'

type QueryExecutor = postgres.Sql | postgres.TransactionSql

/**
 * El enlace de la gestión. Una caución que no lo tiene toma el de la última del mismo cliente
 * que lo tenga: la carpeta de cauciones de un cliente es una sola.
 */
export const getCaseFolder = async (sql: QueryExecutor, id: string): Promise<string | null> => {
  const [r] = await sql<{ url: string }[]>`
    select o.drive_folder_url as url
    from service_case c
    join service_case o on o.id = c.id or (c.kind = 'CAUCION' and o.kind = 'CAUCION' and o.party_id = c.party_id)
    where c.id = ${id} and o.drive_folder_url is not null
    order by (o.id = c.id) desc, o.updated_at desc
    limit 1`
  return r?.url ?? null
}

/** Guarda el enlace en la gestión; vacío lo quita. `false` si no es una carpeta de Drive. */
export const saveCaseFolder = async (sql: QueryExecutor, id: string, url: string): Promise<boolean> => {
  const carpeta = cleanClaimDriveFolder(url)
  if (carpeta === undefined) return false
  const filas = await sql`
    update service_case set drive_folder_url = ${carpeta}, updated_at = now()
    where id = ${id} and kind <> 'SINIESTRO' returning id`
  if (filas.length !== 1) throw new Error('gestión inexistente o fuera de alcance')
  return true
}
