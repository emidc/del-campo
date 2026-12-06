// Listas de riesgos de una empresa (0030 y 0040): Riesgos, Acciones, Transferencia,
// Retenciones, Información faltante y Fuentes. Las columnas nacieron de la planilla de
// Antucura (17/11/2026) y se ajustaron con el ejercicio de Construcción y Minería
// (01/12/2026, modelo v2). Viven acá, no en la base: cambiarlas no requiere migrar.
// Corren con el Ejecutor que les dan: RLS decide qué se ve y `authz.usuario()` es quien actúa.

import type postgres from 'postgres'

type QueryExecutor = postgres.Sql | postgres.TransactionSql

export const RISK_LISTS = ['RIESGO', 'ACCION', 'TRANSFERENCIA', 'RETENCION', 'FALTANTE', 'FUENTE'] as const
export type RiskList = (typeof RISK_LISTS)[number]

export interface RiskListColumn {
  readonly key: string
  readonly label: string
  /** Se muestra en la fila resumida de la lista. */
  readonly summary?: boolean
  /** Texto largo: se edita en un área de texto. */
  readonly long?: boolean
  /**
   * `nivel`: un número de 1 a 5 (5 es lo peor). `opcion`: uno de `options`. `etiquetas`: uno o
   * más de `options`, separados por coma. `fecha`: un día, AAAA-MM-DD. Sin `kind` es texto libre.
   */
  readonly kind?: 'nivel' | 'opcion' | 'etiquetas' | 'fecha'
  readonly options?: readonly string[]
  /** Columna de la planilla anterior: se muestra y se edita sólo si el ítem la tiene cargada. */
  readonly legacy?: boolean
}

const NIVEL = { kind: 'nivel' } as const
const FECHA = { kind: 'fecha' } as const
const opcion = (...options: string[]) => ({ kind: 'opcion', options }) as const

