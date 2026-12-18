// Medios de pago de Zoho (Contactos y Cuentas) → `party_payment_method` (0057).
//
// Zoho guarda en cada contacto o cuenta un CBU, una tarjeta (número, marca y vencimiento) y un
// solo «Banco». De cada fila salen hasta dos medios: un débito por el CBU y una tarjeta de
// crédito. Se valida igual que en la app (dígitos verificadores del CBU, Luhn de la tarjeta);
// lo que no pasa no se carga y queda en la lista para revisar con el ID de Zoho y el motivo,
// nunca con el número. El titular no está en Zoho: queda sin cargar. El banco del débito sale
// del CBU; el de la tarjeta es el «Banco» de Zoho, que puede no ser el emisor.
//
// El número se cifra con la función que le pasan (la de `packages/api`, con
// `MEDIOS_DE_PAGO_KEY`): este módulo nunca lo escribe en claro en la base ni lo devuelve.

import type postgres from 'postgres'

import type { CardBrand, PaymentMethodKind } from '../payment-method.ts'
import { bankFromCbu, cardBrandFromNumber, isValidCbu, passesLuhn } from '../payment-method.ts'

type Ejecutor = postgres.Sql | postgres.TransactionSql

export type EntidadZoho = 'Contactos' | 'Cuentas'

/**
 * Los encabezados de Zoho de cada dato, con los nombres que usa cada módulo: en Contactos el
 * número es «Tarjeta número» y en Cuentas, «Tarjeta». El código de seguridad («Tarjeta código
 * seg.») no se lee nunca.
 */
export const CAMPOS_MEDIO_DE_PAGO = {
  banco: ['Banco'],
  cbu: ['CBU'],
  tarjetaNumero: ['Tarjeta número', 'Tarjeta'],
  tarjetaMarca: ['Tarjeta marca'],
  tarjetaVencimiento: ['Tarjeta vencimiento'],
} as const

export type CampoDeMedio = keyof typeof CAMPOS_MEDIO_DE_PAGO

/** Qué encabezado del export lleva cada dato, o cuáles faltan (con sus nombres posibles). */
export const columnasDeMediosDePago = (
  encabezados: readonly string[],
): { readonly ok: true; readonly columnas: Readonly<Record<CampoDeMedio, string>> } | { readonly ok: false; readonly faltan: string[] } => {
  const columnas: Partial<Record<CampoDeMedio, string>> = {}
  const faltan: string[] = []
  for (const [campo, nombres] of Object.entries(CAMPOS_MEDIO_DE_PAGO) as [CampoDeMedio, readonly string[]][]) {
    const encontrado = nombres.find((n) => encabezados.includes(n))
    if (encontrado === undefined) faltan.push(nombres.map((n) => `«${n}»`).join(' o '))
    else columnas[campo] = encontrado
  }
  const { banco, cbu, tarjetaNumero, tarjetaMarca, tarjetaVencimiento } = columnas
  if (banco === undefined || cbu === undefined || tarjetaNumero === undefined || tarjetaMarca === undefined || tarjetaVencimiento === undefined)
    return { ok: false, faltan }
  return { ok: true, columnas: { banco, cbu, tarjetaNumero, tarjetaMarca, tarjetaVencimiento } }
}

export interface FilaDeMedios {
  readonly entidad: EntidadZoho
  readonly zohoId: string
  readonly banco: string
  readonly cbu: string
  readonly tarjetaNumero: string
  readonly tarjetaMarca: string
  readonly tarjetaVencimiento: string
}

export type MotivoParaRevisar = 'sin-cliente' | 'cbu-invalido' | 'tarjeta-invalida' | 'marca' | 'vencimiento'

export interface ParaRevisar {
  readonly entidad: EntidadZoho
  readonly zohoId: string
  readonly campo: 'CBU' | 'Tarjeta'
  readonly motivo: MotivoParaRevisar
}

export interface AltaDeMedio {
  readonly partyId: string
  readonly kind: PaymentMethodKind
  readonly cardBrand: CardBrand | null
  readonly cardExpiry: string | null
  readonly bank: string | null
  /** Los dígitos, para cifrar. No se imprimen nunca. */
  readonly number: string
}

export interface PlanDeMedios {
  readonly altas: AltaDeMedio[]
  /** Ya estaban en Broker OS (mismo cliente, tipo y cuatro últimos). */
  readonly yaCargados: number
  /** Repetidos en Zoho para el mismo cliente. */
  readonly repetidos: number
  readonly revisar: ParaRevisar[]
}

export interface MedioExistente {
  readonly partyId: string
  readonly kind: PaymentMethodKind
  readonly last4: string
}

const plano = (texto: string): string =>
  texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()

/** Sólo los dígitos, sin las notas entre paréntesis («… 06 (CA)») ni los separadores; `null` si queda otra cosa. */
const numeroDeZoho = (texto: string): string | null => {
  const limpio = texto.replace(/\([^)]*\)/g, '').replace(/[\s./_-]/g, '')
  return /^\d+$/.test(limpio) ? limpio : null
}

/** La marca como la escribe Zoho («Visa», «Master», «AMEX»…), para cuando el número no la dice. */
export const marcaDeZoho = (texto: string): CardBrand | null => {
  const t = plano(texto)
  if (t === '') return null
  if (t.startsWith('visa')) return 'VISA'
  if (t.startsWith('master')) return 'MASTERCARD'
  if (t.startsWith('amex') || t.startsWith('american')) return 'AMEX'
  if (t.startsWith('cabal')) return 'CABAL'
  if (t.startsWith('naranja')) return 'NARANJA'
  if (t.startsWith('diners')) return 'DINERS'
  return null
}

