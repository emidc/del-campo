// Los avisos de las pólizas que carga Dot, para que Victoria las revise después
// (Emiliano, 28/12/2026). Leerlos no condiciona la carga.

import type { AgentLoadNotice, LoadTool } from '@del-campo/db'
import { countUnreadAgentLoads, getOwnProfile, listAgentLoadNotices, markAgentLoadRead } from '@del-campo/db'

import type { Conexion } from '../acceso/base.ts'
import type { Ejecutor } from '../acceso/datos.ts'
import { conDatos } from '../acceso/datos.ts'
import { sql } from '../db.ts'
import type { Principal } from '../session/admission.ts'
import { esUuid } from './edicion.ts'

export type { AgentLoadNotice }

/** Quién recibe los avisos, por correo: la cuenta de Victoria González Villanueva (0028). */
export const RECIBE_AVISOS_DE_CARGAS = 'victoria@delcamposeguros.com'

/** Cuántas ya leídas se siguen viendo. */
const LEIDAS_A_LA_VISTA = 10

export const TIPO_DE_CARGA: Readonly<Record<LoadTool, string>> = {
  crear_poliza: 'registró una nueva póliza',
  renovar_poliza: 'registró la renovación de una póliza',
  registrar_refacturacion: 'registró la refacturación de una póliza',
  registrar_endoso: 'registró un endoso en la póliza',
}

export interface AvisosDeCargas {
  readonly pendientes: readonly AgentLoadNotice[]
  readonly leidas: readonly AgentLoadNotice[]
}

const losRecibe = async (tx: Ejecutor): Promise<boolean> => (await getOwnProfile(tx))?.email.toLowerCase() === RECIBE_AVISOS_DE_CARGAS

/** `null` si quien mira no los recibe. */
export const avisosDeCargasCon = (conexion: Conexion, principal: Principal): Promise<AvisosDeCargas | null> =>
  conDatos(conexion, principal, async (tx) => {
    if (!(await losRecibe(tx))) return null
    const avisos = await listAgentLoadNotices(tx, LEIDAS_A_LA_VISTA)
    return { pendientes: avisos.filter((a) => a.readAt === null), leidas: avisos.filter((a) => a.readAt !== null) }
  })

export const avisosDeCargas = (principal: Principal): Promise<AvisosDeCargas | null> => avisosDeCargasCon(sql(), principal)

/** El número del menú. */
export const cargasSinLeerCon = (conexion: Conexion, principal: Principal): Promise<number> =>
  conDatos(conexion, principal, async (tx) => ((await losRecibe(tx)) ? countUnreadAgentLoads(tx) : 0))

export const cargasSinLeer = (principal: Principal): Promise<number> => cargasSinLeerCon(sql(), principal)

export const marcarCargaLeidaCon = async (conexion: Conexion, principal: Principal, operacion: string): Promise<void> => {
  if (!esUuid(operacion)) return
  await conDatos(conexion, principal, (tx) => markAgentLoadRead(tx, operacion))
}

export const marcarCargaLeida = (principal: Principal, operacion: string): Promise<void> => marcarCargaLeidaCon(sql(), principal, operacion)
