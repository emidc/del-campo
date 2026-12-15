// Notas de los siniestros de Zoho → notas del siniestro en Broker OS (0053). Lee el export
// «Notas_Siniestros»: cada nota cuelga de un siniestro por «ID principal.id», el «ID de
// registro» del siniestro que guarda `claim.source_record_id`.
//
// - Entran como notas del siniestro (`service_case_event` NOTA) con la fecha de Zoho y el «ID
//   de registro» de la nota: correr de nuevo no duplica.
// - Quién la escribió en Zoho va al principio del texto; en Broker OS quedan a nombre de quien
//   importa, como el alta de los siniestros.
// - El HTML de Zoho se pasa a texto, como en las notas de los clientes.
// - Se cuentan, sin cargar, las de siniestros que no están en Broker OS y las vacías.

import type { Ejecutor } from './db.ts'
import { COLUMNAS_NOTA, textoDeNota } from './notas-zoho.ts'

type Fila = Readonly<Record<string, string | undefined>>

export interface ResumenDeNotas {
  readonly leidas: number
  readonly yaImportadas: number
  readonly aImportar: number
  /** Su siniestro no está en Broker OS (no tenía cliente o no vino en el export). */
  readonly sinSiniestro: number
  readonly vacias: number
}

const FECHA = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/

/** El texto de la nota: quién la escribió en Zoho, el título y el contenido. */
export const textoDeNotaDeSiniestro = (f: Fila): string | null => {
  const titulo = textoDeNota(f[COLUMNAS_NOTA.titulo] ?? '').replace(/\s+/g, ' ').trim()
  const contenido = textoDeNota((f[COLUMNAS_NOTA.contenido] ?? '').replace(/\r\n/g, '\n')).trim()
  if (titulo === '' && contenido === '') return null
  const autor = (f[COLUMNAS_NOTA.autor] ?? '').trim()
  return [
    autor === '' ? 'En Zoho:' : `En Zoho, ${autor}:`,
    titulo === '' || contenido.startsWith(titulo) ? null : titulo,
    contenido === '' ? null : contenido,
  ]
    .filter((x) => x !== null)
    .join('\n')
    .slice(0, 20000)
}

/** Carga las notas de los siniestros ya importados. `usuario` es a nombre de quién quedan. */
export const importarNotasDeSiniestros = async (sql: Ejecutor, filas: readonly Fila[], usuario: string): Promise<ResumenDeNotas> => {
  const porId = new Map<string, Fila>()
  for (const f of filas) {
    const id = (f[COLUMNAS_NOTA.id] ?? '').trim()
    if (id !== '') porId.set(id, f)
  }
  const ids = [...porId.keys()]
  const yaEstan = new Set(
    (await sql<{ id: string }[]>`select source_record_id as id from service_case_event where source_record_id = any(${ids}::text[])`).map(
      (r) => r.id,
    ),
  )
  const siniestros = new Map(
    (
      await sql<{ zoho: string; id: string }[]>`
        select source_record_id as zoho, service_case_id::text as id from claim where source_system = 'Zoho'`
    ).map((r) => [r.zoho, r.id]),
  )
  let sinSiniestro = 0
  let vacias = 0
  const altas: { id: string; caso: string; body: string; en: string | null }[] = []
  for (const [id, f] of porId) {
    if (yaEstan.has(id)) continue
    const caso = siniestros.get((f[COLUMNAS_NOTA.principal] ?? '').trim())
    if (caso === undefined) {
      sinSiniestro += 1
      continue
    }
    const body = textoDeNotaDeSiniestro(f)
    if (body === null) {
      vacias += 1
      continue
    }
    const fecha = FECHA.exec((f[COLUMNAS_NOTA.creada] ?? '').trim())
    altas.push({ id, caso, body, en: fecha === null ? null : `${fecha[1] ?? ''}T${fecha[2] ?? ''}-03:00` })
  }
  if (altas.length > 0) {
    await sql`
      insert into service_case_event (service_case_id, kind, body, author_user_id, created_at, source_record_id)
      select z.caso, 'NOTA', z.body, ${usuario}::uuid, coalesce(z.en, clock_timestamp()), z.id
      from jsonb_to_recordset(${sql.json(altas)}) as z(id text, caso uuid, body text, en timestamptz)
      on conflict (source_record_id) where source_record_id is not null do nothing
    `
  }
  return { leidas: porId.size, yaImportadas: yaEstan.size, aImportar: altas.length, sinSiniestro, vacias }
}
