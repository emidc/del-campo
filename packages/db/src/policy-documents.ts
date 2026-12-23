// Los documentos de una póliza y de sus endosos en una sola lista: el enlace de
// la póliza (cargado por el equipo o traído de Zoho), el de cada endoso, la carpeta y los vínculos documentales. La usan la
// ficha, los listados y el MCP, para que todos digan lo mismo. Un archivo de Drive aparece una
// sola vez, con todos los lugares de los que sale.

import type postgres from 'postgres'

import { driveFileId, driveFolderId } from './zoho-links/drive-url.ts'

type QueryExecutor = postgres.Sql | postgres.TransactionSql

export type PolicyDocumentType = 'POLIZA' | 'ENDOSO' | 'CERTIFICADO' | 'CARPETA'

export interface PolicyDocumentSource {
  readonly source: 'POLICY' | 'ENDORSEMENT' | 'DOCUMENT_LINK'
  readonly endorsementId: string | null
  readonly endorsementNumber: string | null
}

export interface PolicyDocument {
  readonly type: PolicyDocumentType
  readonly driveFileId: string
  readonly driveUrl: string | null
  /** El enlace sólo lo informó Zoho: nadie comprobó que sea de esta póliza (D-0064). */
  readonly unverified: boolean
  readonly sources: readonly PolicyDocumentSource[]
}

interface Row {
  readonly policy_id: string
  readonly source: PolicyDocumentSource['source']
  readonly folder: boolean
  readonly kind: string | null
  readonly file_id: string | null
  readonly url: string | null
  readonly unverified: boolean
  readonly endorsement_id: string | null
  readonly endorsement_number: string | null
}

const typeOf = (row: Row): PolicyDocumentType =>
  row.folder ? 'CARPETA' : row.source === 'ENDORSEMENT' ? 'ENDOSO' : /certific/i.test(row.kind ?? '') ? 'CERTIFICADO' : 'POLIZA'

/** El id en Drive. En los vínculos importados `drive_file_id` puede guardar la URL entera. */
const idOf = (row: Row): string => {
  const extract = row.folder ? driveFolderId : driveFileId
  for (const value of [row.url, row.file_id]) {
    const id = value === null ? null : extract(value)
    if (id !== null) return id
  }
  return row.file_id ?? row.url ?? ''
}

/**
 * Un vínculo comprobado vale mientras su referencia siga resuelta hacia él: si una persona lo
 * retiró, la fila de `document_link` queda pero ya no es un documento de la póliza.
 */
const current = (sql: QueryExecutor) => sql`
  (dl.link_level <> 'HUMAN' or exists (
    select 1 from external_reference er where er.resolution_status = 'RESOLVED' and er.resolved_target_id = dl.id))`

/** Los documentos de cada póliza pedida; una póliza sin documentos no está en el mapa. */
export const listPolicyDocuments = async (sql: QueryExecutor, policyIds: readonly string[]): Promise<ReadonlyMap<string, readonly PolicyDocument[]>> => {
  const documents = new Map<string, PolicyDocument[]>()
  if (policyIds.length === 0) return documents
  const rows = await sql<Row[]>`
    select * from (
      select 1 as position, p.id as policy_id, 'POLICY' as source, false as folder, null as kind, null as file_id, p.drive_url as url,
        false as unverified, null::uuid as endorsement_id, null as endorsement_number, p.created_at
      from policy p where p.id = any(${policyIds}::uuid[]) and p.drive_url is not null
      union all
      select 2, dl.resource_id, 'DOCUMENT_LINK', false, dl.document_kind, dl.drive_file_id, dl.drive_url,
        dl.link_level = 'ZOHO_UNVERIFIED', null, null, dl.created_at
      from document_link dl
      where dl.resource_type = 'POLICY' and dl.resource_id = any(${policyIds}::uuid[]) and dl.drive_item_type = 'FILE' and ${current(sql)}
      union all
      select 3, e.policy_id, 'ENDORSEMENT', false, null, null, e.drive_url, false, e.id, e.number, e.created_at
      from endorsement e where e.policy_id = any(${policyIds}::uuid[]) and e.drive_url is not null
      union all
      select 4, p.id, 'POLICY', true, null, null, p.drive_folder_url, false, null, null, p.created_at
      from policy p where p.id = any(${policyIds}::uuid[]) and p.drive_folder_url is not null
      union all
      select 5, dl.resource_id, 'DOCUMENT_LINK', true, dl.document_kind, dl.drive_file_id, dl.drive_url,
        dl.link_level = 'ZOHO_UNVERIFIED', null, null, dl.created_at
      from document_link dl
      where dl.resource_type = 'POLICY' and dl.resource_id = any(${policyIds}::uuid[]) and dl.drive_item_type = 'FOLDER' and ${current(sql)}
    ) found
    order by position, length(endorsement_number), endorsement_number, created_at, url`
  for (const row of rows) {
    const list = documents.get(row.policy_id) ?? []
    documents.set(row.policy_id, list)
    const id = idOf(row)
    const source = { source: row.source, endorsementId: row.endorsement_id, endorsementNumber: row.endorsement_number }
    const at = list.findIndex((d) => d.driveFileId === id)
    const seen = list[at]
    if (seen === undefined) list.push({ type: typeOf(row), driveFileId: id, driveUrl: row.url, unverified: row.unverified, sources: [source] })
    else list[at] = { ...seen, driveUrl: seen.driveUrl ?? row.url, unverified: seen.unverified && row.unverified, sources: [...seen.sources, source] }
  }
  return documents
}