export const RISK_LIST_COLUMNS: Readonly<Record<RiskList, readonly RiskListColumn[]>> = {
  RIESGO: [
    { key: 'ubicacion', label: 'Ubicación u obra' },
    { key: 'sector', label: 'Proceso o sector', summary: true },
    { key: 'riesgo', label: 'Riesgo', summary: true },
    { key: 'escenario', label: 'Escenario y consecuencia', long: true },
    { key: 'etiquetas', label: 'Etiquetas', summary: true, kind: 'etiquetas', options: ['Personas', 'Bienes materiales', 'Financiero'] },
    { key: 'probabilidad', label: 'Probabilidad', summary: true, ...NIVEL },
    { key: 'impacto', label: 'Impacto', summary: true, ...NIVEL },
    { key: 'vulnerabilidad', label: 'Vulnerabilidad', summary: true, ...NIVEL },
    { key: 'estado', label: 'Estado de la valoración', summary: true, ...opcion('Estimado', 'Condicional', 'Pendiente', 'Confirmado') },
    {
      key: 'tratamiento',
      label: 'Decisión de tratamiento',
      summary: true,
      ...opcion('Reducir', 'Transferir', 'Aceptar', 'Combinado', 'Sin decidir'),
    },
    { key: 'residual_aceptado_por', label: 'Quién aceptó lo residual' },
    { key: 'residual_aceptado_el', label: 'Cuándo lo aceptó', ...FECHA },
    { key: 'condicion', label: 'Condición (si es condicional)', long: true },
    { key: 'base', label: 'Base de la valoración', long: true },
    { key: 'fuentes', label: 'Fuentes' },
    { key: 'que_confirmar', label: 'Qué falta confirmar', long: true },
    { key: 'que_relevar', label: 'Qué relevar', long: true },
    { key: 'modalidad', label: 'Modalidad' },
    { key: 'evidencia_previa', label: 'Evidencia previa' },
    { key: 'estado_visita', label: 'Estado en visita' },
    { key: 'hallazgo', label: 'Hallazgo y evidencia', long: true },
    { key: 'base_probabilidad', label: 'Base de probabilidad', long: true, legacy: true },
    { key: 'base_vulnerabilidad', label: 'Base de vulnerabilidad', long: true, legacy: true },
    { key: 'probabilidad_revisada', label: 'Probabilidad revisada', legacy: true },
    { key: 'vulnerabilidad_revisada', label: 'Vulnerabilidad revisada', legacy: true },
    { key: 'impacto_revisado', label: 'Impacto revisado', legacy: true },
  ],
  ACCION: [
    { key: 'riesgos', label: 'Riesgos', summary: true },
    { key: 'accion', label: 'Acción', summary: true, long: true },
    { key: 'tipo', label: 'Tipo', summary: true, ...opcion('Reducir', 'Transferir', 'Aceptar') },
    { key: 'a_cargo_de', label: 'A cargo de', summary: true, ...opcion('Empresa', 'Del Campo') },
    { key: 'responsable_propuesto', label: 'Responsable propuesto' },
    { key: 'prioridad', label: 'Prioridad', summary: true, ...opcion('Crítica', 'Alta', 'Media', 'Baja') },
    {
      key: 'estado',
      label: 'Estado',
      summary: true,
      ...opcion('Pendiente', 'En curso', 'Ejecutada por verificar', 'Verificada', 'Descartada'),
    },
    { key: 'fecha_objetivo', label: 'Fecha objetivo', summary: true, ...FECHA },
    { key: 'disparador', label: 'Disparador o condición del plazo (p. ej. «antes de la próxima bajada»)' },
    { key: 'costo_implementacion', label: 'Costo de implementación (monto o «requiere cotización» y alcance)', long: true },
    { key: 'costo_recurrente', label: 'Costo recurrente' },
    { key: 'alternativa_menor_costo', label: 'Alternativa de menor costo y exposición que deja', long: true },
    { key: 'evidencia_cierre', label: 'Evidencia de cierre', long: true },
    { key: 'vista_cliente', label: 'En la vista para el cliente', ...opcion('Sí', 'No') },
    { key: 'fuentes', label: 'Fuentes' },
    { key: 'decision', label: 'Decisión de la empresa', long: true },
    { key: 'responsable_acordado', label: 'Responsable acordado' },
  ],
  TRANSFERENCIA: [
    { key: 'riesgos', label: 'Riesgos', summary: true },
    { key: 'poliza', label: 'Póliza, aseguradora y número', summary: true },
    { key: 'cobertura', label: 'Cobertura', summary: true },
    { key: 'que_cubre', label: 'Qué cubre', long: true },
    { key: 'limite', label: 'Límite o sublímite' },
    { key: 'deducible', label: 'Deducible o franquicia' },
    { key: 'cargas', label: 'Cargas y condiciones', long: true },
    { key: 'que_limita', label: 'Qué limita', long: true },
    { key: 'que_excluye', label: 'Exclusiones expresas', long: true },
    {
      key: 'estado',
      label: 'Estado',
      summary: true,
      ...opcion('Cubierto', 'Cubierto con límite', 'No cubierto', 'Sin póliza', 'Pendiente'),
    },
    { key: 'brecha', label: 'Brecha', summary: true, ...opcion('GAP comprobado', 'Por verificar') },
    { key: 'decision_sugerida', label: 'Decisión sugerida', long: true },
    { key: 'que_confirmar', label: 'Qué confirmar', long: true },
    { key: 'prioridad_contraparte', label: 'Prioridad y contraparte' },
    { key: 'fuentes', label: 'Fuentes' },
    { key: 'respuesta', label: 'Respuesta o evidencia', long: true },
    { key: 'estado_brecha', label: 'Estado de la brecha', long: true, legacy: true },
  ],
  RETENCION: [
    { key: 'riesgos', label: 'Riesgos', summary: true },
    { key: 'retencion', label: 'Parte que se retiene', summary: true, long: true },
    {
      key: 'motivo',
      label: 'Motivo',
      summary: true,
      ...opcion('Deducible', 'Sublímite superado', 'Exclusión', 'Sin cobertura', 'Riesgo aceptado'),
    },
    { key: 'por_que', label: 'Por qué se acepta o se propone aceptar', long: true },
    { key: 'monto', label: 'Monto o magnitud', long: true },
    { key: 'quien_aprueba', label: 'Quién debería aprobarlo', summary: true },
    { key: 'fuentes', label: 'Fuentes' },
  ],
  FALTANTE: [
    { key: 'que_falta', label: 'Qué falta', summary: true, long: true },
    { key: 'a_quien', label: 'A quién pedirlo', summary: true },
    { key: 'destraba', label: 'Qué riesgo o cobertura destraba', summary: true },
    { key: 'fuentes', label: 'Fuentes' },
  ],
  FUENTE: [
    { key: 'documento', label: 'Documento', summary: true },
    { key: 'uso', label: 'Uso en la matriz', summary: true, long: true },
    { key: 'enlace', label: 'Enlace' },
  ],
}

