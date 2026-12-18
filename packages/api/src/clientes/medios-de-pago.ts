// Medios de pago de un cliente (0057): tarjeta de crédito o débito en cuenta, como los ve y
// edita el equipo desde la ficha. Por `conDatos`: como `broker_app`, a nombre de quien mira,
// con RLS decidiendo. El número entero se cifra y se descifra acá con `MEDIOS_DE_PAGO_KEY`
// (AES-256-GCM, como las contraseñas de los portales, con su propia clave): la base sólo
// guarda el texto cifrado y los cuatro últimos dígitos. Ninguna herramienta del MCP usa este
// módulo, así que un agente nunca recibe un número.

import type { CardBrand, PaymentMethod, PaymentMethodKind } from '@del-campo/db'
import {
  CARD_BRAND_LABELS,
  CARD_BRANDS,
  SUGGESTED_BANKS,
  addPaymentMethod,
  cleanPaymentMethod,
  deletePaymentMethod,
  getPaymentMethodKind,
  listPaymentMethods,
  partyIsVisible,
  revealPaymentMethodNumber,
  updatePaymentMethod,
} from '@del-campo/db'

import type { Conexion } from '../acceso/base.ts'
import { conDatos } from '../acceso/datos.ts'
import { cifrar, claveDeTokens, descifrar } from '../correo/cifrado.ts'
import type { Env } from '../correo/config.ts'
import { sql } from '../db.ts'
import { esUuid } from '../polizas/edicion.ts'
import type { Principal } from '../session/admission.ts'

export type { CardBrand, PaymentMethod, PaymentMethodKind }
export { CARD_BRAND_LABELS, CARD_BRANDS, SUGGESTED_BANKS }

/** La clave que cifra los números, o `null` si este entorno no la tiene. */
export const claveMediosDePago = (env: Env = process.env): Buffer | null => {
  const valor = (env.MEDIOS_DE_PAGO_KEY ?? '').trim()
  return valor === '' ? null : claveDeTokens(valor, 'MEDIOS_DE_PAGO_KEY')
}

export type ResultadoDeMedioDePago =
  | 'guardado'
  | 'tipo'
  | 'numero'
  | 'marca'
  | 'titular'
  | 'vencimiento'
  | 'cbu'
  | 'banco'
  | 'sin-clave'
  | 'inexistente'

export const MENSAJE_DE_MEDIO_DE_PAGO: Readonly<Record<ResultadoDeMedioDePago, string>> = {
  guardado: 'Guardado.',
  tipo: 'Elegí crédito o débito.',
  numero: 'El número de tarjeta no es válido: son 13 a 19 dígitos y alguno está mal.',
  marca: 'La marca no sale del número: elegila en «Marca».',
  titular: 'Cargá el nombre del titular como figura en la tarjeta (hasta 120 caracteres).',
  vencimiento: 'El vencimiento va como MM/AA, por ejemplo 08/29.',
  cbu: 'El CBU no es válido: son 22 dígitos y alguno está mal.',
  banco: 'Cargá el banco (hasta 80 caracteres).',
  'sin-clave': 'Falta configurar MEDIOS_DE_PAGO_KEY en Vercel para guardar y ver los números.',
  inexistente: 'Ese medio de pago ya no está.',
}

export interface DatosDeMedioDePago {
  /** `CREDITO` o `DEBITO`. Al editar no cambia. */
  readonly tipo: string
  /** El número de la tarjeta o el CBU. Al editar, vacío deja el que estaba. */
  readonly numero: string
  readonly marca: string
  readonly titular: string
  readonly vencimiento: string
  readonly banco: string
}

export type MotivoSinNumero = 'sin-clave' | 'inexistente' | 'ilegible'

export type NumeroRevelado = { readonly ok: true; readonly numero: string } | { readonly ok: false; readonly motivo: MotivoSinNumero }

export const MENSAJE_SIN_NUMERO: Readonly<Record<MotivoSinNumero, string>> = {
  'sin-clave': MENSAJE_DE_MEDIO_DE_PAGO['sin-clave'],
  inexistente: MENSAJE_DE_MEDIO_DE_PAGO.inexistente,
  ilegible: 'No se pudo leer el número: se guardó con otra MEDIOS_DE_PAGO_KEY. Hay que volver a cargarlo.',
}

