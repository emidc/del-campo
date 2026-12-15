// Proveedores (0054): compañías, estudios liquidadores, de riesgo y de abogados, talleres y
// otros. Por `conDatos`, como `broker_app`, a nombre de quien actúa; RLS decide.

import type {
  NewProvider,
  NewProviderResult,
  PartyEditResult,
  ProviderCategory,
  ProviderList,
  ProviderListItem,
  ProviderStatus,
} from '@del-campo/db'
import {
  MANUAL_PROVIDER_CATEGORIES,
  PROVIDER_CATEGORIES,
  PROVIDER_CATEGORY_LABELS,
  createProvider,
  getProviderStatus,
  isProviderCategory,
  listProviders,
  updateProviderCategory,
} from '@del-campo/db'

import { conDatos } from '../acceso/datos.ts'
import { sql } from '../db.ts'
import { esUuid } from '../polizas/edicion.ts'
import type { Principal } from '../session/admission.ts'

export type { NewProvider, NewProviderResult, ProviderCategory, ProviderList, ProviderListItem, ProviderStatus }
export { MANUAL_PROVIDER_CATEGORIES, PROVIDER_CATEGORIES, isProviderCategory }

export const CATEGORIAS_DE_PROVEEDOR = PROVIDER_CATEGORY_LABELS
export const TOPE_DE_PROVEEDORES = 300

export const proveedores = (principal: Principal, texto: string, categoria: ProviderCategory | null = null): Promise<ProviderList> =>
  conDatos(sql(), principal, (tx) => listProviders(tx, texto, TOPE_DE_PROVEEDORES, categoria))

export const crearProveedor = (principal: Principal, datos: NewProvider): Promise<NewProviderResult> =>
  conDatos(sql(), principal, (tx) => createProvider(tx, datos))

export const estadoDeProveedor = (principal: Principal, partyId: string): Promise<ProviderStatus | null> =>
  esUuid(partyId) ? conDatos(sql(), principal, (tx) => getProviderStatus(tx, partyId)) : Promise.resolve(null)

export const cambiarCategoriaDeProveedor = (principal: Principal, partyId: string, categoria: string): Promise<PartyEditResult> =>
  esUuid(partyId) ? conDatos(sql(), principal, (tx) => updateProviderCategory(tx, partyId, categoria)) : Promise.resolve({ kind: 'not_found' })