/** El prefijo con que se numera cada lista. */
export const RISK_LIST_PREFIX: Readonly<Record<RiskList, string>> = {
  RIESGO: 'R',
  ACCION: 'A',
  TRANSFERENCIA: 'T',
  RETENCION: 'RT',
  FALTANTE: 'PV',
  FUENTE: '',
}

export const MAX_FIELD_LENGTH = 4000

export type RiskItemFields = Readonly<Record<string, string>>

const sinAcentos = (texto: string): string =>
  texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[\s_]+/g, ' ').trim()

/** Un día real escrito AAAA-MM-DD (2026-02-30 no lo es). */
export const esFecha = (texto: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false
  const dia = new Date(`${texto}T00:00:00Z`)
  return !Number.isNaN(dia.getTime()) && dia.toISOString().slice(0, 10) === texto
}

/** La opción tal como está escrita en la columna, o null si no es una de ellas. */
const opcionDe = (columna: RiskListColumn, valor: string): string | null =>
  columna.options?.find((o) => sinAcentos(o) === sinAcentos(valor)) ?? null

/** El valor de una columna escrito como corresponde a su tipo, o null si no es válido. */
const valorDe = (columna: RiskListColumn, texto: string): string | null => {
  switch (columna.kind) {
    case 'nivel':
      return /^[1-5]$/.test(texto) ? texto : null
    case 'fecha':
      return esFecha(texto) ? texto : null
    case 'opcion':
      return opcionDe(columna, texto)
    case 'etiquetas': {
      const elegidas = texto.split(/[,;·]/).map((t) => t.trim()).filter((t) => t !== '')
      const validas = elegidas.map((t) => opcionDe(columna, t))
      if (validas.some((v) => v === null)) return null
      return (columna.options ?? []).filter((o) => validas.includes(o)).join(', ')
    }
    default:
      return texto
  }
}

export type RiskFieldsCheck =
  | { readonly ok: true; readonly fields: RiskItemFields }
  | { readonly ok: false; readonly reason: 'too_long' }
  | { readonly ok: false; readonly reason: 'invalid'; readonly column: RiskListColumn; readonly value: string }

/**
 * Deja sólo las columnas de la lista, sin espacios de más y sin las vacías, con los niveles y
 * las opciones escritos como en la columna. Dice qué columna falla si algún valor es demasiado
 * largo o no es un nivel u opción válida.
 */
export const checkRiskItemFields = (list: RiskList, crudo: Readonly<Record<string, unknown>>): RiskFieldsCheck => {
  const limpio: Record<string, string> = {}
  for (const columna of RISK_LIST_COLUMNS[list]) {
    const valor = crudo[columna.key]
    if (typeof valor !== 'string') continue
    const texto = valor.trim()
    if (texto === '') continue
    if (texto.length > MAX_FIELD_LENGTH) return { ok: false, reason: 'too_long' }
    const escrito = valorDe(columna, texto)
    if (escrito === null) return { ok: false, reason: 'invalid', column: columna, value: texto }
    limpio[columna.key] = escrito
  }
  return { ok: true, fields: limpio }
}

/** Qué acepta una columna con tipo, para un mensaje de error. */
export const riskColumnRule = (columna: RiskListColumn): string =>
  columna.kind === 'nivel'
    ? `${columna.label} va de 1 a 5`
    : columna.kind === 'fecha'
      ? `${columna.label} va como fecha AAAA-MM-DD; un plazo en texto va en el disparador`
      : `${columna.label} acepta ${columna.kind === 'etiquetas' ? 'una o más de' : 'sólo'}: ${(columna.options ?? []).join(', ')}`

