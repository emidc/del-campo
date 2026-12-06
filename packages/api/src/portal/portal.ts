// T-0064 — Portal de empresa. El usuario cliente ve el panel de riesgos de su empresa
// (Riesgos, Acciones y Transferencia) y comenta cada ítem. El equipo invita y da de baja a
// las personas de la empresa desde la ficha. Todo por `conDatos` o por `admin.ts`: la base
// decide (0041).

import type { ClientCompany, PortalUser, RiskItem } from '@del-campo/db'
import { commentRiskItem, getClientCompany, listPortalUsers, listRiskItems } from '@del-campo/db'

import type { RechazoAdmin } from '../acceso/admin.ts'
import { darDeBaja, invitarCliente } from '../acceso/admin.ts'
import type { Conexion, Rol } from '../acceso/base.ts'
import { conPrincipal } from '../acceso/base.ts'
import { AccesoDenegado, conDatos, identidadDe } from '../acceso/datos.ts'
import { sql } from '../db.ts'
import { esUuid } from '../polizas/edicion.ts'
import type { ResultadoDeItem } from '../riesgos/seccion.ts'
import type { Principal } from '../session/admission.ts'

export type { ClientCompany, PortalUser }

/** El rol de quien está en sesión. Lo usan las páginas para separar al equipo del portal. */
export const rolDeCon = async (conexion: Conexion, principal: Principal): Promise<Rol> => {
  const r = await conPrincipal(conexion, identidadDe(principal), (_tx, yo) => Promise.resolve(yo.rol))
  if (!r.ok) throw new AccesoDenegado(r.motivo)
  return r.valor
}

export const rolPropio = (principal: Principal): Promise<Rol> => rolDeCon(sql(), principal)

/**
 * Las columnas que la empresa ve de cada lista, en este orden. Las de trabajo interno
 * (fuentes, qué relevar, evidencia previa, columnas viejas) no salen del servidor.
 */
export const COLUMNAS_DEL_PORTAL: Readonly<Record<'RIESGO' | 'ACCION' | 'TRANSFERENCIA', readonly string[]>> = {
  RIESGO: ['ubicacion', 'sector', 'riesgo', 'escenario', 'etiquetas', 'probabilidad', 'impacto', 'vulnerabilidad', 'estado', 'tratamiento', 'condicion', 'hallazgo'],
  ACCION: ['riesgos', 'accion', 'tipo', 'a_cargo_de', 'responsable_acordado', 'prioridad', 'estado', 'fecha_objetivo', 'disparador', 'costo_implementacion', 'costo_recurrente', 'alternativa_menor_costo', 'decision'],
  TRANSFERENCIA: ['riesgos', 'poliza', 'cobertura', 'que_cubre', 'limite', 'deducible', 'cargas', 'que_limita', 'que_excluye', 'estado', 'brecha', 'decision_sugerida'],
}

const esListaDelPortal = (lista: string): lista is keyof typeof COLUMNAS_DEL_PORTAL => Object.hasOwn(COLUMNAS_DEL_PORTAL, lista)

/**
 * Lo que la empresa ve de sus ítems: vigentes, de las tres listas, sin las acciones marcadas
 * «No» en «En la vista para el cliente», sólo con las columnas del portal y sin firmas de
 * agente. La base ya dejó afuera las otras listas y los comentarios internos.
 */
export const paraLaEmpresa = (items: readonly RiskItem[]): RiskItem[] =>
  items.flatMap((i) => {
    if (i.retired || !esListaDelPortal(i.list)) return []
    if (i.list === 'ACCION' && i.fields.vista_cliente === 'No') return []
    const fields = Object.fromEntries(COLUMNAS_DEL_PORTAL[i.list].flatMap((k) => (i.fields[k] === undefined ? [] : [[k, i.fields[k]]])))
    return [{ ...i, fields, updatedByAgent: null, comments: i.comments.map((c) => ({ ...c, agent: null })) }]
  })

export interface PanelDeEmpresa {
  readonly empresa: ClientCompany
  /** Sólo Riesgos, Acciones y Transferencia vigentes, con los comentarios para la empresa. */
  readonly items: readonly RiskItem[]
}

/** El panel del cliente que consulta; null si no tiene empresa vigente. */
export const panelDeEmpresaCon = async (conexion: Conexion, principal: Principal): Promise<PanelDeEmpresa | null> =>
  conDatos(conexion, principal, async (tx) => {
    const empresa = await getClientCompany(tx)
    if (empresa === null) return null
    return { empresa, items: paraLaEmpresa(await listRiskItems(tx, empresa.partyId)) }
  })