export const mediosDePagoCon = (conexion: Conexion, principal: Principal, partyId: string): Promise<PaymentMethod[]> =>
  esUuid(partyId) ? conDatos(conexion, principal, (tx) => listPaymentMethods(tx, partyId)) : Promise.resolve([])

/** Sin `id`, suma un medio de pago al cliente; con `id`, cambia ése. */
export const guardarMedioDePagoCon = async (
  conexion: Conexion,
  principal: Principal,
  clave: Buffer | null,
  partyId: string,
  id: string,
  datos: DatosDeMedioDePago,
): Promise<ResultadoDeMedioDePago> => {
  if (!esUuid(partyId) || (id !== '' && !esUuid(id))) return 'inexistente'
  return conDatos(conexion, principal, async (tx): Promise<ResultadoDeMedioDePago> => {
    const actual = id === '' ? undefined : await getPaymentMethodKind(tx, partyId, id)
    if (actual === null) return 'inexistente'
    const limpio = cleanPaymentMethod(
      { kind: datos.tipo, number: datos.numero, cardBrand: datos.marca, holderName: datos.titular, cardExpiry: datos.vencimiento, bank: datos.banco },
      actual,
    )
    if (limpio.kind === 'invalid') return limpio.problem
    const { number } = limpio.data
    if (number !== null && clave === null) return 'sin-clave'
    const numero = number === null || clave === null ? null : { last4: number.slice(-4), cipher: cifrar(number, clave) }
    if (id !== '') return (await updatePaymentMethod(tx, partyId, id, limpio.data, numero)) ? 'guardado' : 'inexistente'
    if (numero === null || !(await partyIsVisible(tx, partyId))) return 'inexistente'
    await addPaymentMethod(tx, partyId, limpio.data, numero.last4, numero.cipher)
    return 'guardado'
  })
}

/** El número entero, para mostrarlo o copiarlo. Queda registrado quién lo pidió. */
export const revelarNumeroCon = async (
  conexion: Conexion,
  principal: Principal,
  clave: Buffer | null,
  partyId: string,
  id: string,
): Promise<NumeroRevelado> => {
  if (!esUuid(partyId) || !esUuid(id)) return { ok: false, motivo: 'inexistente' }
  if (clave === null) return { ok: false, motivo: 'sin-clave' }
  const cifrado = await conDatos(conexion, principal, (tx) => revealPaymentMethodNumber(tx, partyId, id))
  if (cifrado === null) return { ok: false, motivo: 'inexistente' }
  try {
    return { ok: true, numero: descifrar(cifrado, clave) }
  } catch {
    return { ok: false, motivo: 'ilegible' }
  }
}

export const eliminarMedioDePagoCon = async (conexion: Conexion, principal: Principal, partyId: string, id: string): Promise<ResultadoDeMedioDePago> => {
  if (!esUuid(partyId) || !esUuid(id)) return 'inexistente'
  return (await conDatos(conexion, principal, (tx) => deletePaymentMethod(tx, partyId, id))) ? 'guardado' : 'inexistente'
}

export const mediosDePago = (principal: Principal, partyId: string): Promise<PaymentMethod[]> => mediosDePagoCon(sql(), principal, partyId)
export const guardarMedioDePago = (principal: Principal, partyId: string, id: string, datos: DatosDeMedioDePago): Promise<ResultadoDeMedioDePago> =>
  guardarMedioDePagoCon(sql(), principal, claveMediosDePago(), partyId, id, datos)
export const revelarNumero = (principal: Principal, partyId: string, id: string): Promise<NumeroRevelado> =>
  revelarNumeroCon(sql(), principal, claveMediosDePago(), partyId, id)
export const eliminarMedioDePago = (principal: Principal, partyId: string, id: string): Promise<ResultadoDeMedioDePago> =>
  eliminarMedioDePagoCon(sql(), principal, partyId, id)
/** Si este entorno puede guardar y mostrar números. Una clave mal cargada cuenta como ninguna: la ficha no se cae por eso. */
export const mediosDePagoConClave = (): boolean => {
  try {
    return claveMediosDePago() !== null
  } catch (error) {
    console.error('medios de pago:', error instanceof Error ? error.message : error)
    return false
  }
}