/** Puntaje P × I × V, de 1 a 125. Null si falta alguno de los tres o no es un nivel. */
export const riskScore = (fields: RiskItemFields): number | null => {
  let puntaje = 1
  for (const valor of [fields.probabilidad, fields.impacto, fields.vulnerabilidad]) {
    if (valor === undefined || !/^[1-5]$/.test(valor)) return null
    puntaje *= Number(valor)
  }
  return puntaje
}

const CODIGO = /^[A-Z][A-Z0-9]{0,9}$/

export const cleanRiskItemCode = (crudo: string): string | null => {
  const codigo = crudo.trim().toUpperCase()
  return CODIGO.test(codigo) ? codigo : null
}

export interface RiskItemComment {
  readonly id: string
  readonly body: string
  readonly authorName: string | null
  readonly agent: string | null
  readonly createdAt: string
  /** Se ve en el portal de la empresa (T-0064). */
  readonly forClient: boolean
  /** Lo escribió un usuario de la empresa desde el portal. */
  readonly fromClient: boolean
}

export interface RiskItem {
  readonly id: string
  readonly list: RiskList
  readonly code: string
  readonly fields: RiskItemFields
  /** P × I × V en Riesgos; null si le falta algún factor o en las otras listas. */
  readonly score: number | null
  readonly retired: boolean
  readonly createdAt: string
  readonly createdByName: string | null
  readonly updatedAt: string
  readonly updatedByName: string | null
  readonly updatedByAgent: string | null
  /** Desde cuándo tiene el estado que tiene (la primera versión con ese valor); null si no tiene estado. */
  readonly statusSince: string | null
  /** Cuántas versiones tiene: 1 si nunca se editó. */
  readonly versions: number
  readonly comments: readonly RiskItemComment[]
}

/** Orden natural del código: R2 antes que R10, A01 antes que A02, Z0 antes que ZC. */
const ordenDeCodigo = (a: string, b: string): number => a.localeCompare(b, 'es', { numeric: true })

/** Los ítems de una empresa, de todas las listas o de una. Sin los dados de baja salvo que se pidan. */
export const listRiskItems = async (
  sql: QueryExecutor,
  partyId: string,
  opciones: { readonly list?: RiskList; readonly includeRetired?: boolean } = {},
): Promise<readonly RiskItem[]> => {
  const lista = opciones.list ?? null
  const filas = await sql<Omit<RiskItem, 'score'>[]>`
    select c.id, c.list, c.code, c.fields, c.retired, to_json(c.created_at) #>> '{}' as "createdAt",
           authz.nombre_integrante(c.created_by_user_id) as "createdByName",
           to_json(c.updated_at) #>> '{}' as "updatedAt", authz.nombre_integrante(c.updated_by_user_id) as "updatedByName",
           c.updated_by_agent as "updatedByAgent",
           case when c.fields ? 'estado' then (
             select to_json(min(v.created_at)) #>> '{}' from risk_item_version v
             where v.item_id = c.id and v.created_at > coalesce((
               select max(w.created_at) from risk_item_version w
               where w.item_id = c.id and w.fields->>'estado' is distinct from c.fields->>'estado'
             ), '-infinity')
           ) end as "statusSince",
           (select count(*)::int from risk_item_version v where v.item_id = c.id) as versions,
           coalesce((
             select json_agg(json_build_object(
                      'id', m.id, 'body', m.body, 'authorName', authz.nombre_integrante(m.created_by_user_id),
                      'agent', m.agent, 'createdAt', m.created_at, 'forClient', m.for_client,
                      'fromClient', m.from_client)
                    order by m.created_at, m.id)
             from risk_item_comment m where m.item_id = c.id
           ), '[]'::json) as comments
    from risk_item_current c
    where c.party_id = ${partyId}
      and (${lista}::text is null or c.list = ${lista})
      and (${opciones.includeRetired === true} or not c.retired)
  `
  const items = filas.map((f) => ({ ...f, score: f.list === 'RIESGO' ? riskScore(f.fields) : null }))
  // Riesgos va por puntaje, de mayor a menor; los que no tienen puntaje, al final.
  return items.sort(
    (a, b) =>
      RISK_LISTS.indexOf(a.list) - RISK_LISTS.indexOf(b.list) ||
      (b.score ?? 0) - (a.score ?? 0) ||
      ordenDeCodigo(a.code, b.code),
  )
}

