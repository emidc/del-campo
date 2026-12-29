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

/** Quién recibe los avisos y los marca como leídos: la cuenta de Victoria González Villanueva. */
export const RECIBE_AVISOS_DE_CARGAS = 'vgv@delcamposeguros.com'

/** Quién ve las últimas cargas sin marcarlas ni tener contador: la cuenta de administrador de Emiliano. */
export const VE_CARGAS = 'emi.delcampo@gmail.com'

/** Cuántas ya leídas se siguen viendo; para quien sólo las ve, cuántas en total. */
const A_LA_VISTA = 10

export const TIPO_DE_CARGA: Readonly<Record<LoadTool, string>> = {
  crear_poliza: 'registró una nueva póliza',
  renovar_poliza: 'registró la renovación de una póliza',
  registrar_refacturacion: 'registró la refacturación de una póliza',
  registrar_endoso: 'registró un endoso en la póliza',
}

export interface AvisosDeCargas {
  /** Si quien mira las marca como leídas. Si no, `pendientes` son las últimas cargas. */
  readonly marca: boolean
  readonly pendientes: readonly AgentLoadNotice[]
  readonly leidas: readonly AgentLoadNotice[]
}

const correoDe = async (tx: Ejecutor): Promise<string | undefined> => (await getOwnProfile(tx))?.email.toLowerCase()
const losRecibe = async (tx: Ejecutor): Promise<boolean> => (await correoDe(tx)) === RECIBE_AVISOS_DE_CARGAS

/** `null` si quien mira no los recibe ni los ve. */
export const avisosDeCargasCon = (conexion: Conexion, principal: Principal): Promise<AvisosDeCargas | null> =>
  conDatos(conexion, principal, async (tx) => {
    const correo = await correoDe(tx)
    if (correo !== RECIBE_AVISOS_DE_CARGAS && correo !== VE_CARGAS) return null
    const avisos = await listAgentLoadNotices(tx, A_LA_VISTA)
    if (correo === VE_CARGAS) return { marca: false, pendientes: avisos.slice(0, A_LA_VISTA), leidas: [] }
    return { marca: true, pendientes: avisos.filter((a) => a.readAt === null), leidas: avisos.filter((a) => a.readAt !== null) }
  })

export const avisosDeCargas = (principal: Principal): Promise<AvisosDeCargas | null> => avisosDeCargasCon(sql(), principal)

/** El número del menú. */
export const cargasSinLeerCon = (conexion: Conexion, principal: Principal): Promise<number> =>
  conDatos(conexion, principal, async (tx) => ((await losRecibe(tx)) ? countUnreadAgentLoads(tx) : 0))

export const cargasSinLeer = (principal: Principal): Promise<number> => cargasSinLeerCon(sql(), principal)

export const marcarCargaLeidaCon = async (conexion: Conexion, principal: Principal, operacion: string): Promise<void> => {
  if (!esUuid(operacion)) return
  await conDatos(conexion, principal, async (tx) => {
    if (await losRecibe(tx)) await markAgentLoadRead(tx, operacion)
  })
}

export const marcarCargaLeida = (principal: Principal, operacion: string): Promise<void> => marcarCargaLeidaCon(sql(), principal, operacion)
