// T-0061 — La sección Riesgos de la ficha de empresa: las listas (Riesgos, Acciones,
// Transferencia, Retenciones, Información faltante, Fuentes) y lo que guardó el modelo de riesgos (ubicaciones,
// relevamientos, conclusiones del agente). Todo de la base de Broker OS, por `conDatos`:
// como `broker_app`, a nombre de quien mira, con RLS decidiendo. Sólo el equipo lo ve.

import type { Conclusion, CurrentFact, Location, PortfolioRiskItem, RiskItem, RiskItemFields, RiskList, RiskVersion, Survey } from '@del-campo/db'
import {
  RISK_LISTS,
  RISK_LIST_COLUMNS,
  cleanRiskItemCode,
  esFecha,
  checkRiskItemFields,
  commentRiskItem,
  createRiskItem,
  getRiskItemFieldsForUpdate,
  listConclusions,
  listCurrentFacts,
  listLocations,
  listRiskHistory,
  listRiskItems,
  listRiskPortfolio,
  listSurveys,
  retireRiskItem,
  updateRiskItem,
} from '@del-campo/db'

import type { Conexion } from '../acceso/base.ts'
import { conDatos } from '../acceso/datos.ts'
import { sql } from '../db.ts'
import { esUuid } from '../polizas/edicion.ts'
import type { Principal } from '../session/admission.ts'

export type { PortfolioRiskItem, RiskItem, RiskItemFields, RiskList, RiskVersion }

export const esListaDeRiesgos = (valor: unknown): valor is RiskList =>
  typeof valor === 'string' && (RISK_LISTS as readonly string[]).includes(valor)

export interface RiesgosDeEmpresa {
  readonly items: readonly RiskItem[]
  readonly ubicaciones: readonly Location[]
  readonly condiciones: readonly CurrentFact[]
  readonly relevamientos: readonly Survey[]
  readonly conclusiones: readonly Conclusion[]
}

export const riesgosDeEmpresaCon = async (conexion: Conexion, principal: Principal, partyId: string): Promise<RiesgosDeEmpresa> => {
  if (!esUuid(partyId)) return { items: [], ubicaciones: [], condiciones: [], relevamientos: [], conclusiones: [] }
  return conDatos(conexion, principal, async (tx) => ({
    items: await listRiskItems(tx, partyId, { includeRetired: true }),
    ubicaciones: await listLocations(tx, partyId),
    condiciones: await listCurrentFacts(tx, partyId),
    relevamientos: await listSurveys(tx, partyId),
    conclusiones: await listConclusions(tx, partyId),
  }))
}

export const listasDeRiesgos = async (principal: Principal, partyId: string): Promise<RiesgosDeEmpresa> =>
  riesgosDeEmpresaCon(sql(), principal, partyId)

/** Riesgos, acciones y coberturas vigentes de toda la cartera, para la vista Riesgos del menú. */
export const carteraDeRiesgosCon = async (conexion: Conexion, principal: Principal): Promise<readonly PortfolioRiskItem[]> =>
  conDatos(conexion, principal, (tx) => listRiskPortfolio(tx))

export const carteraDeRiesgos = async (principal: Principal): Promise<readonly PortfolioRiskItem[]> =>
  carteraDeRiesgosCon(sql(), principal)

export type ResultadoDeItem = 'guardado' | 'repetido' | 'codigo_invalido' | 'demasiado_largo' | 'valor_invalido' | 'inexistente' | 'vacio'

export const MENSAJE_DE_ITEM: Readonly<Record<ResultadoDeItem, string>> = {
  guardado: 'Guardado.',
  repetido: 'Ya hay un ítem con ese código en esta lista.',
  codigo_invalido: 'El código va con una letra y números, por ejemplo R30 o A27.',
  demasiado_largo: 'Algún campo es demasiado largo (hasta 4000 caracteres).',
  valor_invalido: 'Probabilidad, impacto y vulnerabilidad van de 1 a 5, y las columnas con opciones aceptan sólo esas opciones.',
  inexistente: 'Ese ítem ya no existe.',
  vacio: 'Escribí el comentario.',
}

export const crearItemCon = async (
  conexion: Conexion,
  principal: Principal,
  partyId: string,
  lista: RiskList,
  codigo: string,
  crudo: Readonly<Record<string, unknown>>,
): Promise<ResultadoDeItem> => {
  if (!esUuid(partyId)) return 'inexistente'
  const code = cleanRiskItemCode(codigo)
  if (code === null) return 'codigo_invalido'
  const campos = checkRiskItemFields(lista, crudo)
  if (!campos.ok) return campos.reason === 'too_long' ? 'demasiado_largo' : 'valor_invalido'
  const { fields } = campos
  const r = await conDatos(conexion, principal, (tx) => createRiskItem(tx, { partyId, list: lista, code, fields }))
  return r.kind === 'ok' ? 'guardado' : 'repetido'
}