/** Un ítem vigente de la cartera, con la empresa a la que pertenece (vista Riesgos del menú). */
export interface PortfolioRiskItem {
  readonly id: string
  readonly partyId: string
  readonly partyName: string | null
  readonly list: RiskList
  readonly code: string
  readonly fields: RiskItemFields
  readonly score: number | null
  /** Siempre false: la cartera trae sólo los vigentes. Está para reusar las reglas de la ficha. */
  readonly retired: boolean
  readonly updatedAt: string
  /** El último comentario de la conversación con la empresa es de la empresa: espera respuesta. */
  readonly pendingClientComment: boolean
}

/**
 * Los ítems vigentes de Riesgos, Acciones y Transferencia de todas las empresas que se pueden ver.
 * Sin versiones ni comentarios: alcanza para contar y alertar; el detalle está en la ficha.
 */
export const listRiskPortfolio = async (sql: QueryExecutor): Promise<readonly PortfolioRiskItem[]> => {
  const filas = await sql<Omit<PortfolioRiskItem, 'score'>[]>`
    select c.id, c.party_id as "partyId", p.display_name_cache as "partyName", c.list, c.code, c.fields, c.retired,
           to_json(c.updated_at) #>> '{}' as "updatedAt",
           coalesce((
             select m.from_client from risk_item_comment m
             where m.item_id = c.id and m.for_client order by m.created_at desc, m.id desc limit 1
           ), false) as "pendingClientComment"
    from risk_item_current c
    join party p on p.id = c.party_id
    where not c.retired and c.list in ('RIESGO', 'ACCION', 'TRANSFERENCIA')
      -- La cartera es del equipo: una empresa del portal ve sólo su panel.
      and authz.es_admin()
  `
  return filas.map((f) => ({ ...f, score: f.list === 'RIESGO' ? riskScore(f.fields) : null }))
}

/** Una versión de un riesgo: lo que decía desde ese momento. Para la evolución de la exposición. */
export interface RiskVersion {
  readonly itemId: string
  readonly fields: RiskItemFields
  readonly retired: boolean
  readonly createdAt: string
}

/**
 * Las versiones de los riesgos (lista Riesgos) de una empresa, de la más vieja a la más nueva:
 * la última de cada riesgo en cada día de Argentina, y de los campos sólo los tres factores.
 */
export const listRiskHistory = async (sql: QueryExecutor, partyId: string): Promise<readonly RiskVersion[]> =>
  sql<RiskVersion[]>`
    select "itemId", fields, retired, "createdAt" from (
      select distinct on (v.item_id, (v.created_at at time zone 'America/Argentina/Buenos_Aires')::date)
             v.item_id as "itemId",
             jsonb_strip_nulls(jsonb_build_object(
               'probabilidad', v.fields->'probabilidad', 'impacto', v.fields->'impacto', 'vulnerabilidad', v.fields->'vulnerabilidad'
             )) as fields,
             v.retired, v.created_at, to_json(v.created_at) #>> '{}' as "createdAt", v.id
      from risk_item_version v
      join risk_item i on i.id = v.item_id
      where i.party_id = ${partyId} and i.list = 'RIESGO'
      order by v.item_id, (v.created_at at time zone 'America/Argentina/Buenos_Aires')::date, v.created_at desc, v.id desc
    ) ultimas
    order by created_at, id
  `

/**
 * Lo que dice ahora un ítem vigente de la lista, o null si no existe o está dado de baja. Toma
 * un candado del ítem hasta el fin de la transacción: dos ediciones seguidas no se pisan.
 */
