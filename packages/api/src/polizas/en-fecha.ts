// Si una póliza rige un día y qué le falta cargar. El estado guardado no alcanza para saberlo:
// al cargar la renovación, la anterior pasa a Renovada aunque siga rigiendo y la nueva queda
// Vigente aunque todavía no haya empezado.

import type { PolicyDetail } from '@del-campo/db'

import type { Conexion } from '../acceso/base.ts'
import type { Principal } from '../session/admission.ts'
import { policyCon } from '../vs01/queries.ts'
import { todayInMendoza } from './edicion.ts'

export type SituacionEnFecha = 'RIGE' | 'NO_EMPEZO' | 'TERMINO' | 'ANULADA' | 'SIN_DATOS'

export interface PolizaEnFecha {
  readonly fecha: string
  /** `null` si no se puede saber: no tiene versiones, o está anulada y la fecha ya pasó. */
  readonly rige: boolean | null
  readonly situacion: SituacionEnFecha
  /** Si no rige, la anterior o la renovación que sí rige ese día. */
  readonly poliza_que_rige: {
    readonly poliza_id: string
    readonly numero: string
    readonly inicio_vigencia: string
    readonly fin_vigencia: string
  } | null
}

type Version = NonNullable<PolicyDetail['currentVersion']>

/** El día de fin ya no rige: la póliza termina a las 00:00, cuando empieza su renovación. */
export const situacionEnFecha = (version: Version | null, fecha: string): SituacionEnFecha => {
  if (version === null) return 'SIN_DATOS'
  if (fecha < version.termStartDate) return 'NO_EMPEZO'
  if (fecha >= version.termEndDate) return 'TERMINO'
  return version.status === 'CANCELLED' ? 'ANULADA' : 'RIGE'
}

const rige = (situacion: SituacionEnFecha, fecha: string): boolean | null => {
  if (situacion === 'SIN_DATOS') return null
  if (situacion === 'ANULADA') return fecha < todayInMendoza() ? null : false
  return situacion === 'RIGE'
}

export const enFecha = async (conexion: Conexion, principal: Principal, detail: PolicyDetail, fecha: string): Promise<PolizaEnFecha> => {
  const situacion = situacionEnFecha(detail.currentVersion, fecha)
  return {
    fecha,
    rige: rige(situacion, fecha),
    situacion,
    poliza_que_rige: situacion === 'RIGE' ? null : await laQueRige(conexion, principal, detail, situacion, fecha),
  }
}

/** Recorre la cadena de renovaciones hacia la fecha: atrás si no empezó, adelante si terminó o se anuló. */
const laQueRige = async (
  conexion: Conexion,
  principal: Principal,
  detail: PolicyDetail,
  situacion: SituacionEnFecha,
  fecha: string,
): Promise<PolizaEnFecha['poliza_que_rige']> => {
  const haciaAtras = situacion === 'NO_EMPEZO'
  const vistas = new Set([detail.policyId])
  let vecina = haciaAtras ? detail.renewedFrom : detail.renewedBy
  while (vecina !== null && !vistas.has(vecina.policyId)) {
    vistas.add(vecina.policyId)
    const otra = (await policyCon(conexion, principal, vecina.policyId, fecha))?.detail
    if (otra === undefined) return null
    const version = otra.currentVersion
    if (version !== null && situacionEnFecha(version, fecha) === 'RIGE')
      return { poliza_id: otra.policyId, numero: otra.policyNumber, inicio_vigencia: version.termStartDate, fin_vigencia: version.termEndDate }
    vecina = haciaAtras ? otra.renewedFrom : otra.renewedBy
  }
  return null
}

/** Los datos básicos sin cargar en la versión que se muestra. Vacía no quiere decir que estén revisados. */
export const datosQueFaltan = (detail: PolicyDetail): string[] => {
  const version = detail.history.find((v) => v.id === detail.currentVersion?.id)
  return [
    ...(version?.premium == null ? ['prima'] : []),
    ...(version?.totalPremium == null ? ['premio'] : []),
    ...(detail.documents.some((d) => d.type === 'POLIZA') ? [] : ['pdf_poliza']),
  ]
}
