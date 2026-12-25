// Gestores de cada compañía (0067), como los ve y edita el equipo desde la ficha de la
// compañía y como se eligen al sumar un interlocutor «Gestor» a un siniestro. Por `conDatos`:
// como `broker_app`, a nombre de quien mira, con RLS decidiendo.

import type { HandlersOfClaim, InsurerHandler, InsurerHandlerSuggestion } from '@del-campo/db'
import {
  addInsurerHandler,
  cleanInsurerHandler,
  deleteInsurerHandler,
  getProviderStatus,
  listHandlersOfClaim,
  listInsurerHandlers,
  suggestInsurerHandlers,
  updateInsurerHandler,
} from '@del-campo/db'

import type { Conexion } from '../acceso/base.ts'
import { conDatos } from '../acceso/datos.ts'
import { DOMINIOS_DEL_EQUIPO } from '../correo/config.ts'
import { sql } from '../db.ts'
import { esUuid } from '../polizas/edicion.ts'
import type { Principal } from '../session/admission.ts'

export type { HandlersOfClaim, InsurerHandler, InsurerHandlerSuggestion }

export interface GestoresDeCompania {
  readonly gestores: InsurerHandler[]
  /** Los que aparecen en los siniestros de la compañía y todavía no están cargados. */
  readonly sugeridos: InsurerHandlerSuggestion[]
}

export interface DatosDeGestor {
  readonly nombre: string
  readonly telefono: string
  readonly mail: string
}

export type ResultadoDeGestor = 'guardado' | 'nombre' | 'telefono' | 'mail' | 'repetido' | 'inexistente'

export const MENSAJE_DE_GESTOR: Readonly<Record<ResultadoDeGestor, string>> = {
  guardado: 'Guardado.',
  nombre: 'Escribí el nombre del gestor (hasta 120 caracteres).',
  telefono: 'El teléfono no es válido. Por ejemplo: 261 555-1234 o +54 9 261 555 1234 int. 12',
  mail: 'El mail no es válido. Por ejemplo: nombre@compania.com.ar',
  repetido: 'Ya hay un gestor de esta compañía con ese mail.',
  inexistente: 'Ese gestor ya no está.',
}

export const gestoresDeCompaniaCon = (conexion: Conexion, principal: Principal, partyId: string): Promise<GestoresDeCompania> =>
  esUuid(partyId)
    ? conDatos(conexion, principal, async (tx) => ({
        gestores: await listInsurerHandlers(tx, partyId),
        sugeridos: await suggestInsurerHandlers(tx, partyId, DOMINIOS_DEL_EQUIPO),
      }))
    : Promise.resolve({ gestores: [], sugeridos: [] })

/** La compañía de un siniestro y sus gestores, para elegir al interlocutor «Gestor». */
export const gestoresDelSiniestroCon = (conexion: Conexion, principal: Principal, siniestroId: string): Promise<HandlersOfClaim> =>
  esUuid(siniestroId) ? conDatos(conexion, principal, (tx) => listHandlersOfClaim(tx, siniestroId)) : Promise.resolve({ company: null, handlers: [] })

/** Sin `id`, suma un gestor a la compañía; con `id`, cambia ése. */
export const guardarGestorCon = async (
  conexion: Conexion,
  principal: Principal,
  partyId: string,
  id: string,
  datos: DatosDeGestor,
): Promise<ResultadoDeGestor> => {
  if (!esUuid(partyId) || (id !== '' && !esUuid(id))) return 'inexistente'
  const limpio = cleanInsurerHandler({ name: datos.nombre, phone: datos.telefono, email: datos.mail })
  if (limpio.kind === 'invalid') return limpio.problem
  return conDatos(conexion, principal, async (tx): Promise<ResultadoDeGestor> => {
    if (id !== '') return updateInsurerHandler(tx, partyId, id, limpio.data)
    if ((await getProviderStatus(tx, partyId))?.category !== 'COMPANIA') return 'inexistente'
    return addInsurerHandler(tx, partyId, limpio.data)
  })
}

export const eliminarGestorCon = async (conexion: Conexion, principal: Principal, partyId: string, id: string): Promise<ResultadoDeGestor> => {
  if (!esUuid(partyId) || !esUuid(id)) return 'inexistente'
  return (await conDatos(conexion, principal, (tx) => deleteInsurerHandler(tx, partyId, id))) ? 'guardado' : 'inexistente'
}

export const gestoresDeCompania = (principal: Principal, partyId: string): Promise<GestoresDeCompania> => gestoresDeCompaniaCon(sql(), principal, partyId)
export const gestoresDelSiniestro = (principal: Principal, siniestroId: string): Promise<HandlersOfClaim> =>
  gestoresDelSiniestroCon(sql(), principal, siniestroId)
export const guardarGestor = (principal: Principal, partyId: string, id: string, datos: DatosDeGestor): Promise<ResultadoDeGestor> =>
  guardarGestorCon(sql(), principal, partyId, id, datos)
export const eliminarGestor = (principal: Principal, partyId: string, id: string): Promise<ResultadoDeGestor> => eliminarGestorCon(sql(), principal, partyId, id)