export const getRiskItemFieldsForUpdate = async (sql: QueryExecutor, partyId: string, itemId: string, list: RiskList): Promise<RiskItemFields | null> => {
  await sql`select pg_advisory_xact_lock(hashtext(${itemId}))`
  const [fila] = await sql<{ fields: RiskItemFields }[]>`
    select c.fields from risk_item_current c
    where c.id = ${itemId} and c.party_id = ${partyId} and c.list = ${list} and not c.retired
  `
  return fila?.fields ?? null
}

export interface NewRiskItem {
  readonly partyId: string
  readonly list: RiskList
  readonly code: string
  readonly fields: RiskItemFields
  readonly agent?: string | null
}

export type RiskItemWrite = { readonly kind: 'ok'; readonly id: string } | { readonly kind: 'duplicate' } | { readonly kind: 'not_found' }

/** Crea un ítem con su primera versión. Un código repetido en la misma lista no se guarda. */
export const createRiskItem = async (sql: QueryExecutor, nuevo: NewRiskItem): Promise<RiskItemWrite> => {
  const filas = await sql<{ id: string }[]>`
    insert into risk_item (party_id, list, code, created_by_user_id, agent)
    values (${nuevo.partyId}, ${nuevo.list}, ${nuevo.code}, authz.usuario(), ${nuevo.agent ?? null})
    on conflict (party_id, list, code) do nothing
    returning id
  `
  const [fila] = filas
  if (fila === undefined) return { kind: 'duplicate' }
  await sql`
    insert into risk_item_version (item_id, fields, created_by_user_id, agent)
    values (${fila.id}, ${sql.json(nuevo.fields)}, authz.usuario(), ${nuevo.agent ?? null})
  `
  return { kind: 'ok', id: fila.id }
}

const existe = async (sql: QueryExecutor, partyId: string, itemId: string): Promise<boolean> =>
  (await sql`select 1 from risk_item where id = ${itemId} and party_id = ${partyId}`).length === 1

/** Guarda lo que dice ahora el ítem como una versión nueva. La anterior queda. */
export const updateRiskItem = async (
  sql: QueryExecutor,
  partyId: string,
  itemId: string,
  fields: RiskItemFields,
  agent: string | null = null,
): Promise<RiskItemWrite> => {
  if (!(await existe(sql, partyId, itemId))) return { kind: 'not_found' }
  await sql`
    insert into risk_item_version (item_id, fields, created_by_user_id, agent)
    values (${itemId}, ${sql.json(fields)}, authz.usuario(), ${agent})
  `
  return { kind: 'ok', id: itemId }
}

/** Da de baja (o reactiva) el ítem con una versión nueva que conserva lo que decía. */
export const retireRiskItem = async (
  sql: QueryExecutor,
  partyId: string,
  itemId: string,
  retired = true,
  agent: string | null = null,
): Promise<RiskItemWrite> => {
  const filas = await sql<{ id: string }[]>`
    insert into risk_item_version (item_id, fields, retired, created_by_user_id, agent)
    select c.id, c.fields, ${retired}, authz.usuario(), ${agent}
    from risk_item_current c
    where c.id = ${itemId} and c.party_id = ${partyId}
    returning item_id as id
  `
  return filas.length === 1 ? { kind: 'ok', id: itemId } : { kind: 'not_found' }
}

export const commentRiskItem = async (
  sql: QueryExecutor,
  partyId: string,
  itemId: string,
  body: string,
  agent: string | null = null,
  forClient = false,
  /** Lo escribe un usuario de la empresa desde el portal: va siempre para la empresa. */
  fromClient = false,
): Promise<RiskItemWrite> => {
  if (!(await existe(sql, partyId, itemId))) return { kind: 'not_found' }
  const [fila] = await sql<{ id: string }[]>`
    insert into risk_item_comment (item_id, body, created_by_user_id, agent, for_client, from_client)
    values (${itemId}, ${body}, authz.usuario(), ${agent}, ${forClient || fromClient}, ${fromClient})
    returning id
  `
  if (fila === undefined) throw new Error('la inserción no devolvió fila')
  return { kind: 'ok', id: fila.id }
}
