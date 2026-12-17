// Accesos de los productores al portal de cada compañía (0056), como los ve y edita el
// equipo desde la ficha. Por `conDatos`: como `broker_app`, a nombre de quien mira, con RLS
// decidiendo. La contraseña se cifra y se descifra acá con `PORTALES_KEY` (AES-256-GCM, como
// el permiso de Gmail): la base sólo guarda el texto cifrado. Ninguna herramienta del MCP
// usa este módulo, así que un agente nunca recibe una contraseña.

import type { PortalAccess } from '@del-campo/db'
import {
  addPortalAccess,
  cleanPortalAccess,
  deletePortalAccess,
  getProviderStatus,
  listPortalAccesses,
  listPortalProducers,
  revealPortalPassword,
  updatePortalAccess,
} from '@del-campo/db'

import type { Conexion } from '../acceso/base.ts'
import { conDatos } from '../acceso/datos.ts'
import { cifrar, claveDeTokens, descifrar } from '../correo/cifrado.ts'
import type { Env } from '../correo/config.ts'
import { sql } from '../db.ts'
import { esUuid } from '../polizas/edicion.ts'
import type { Principal } from '../session/admission.ts'

export type { PortalAccess }

/** La clave que cifra las contraseñas, o `null` si este entorno no la tiene. */
export const clavePortales = (env: Env = process.env): Buffer | null => {
  const valor = (env.PORTALES_KEY ?? '').trim()
  return valor === '' ? null : claveDeTokens(valor, 'PORTALES_KEY')
}

export interface AccesosDeCompania {
  readonly accesos: PortalAccess[]
  /** Los nombres que se sugieren en «Productor». */
  readonly productores: string[]
}

export type ResultadoDeAcceso = 'guardado' | 'productor' | 'usuario' | 'codigo' | 'portal' | 'contrasena' | 'sin-clave' | 'inexistente'

export const MENSAJE_DE_ACCESO: Readonly<Record<ResultadoDeAcceso, string>> = {
  guardado: 'Guardado.',
  productor: 'Elegí o escribí el productor (hasta 80 caracteres).',
  usuario: 'Cargá el usuario del portal (hasta 200 caracteres).',
  codigo: 'El código de productor va hasta 60 caracteres.',
  portal: 'La dirección del portal no es válida. Por ejemplo: https://productores.compania.com.ar',
  contrasena: 'La contraseña va hasta 200 caracteres.',
  'sin-clave': 'Falta configurar PORTALES_KEY en Vercel para guardar y ver contraseñas.',
  inexistente: 'Ese acceso ya no está.',
}

export interface DatosDeAcceso {
  readonly productor: string
  readonly usuario: string
  /** Al editar, vacía deja la que estaba. */
  readonly contrasena: string
  readonly codigo: string
  readonly portal: string
}

export type MotivoSinContrasena = 'sin-clave' | 'inexistente' | 'ilegible'

export type Revelacion = { readonly ok: true; readonly contrasena: string } | { readonly ok: false; readonly motivo: MotivoSinContrasena }

export const MENSAJE_SIN_CONTRASENA: Readonly<Record<MotivoSinContrasena, string>> = {
  'sin-clave': MENSAJE_DE_ACCESO['sin-clave'],
  inexistente: 'Ese acceso ya no tiene contraseña cargada.',
  ilegible: 'No se pudo leer la contraseña: se guardó con otra PORTALES_KEY. Hay que volver a cargarla.',
}

const TOPE_DE_CONTRASENA = 200

export const accesosDeCompaniaCon = (conexion: Conexion, principal: Principal, partyId: string): Promise<AccesosDeCompania> =>
  esUuid(partyId)
    ? conDatos(conexion, principal, async (tx) => ({ accesos: await listPortalAccesses(tx, partyId), productores: await listPortalProducers(tx) }))
    : Promise.resolve({ accesos: [], productores: [] })

/** Sin `id`, suma un acceso a la compañía; con `id`, cambia ése. */
export const guardarAccesoCon = async (
  conexion: Conexion,
  principal: Principal,
  clave: Buffer | null,
  partyId: string,
  id: string,
  datos: DatosDeAcceso,
): Promise<ResultadoDeAcceso> => {
  if (!esUuid(partyId) || (id !== '' && !esUuid(id))) return 'inexistente'
  const limpio = cleanPortalAccess({ producer: datos.productor, username: datos.usuario, producerCode: datos.codigo, portalUrl: datos.portal })
  if (limpio.kind === 'invalid') return limpio.problem
  const contrasena = datos.contrasena.trim()
  if (contrasena.length > TOPE_DE_CONTRASENA) return 'contrasena'
  if (contrasena !== '' && clave === null) return 'sin-clave'
  const cifrada = contrasena === '' || clave === null ? null : cifrar(contrasena, clave)
  return conDatos(conexion, principal, async (tx): Promise<ResultadoDeAcceso> => {
    if (id !== '') return (await updatePortalAccess(tx, partyId, id, limpio.data, cifrada)) ? 'guardado' : 'inexistente'
    if ((await getProviderStatus(tx, partyId)) === null) return 'inexistente'
    await addPortalAccess(tx, partyId, limpio.data, cifrada)
    return 'guardado'
  })
}

/** La contraseña en claro, para mostrarla o copiarla. Queda registrado quién la pidió. */
export const revelarContrasenaCon = async (
  conexion: Conexion,
  principal: Principal,
  clave: Buffer | null,
  partyId: string,
  id: string,
): Promise<Revelacion> => {
  if (!esUuid(partyId) || !esUuid(id)) return { ok: false, motivo: 'inexistente' }
  if (clave === null) return { ok: false, motivo: 'sin-clave' }
  const cifrada = await conDatos(conexion, principal, (tx) => revealPortalPassword(tx, partyId, id))
  if (cifrada === null) return { ok: false, motivo: 'inexistente' }
  try {
    return { ok: true, contrasena: descifrar(cifrada, clave) }
  } catch {
    return { ok: false, motivo: 'ilegible' }
  }
}

export const eliminarAccesoCon = async (conexion: Conexion, principal: Principal, partyId: string, id: string): Promise<ResultadoDeAcceso> => {
  if (!esUuid(partyId) || !esUuid(id)) return 'inexistente'
  return (await conDatos(conexion, principal, (tx) => deletePortalAccess(tx, partyId, id))) ? 'guardado' : 'inexistente'
}

export const accesosDeCompania = (principal: Principal, partyId: string): Promise<AccesosDeCompania> => accesosDeCompaniaCon(sql(), principal, partyId)
export const guardarAcceso = (principal: Principal, partyId: string, id: string, datos: DatosDeAcceso): Promise<ResultadoDeAcceso> =>
  guardarAccesoCon(sql(), principal, clavePortales(), partyId, id, datos)
export const revelarContrasena = (principal: Principal, partyId: string, id: string): Promise<Revelacion> =>
  revelarContrasenaCon(sql(), principal, clavePortales(), partyId, id)
export const eliminarAcceso = (principal: Principal, partyId: string, id: string): Promise<ResultadoDeAcceso> => eliminarAccesoCon(sql(), principal, partyId, id)
/** Si este entorno puede guardar y mostrar contraseñas. Una clave mal cargada cuenta como ninguna: la ficha no se cae por eso. */
export const portalesConClave = (): boolean => {
  try {
    return clavePortales() !== null
  } catch (error) {
    console.error('accesos al portal:', error instanceof Error ? error.message : error)
    return false
  }
}
