// Dirección del cliente y ubicaciones de la empresa (0059): lo que leen y hacen las
// secciones Datos y Ubicaciones de la ficha. Por `conDatos`: como `broker_app`, a nombre de
// quien actúa, con RLS decidiendo.

import type { Address, AddressInput, AddressResult, ClientLocation, LocationResult } from '@del-campo/db'
import {
  addClientLocation,
  deleteClientLocation,
  formatAddress,
  listClientLocations,
  updateClientLocation,
  updatePartyAddress,
} from '@del-campo/db'

import type { Conexion } from '../acceso/base.ts'
import { conDatos } from '../acceso/datos.ts'
import { sql } from '../db.ts'
import { esUuid } from '../polizas/edicion.ts'
import type { Principal } from '../session/admission.ts'

export type { Address, AddressInput, AddressResult, ClientLocation }
export { formatAddress }

export type ResultadoDeUbicacion = 'guardado' | 'quitado' | 'invalido' | 'inexistente' | 'en_uso'

/** Lo que se le dice a la persona por cada resultado. */
export const MENSAJE_DE_UBICACION: Readonly<Record<ResultadoDeUbicacion, string>> = {
  guardado: 'Guardado.',
  quitado: 'Eliminada.',
  invalido: 'No se guardó. La ubicación necesita un nombre que la distinga (hasta 200 caracteres).',
  inexistente: 'Esa ubicación ya no estaba cargada.',
  en_uso: 'No se puede eliminar: tiene datos de riesgos cargados.',
}

const DE_RESULTADO: Readonly<Record<LocationResult, ResultadoDeUbicacion>> = {
  ok: 'guardado',
  invalid: 'invalido',
  not_found: 'inexistente',
  in_use: 'en_uso',
}

export const editarDireccionCon = (conexion: Conexion, principal: Principal, partyId: string, datos: AddressInput): Promise<AddressResult> =>
  esUuid(partyId) ? conDatos(conexion, principal, (tx) => updatePartyAddress(tx, partyId, datos)) : Promise.resolve({ kind: 'not_found' })

export const ubicacionesDeClienteCon = (conexion: Conexion, principal: Principal, partyId: string): Promise<ClientLocation[]> =>
  esUuid(partyId) ? conDatos(conexion, principal, (tx) => listClientLocations(tx, partyId)) : Promise.resolve([])

export const agregarUbicacionCon = async (
  conexion: Conexion,
  principal: Principal,
  partyId: string,
  nombre: string,
  datos: AddressInput,
): Promise<ResultadoDeUbicacion> => {
  if (!esUuid(partyId)) return 'inexistente'
  return DE_RESULTADO[await conDatos(conexion, principal, (tx) => addClientLocation(tx, partyId, nombre, datos))]
}

export const corregirUbicacionCon = async (
  conexion: Conexion,
  principal: Principal,
  partyId: string,
  id: string,
  nombre: string,
  datos: AddressInput,
): Promise<ResultadoDeUbicacion> => {
  if (!esUuid(partyId) || !esUuid(id)) return 'inexistente'
  return DE_RESULTADO[await conDatos(conexion, principal, (tx) => updateClientLocation(tx, partyId, id, nombre, datos))]
}

export const quitarUbicacionCon = async (conexion: Conexion, principal: Principal, partyId: string, id: string): Promise<ResultadoDeUbicacion> => {
  if (!esUuid(partyId) || !esUuid(id)) return 'inexistente'
  const r = await conDatos(conexion, principal, (tx) => deleteClientLocation(tx, partyId, id))
  return r === 'ok' ? 'quitado' : DE_RESULTADO[r]
}

export const editarDireccion = (principal: Principal, partyId: string, datos: AddressInput): Promise<AddressResult> =>
  editarDireccionCon(sql(), principal, partyId, datos)
export const ubicacionesDeCliente = (principal: Principal, partyId: string): Promise<ClientLocation[]> =>
  ubicacionesDeClienteCon(sql(), principal, partyId)
export const agregarUbicacion = (principal: Principal, partyId: string, nombre: string, datos: AddressInput): Promise<ResultadoDeUbicacion> =>
  agregarUbicacionCon(sql(), principal, partyId, nombre, datos)
export const corregirUbicacion = (principal: Principal, partyId: string, id: string, nombre: string, datos: AddressInput): Promise<ResultadoDeUbicacion> =>
  corregirUbicacionCon(sql(), principal, partyId, id, nombre, datos)
export const quitarUbicacion = (principal: Principal, partyId: string, id: string): Promise<ResultadoDeUbicacion> =>
  quitarUbicacionCon(sql(), principal, partyId, id)