/**
 * El vencimiento de Zoho como el primer día de su mes (`AAAA-MM-01`). Zoho lo guarda como
 * fecha: AAAA-MM-DD en el export o D/M/AA como se ve en pantalla («1/6/27» es junio de 2027).
 * También acepta MM/AA. `null` si no se entiende.
 */
export const vencimientoDeZoho = (texto: string): string | null => {
  const t = texto.trim()
  const iso = /^(\d{4})-(\d{1,2})-\d{1,2}/.exec(t)
  const dma = /^\d{1,2}\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(t)
  const ma = /^(\d{1,2})\/(\d{2}|\d{4})$/.exec(t)
  const [anio, mes] = iso !== null ? [iso[1], iso[2]] : dma !== null ? [dma[2], dma[1]] : ma !== null ? [ma[2], ma[1]] : []
  if (anio === undefined || mes === undefined) return null
  const a = anio.length === 2 ? 2000 + Number(anio) : Number(anio)
  const m = Number(mes)
  if (m < 1 || m > 12 || a < 2000 || a > 2099) return null
  return `${String(a)}-${String(m).padStart(2, '0')}-01`
}

const bancoDeZoho = (texto: string): string | null => {
  const t = texto.replace(/\s+/g, ' ').trim()
  return t === '' ? null : t.slice(0, 80).trim()
}

/**
 * Qué se carga y qué queda para revisar. `clientes` lleva «Contactos:<id>» o «Cuentas:<id>»
 * al cliente de Broker OS (`party_source_link`).
 */
export const planificarMediosDePagoZoho = (
  filas: readonly FilaDeMedios[],
  clientes: ReadonlyMap<string, string>,
  existentes: readonly MedioExistente[],
): PlanDeMedios => {
  const cargados = new Set(existentes.map((e) => `${e.partyId}:${e.kind}:${e.last4}`))
  const vistos = new Set<string>()
  const altas: AltaDeMedio[] = []
  const revisar: ParaRevisar[] = []
  let yaCargados = 0
  let repetidos = 0

  const sumar = (alta: AltaDeMedio): void => {
    const clave = `${alta.partyId}:${alta.kind}:${alta.number}`
    if (vistos.has(clave)) {
      repetidos++
      return
    }
    vistos.add(clave)
    if (cargados.has(`${alta.partyId}:${alta.kind}:${alta.number.slice(-4)}`)) {
      yaCargados++
      return
    }
    altas.push(alta)
  }

  for (const f of filas) {
    const conCbu = f.cbu.trim() !== ''
    const conTarjeta = f.tarjetaNumero.trim() !== ''
    if (!conCbu && !conTarjeta) continue
    const marcar = (campo: ParaRevisar['campo'], motivo: MotivoParaRevisar) => revisar.push({ entidad: f.entidad, zohoId: f.zohoId, campo, motivo })
    const partyId = clientes.get(`${f.entidad}:${f.zohoId}`)
    if (partyId === undefined) {
      if (conCbu) marcar('CBU', 'sin-cliente')
      if (conTarjeta) marcar('Tarjeta', 'sin-cliente')
      continue
    }
    const banco = bancoDeZoho(f.banco)

    if (conCbu) {
      const cbu = numeroDeZoho(f.cbu)
      if (cbu === null || !isValidCbu(cbu)) marcar('CBU', 'cbu-invalido')
      else sumar({ partyId, kind: 'DEBITO', cardBrand: null, cardExpiry: null, bank: bankFromCbu(cbu) ?? banco, number: cbu })
    }

    if (conTarjeta) {
      const numero = numeroDeZoho(f.tarjetaNumero)
      if (numero === null || numero.length < 13 || numero.length > 19 || !passesLuhn(numero)) {
        marcar('Tarjeta', 'tarjeta-invalida')
        continue
      }
      const cardBrand = cardBrandFromNumber(numero) ?? marcaDeZoho(f.tarjetaMarca)
      if (cardBrand === null) {
        marcar('Tarjeta', 'marca')
        continue
      }
      const cardExpiry = vencimientoDeZoho(f.tarjetaVencimiento)
      if (cardExpiry === null) {
        marcar('Tarjeta', 'vencimiento')
        continue
      }
      sumar({ partyId, kind: 'CREDITO', cardBrand, cardExpiry, bank: banco, number: numero })
    }
  }
  return { altas, yaCargados, repetidos, revisar }
}

/** Los medios que ya están en la base, para no cargarlos dos veces. */
export const mediosExistentes = async (sql: Ejecutor): Promise<MedioExistente[]> =>
  sql<MedioExistente[]>`select party_id::text as "partyId", kind, number_last4 as "last4" from party_payment_method`

/** Un número cifrado de los que ya están, para comprobar que la clave es la misma. */
export const unNumeroCifrado = async (sql: Ejecutor): Promise<Uint8Array | null> => {
  const [fila] = await sql<{ cipher: Uint8Array }[]>`select number_cipher as cipher from party_payment_method limit 1`
  return fila?.cipher ?? null
}

/** Carga las altas a nombre de `usuarioId`, con el número cifrado por `cifrar`. */
export const aplicarMediosDePagoZoho = async (
  sql: Ejecutor,
  altas: readonly AltaDeMedio[],
  usuarioId: string,
  cifrar: (numero: string) => Uint8Array,
): Promise<number> => {
  for (const a of altas) {
    await sql`
      insert into party_payment_method (party_id, kind, card_brand, holder_name, card_expiry, bank, number_last4, number_cipher, created_by_user_id)
      values (${a.partyId}, ${a.kind}, ${a.cardBrand}, null, ${a.cardExpiry}, ${a.bank}, ${a.number.slice(-4)}, ${Buffer.from(cifrar(a.number))}, ${usuarioId})`
  }
  return altas.length
}