export const panelDeEmpresa = (principal: Principal): Promise<PanelDeEmpresa | null> => panelDeEmpresaCon(sql(), principal)

/** El cliente comenta un ítem de su empresa. El comentario queda para la empresa y el equipo. */
export const comentarEnPortalCon = async (
  conexion: Conexion,
  principal: Principal,
  itemId: string,
  texto: string,
): Promise<ResultadoDeItem> => {
  if (!esUuid(itemId)) return 'inexistente'
  const body = texto.trim()
  if (body === '') return 'vacio'
  if (body.length > 4000) return 'demasiado_largo'
  return conDatos(conexion, principal, async (tx) => {
    const empresa = await getClientCompany(tx)
    if (empresa === null) return 'inexistente'
    // Sólo los ítems que ve en su portal: no una acción oculta ni uno dado de baja.
    if (!paraLaEmpresa(await listRiskItems(tx, empresa.partyId)).some((i) => i.id === itemId)) return 'inexistente'
    const r = await commentRiskItem(tx, empresa.partyId, itemId, body, null, true, true)
    return r.kind === 'ok' ? 'guardado' : 'inexistente'
  })
}

export const comentarEnPortal = (principal: Principal, itemId: string, texto: string): Promise<ResultadoDeItem> =>
  comentarEnPortalCon(sql(), principal, itemId, texto)

// ── Del lado del equipo: quién de la empresa tiene acceso ────────────────────────────────────

export interface AccesosDeEmpresa {
  /** Sólo un Administrador invita y da de baja. */
  readonly administro: boolean
  readonly usuarios: readonly PortalUser[]
}

export const accesosDeEmpresaCon = async (conexion: Conexion, principal: Principal, partyId: string): Promise<AccesosDeEmpresa> => {
  if (!esUuid(partyId)) return { administro: false, usuarios: [] }
  const r = await conPrincipal(conexion, identidadDe(principal), async (tx, yo) => ({
    administro: yo.rol === 'ADMINISTRADOR',
    usuarios: yo.rol === 'ADMINISTRADOR' || yo.rol === 'OPERADOR' ? await listPortalUsers(tx, partyId) : [],
  }))
  if (!r.ok) throw new AccesoDenegado(r.motivo)
  return r.valor
}

export const accesosDeEmpresa = (principal: Principal, partyId: string): Promise<AccesosDeEmpresa> =>
  accesosDeEmpresaCon(sql(), principal, partyId)

const actor = async (conexion: Conexion, principal: Principal): Promise<string> => {
  const r = await conPrincipal(conexion, identidadDe(principal), (_tx, yo) => Promise.resolve(yo.usuarioId))
  if (!r.ok) throw new AccesoDenegado(r.motivo)
  return r.valor
}

/** Vigencia de la invitación al portal: la máxima, como en el equipo, para no tener que repetirla. */
const DIAS_DE_INVITACION = 30

/** Invita a una persona de la empresa al portal. Null si salió bien, o el motivo del rechazo. */
export const invitarAlPortalCon = async (
  conexion: Conexion,
  principal: Principal,
  partyId: string,
  email: string,
): Promise<RechazoAdmin | null> => {
  if (!esUuid(partyId)) return 'CLIENTE_INEXISTENTE'
  const r = await invitarCliente(conexion, { actor: await actor(conexion, principal), email, empresaPartyId: partyId, dias: DIAS_DE_INVITACION })
  return r.ok ? null : r.motivo
}

export const invitarAlPortal = (principal: Principal, partyId: string, email: string): Promise<RechazoAdmin | null> =>
  invitarAlPortalCon(sql(), principal, partyId, email)

/** Corta el acceso de una persona de la empresa, sólo si es un usuario cliente de esa empresa. */
export const quitarDelPortalCon = async (
  conexion: Conexion,
  principal: Principal,
  partyId: string,
  usuarioId: string,
): Promise<RechazoAdmin | null> => {
  if (!esUuid(partyId) || !esUuid(usuarioId)) return 'USUARIO_INEXISTENTE'
  const deLaEmpresa = await accesosDeEmpresaCon(conexion, principal, partyId)
  if (!deLaEmpresa.usuarios.some((u) => u.id === usuarioId)) return 'USUARIO_INEXISTENTE'
  const r = await darDeBaja(conexion, { actor: await actor(conexion, principal), usuarioId })
  return r.ok ? null : r.motivo
}

export const quitarDelPortal = (principal: Principal, partyId: string, usuarioId: string): Promise<RechazoAdmin | null> =>
  quitarDelPortalCon(sql(), principal, partyId, usuarioId)