export const editarItemCon = async (
  conexion: Conexion,
  principal: Principal,
  partyId: string,
  itemId: string,
  lista: RiskList,
  crudo: Readonly<Record<string, unknown>>,
): Promise<ResultadoDeItem> => {
  if (!esUuid(partyId) || !esUuid(itemId)) return 'inexistente'
  const campos = checkRiskItemFields(lista, crudo)
  if (!campos.ok) return campos.reason === 'too_long' ? 'demasiado_largo' : 'valor_invalido'
  const { fields } = campos
  const r = await conDatos(conexion, principal, (tx) => updateRiskItem(tx, partyId, itemId, fields))
  return r.kind === 'ok' ? 'guardado' : 'inexistente'
}

/**
 * Cambia una sola columna de un ítem: lee lo que dice ahora, en la misma transacción, y guarda
 * una versión nueva con ese valor. Un valor vacío borra la columna; si no cambia nada, no guarda.
 */
export const editarCampoCon = async (
  conexion: Conexion,
  principal: Principal,
  partyId: string,
  itemId: string,
  lista: RiskList,
  campo: string,
  valor: string,
): Promise<ResultadoDeItem> => {
  if (!esUuid(partyId) || !esUuid(itemId)) return 'inexistente'
  if (!RISK_LIST_COLUMNS[lista].some((c) => c.key === campo)) return 'valor_invalido'
  return conDatos(conexion, principal, async (tx) => {
    const actual = await getRiskItemFieldsForUpdate(tx, partyId, itemId, lista)
    if (actual === null) return 'inexistente'
    // Se revisa sólo la columna que cambia: un valor viejo de otra (un plazo en texto) no la frena.
    const revisado = checkRiskItemFields(lista, { [campo]: valor })
    if (!revisado.ok) return revisado.reason === 'too_long' ? 'demasiado_largo' : 'valor_invalido'
    const nuevo = revisado.fields[campo]
    // Una fecha vieja escrita en texto («30 días») no se borra con el calendario vacío.
    const columna = RISK_LIST_COLUMNS[lista].find((c) => c.key === campo)
    if (nuevo === undefined && columna?.kind === 'fecha' && !esFecha(actual[campo] ?? '')) return 'guardado'
    if ((nuevo ?? '') === (actual[campo] ?? '')) return 'guardado'
    const { [campo]: _anterior, ...resto } = actual
    const r = await updateRiskItem(tx, partyId, itemId, nuevo === undefined ? resto : { ...resto, [campo]: nuevo })
    return r.kind === 'ok' ? 'guardado' : 'inexistente'
  })
}

export const editarCampoDeRiesgo = async (
  principal: Principal,
  partyId: string,
  itemId: string,
  lista: RiskList,
  campo: string,
  valor: string,
): Promise<ResultadoDeItem> => editarCampoCon(sql(), principal, partyId, itemId, lista, campo, valor)

/** Las versiones de los riesgos de una empresa, para el gráfico de evolución del Resumen. */
export const historialDeRiesgosCon = async (conexion: Conexion, principal: Principal, partyId: string): Promise<readonly RiskVersion[]> =>
  esUuid(partyId) ? conDatos(conexion, principal, (tx) => listRiskHistory(tx, partyId)) : []

export const historialDeRiesgos = async (principal: Principal, partyId: string): Promise<readonly RiskVersion[]> =>
  historialDeRiesgosCon(sql(), principal, partyId)

export const darDeBajaItemCon = async (
  conexion: Conexion,
  principal: Principal,
  partyId: string,
  itemId: string,
  baja: boolean,
): Promise<ResultadoDeItem> => {
  if (!esUuid(partyId) || !esUuid(itemId)) return 'inexistente'
  const r = await conDatos(conexion, principal, (tx) => retireRiskItem(tx, partyId, itemId, baja))
  return r.kind === 'ok' ? 'guardado' : 'inexistente'
}

export const comentarItemCon = async (
  conexion: Conexion,
  principal: Principal,
  partyId: string,
  itemId: string,
  texto: string,
  paraEmpresa = false,
): Promise<ResultadoDeItem> => {
  if (!esUuid(partyId) || !esUuid(itemId)) return 'inexistente'
  const body = texto.trim()
  if (body === '') return 'vacio'
  if (body.length > 4000) return 'demasiado_largo'
  const r = await conDatos(conexion, principal, (tx) => commentRiskItem(tx, partyId, itemId, body, null, paraEmpresa))
  return r.kind === 'ok' ? 'guardado' : 'inexistente'
}

export const crearItemDeRiesgo = async (
  principal: Principal,
  partyId: string,
  lista: RiskList,
  codigo: string,
  crudo: Readonly<Record<string, unknown>>,
): Promise<ResultadoDeItem> => crearItemCon(sql(), principal, partyId, lista, codigo, crudo)

export const darDeBajaItemDeRiesgo = async (principal: Principal, partyId: string, itemId: string, baja: boolean): Promise<ResultadoDeItem> =>
  darDeBajaItemCon(sql(), principal, partyId, itemId, baja)

export const comentarItemDeRiesgo = async (
  principal: Principal,
  partyId: string,
  itemId: string,
  texto: string,
  paraEmpresa = false,
): Promise<ResultadoDeItem> => comentarItemCon(sql(), principal, partyId, itemId, texto, paraEmpresa)
