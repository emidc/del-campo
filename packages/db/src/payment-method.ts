// Medios de pago de un cliente (0057_medios_de_pago.sql): tarjeta de crédito o débito en
// cuenta. El número entero entra y sale cifrado: lo cifra y lo descifra `packages/api` con
// `MEDIOS_DE_PAGO_KEY`, que no vive en la base. Acá están las reglas que lo validan (Luhn para
// la tarjeta, los dígitos verificadores del CBU), la marca que sale del número y el banco que
// sale del CBU. Las consultas corren con el Ejecutor que les dan: desde la app, la transacción
// restringida de `conDatos`, donde RLS decide y `authz.usuario()` es quien actúa.

import type postgres from 'postgres'

type QueryExecutor = postgres.Sql | postgres.TransactionSql

export type PaymentMethodKind = 'CREDITO' | 'DEBITO'

export const CARD_BRANDS = ['VISA', 'MASTERCARD', 'AMEX', 'CABAL', 'NARANJA', 'DINERS', 'OTRA'] as const
export type CardBrand = (typeof CARD_BRANDS)[number]

export const CARD_BRAND_LABELS: Readonly<Record<CardBrand, string>> = {
  VISA: 'Visa',
  MASTERCARD: 'Mastercard',
  AMEX: 'American Express',
  CABAL: 'Cabal',
  NARANJA: 'Naranja',
  DINERS: 'Diners Club',
  OTRA: 'Otra',
}

export const isCardBrand = (valor: string): valor is CardBrand => (CARD_BRANDS as readonly string[]).includes(valor)

/** Sólo los dígitos: el número se escribe con espacios, guiones o puntos. */
const digitos = (texto: string): string => texto.replace(/[\s./_-]/g, '')

/** El control de Luhn de los números de tarjeta (ISO/IEC 7812). */
export const passesLuhn = (numero: string): boolean => {
  let suma = 0
  for (let i = 0; i < numero.length; i++) {
    let d = Number(numero[numero.length - 1 - i])
    if (i % 2 === 1) {
      d *= 2
      if (d > 9) d -= 9
    }
    suma += d
  }
  return suma % 10 === 0
}

/**
 * La marca por el principio del número (los rangos IIN públicos de cada red), o `null` si no
 * la reconoce: Cabal, Naranja y las demás las elige el equipo.
 */
export const cardBrandFromNumber = (numero: string): CardBrand | null => {
  const prefijo = (largo: number): number => Number(numero.slice(0, largo))
  if (/^3[47]/.test(numero) && numero.length === 15) return 'AMEX'
  if (numero.startsWith('4')) return 'VISA'
  if ((prefijo(2) >= 51 && prefijo(2) <= 55) || (prefijo(4) >= 2221 && prefijo(4) <= 2720)) return 'MASTERCARD'
  if (/^3(0[0-5]|[689])/.test(numero)) return 'DINERS'
  return null
}

/** Las entidades por su código del BCRA: los tres primeros dígitos del CBU. */
export const BANKS_BY_CODE: Readonly<Record<string, string>> = {
  '007': 'Banco Galicia',
  '011': 'Banco Nación',
  '014': 'Banco Provincia',
  '015': 'ICBC',
  '016': 'Citibank',
  '017': 'BBVA',
  '020': 'Banco de Córdoba',
  '027': 'Banco Supervielle',
  '029': 'Banco Ciudad',
  '034': 'Banco Patagonia',
  '044': 'Banco Hipotecario',
  '045': 'Banco de San Juan',
  '060': 'Banco del Tucumán',
  '065': 'Banco Municipal de Rosario',
  '072': 'Banco Santander',
  '083': 'Banco del Chubut',
  '086': 'Banco de Santa Cruz',
  '093': 'Banco de La Pampa',
  '094': 'Banco de Corrientes',
  '097': 'Banco Provincia del Neuquén',
  '131': 'Bank of China',
  '143': 'Brubank',
  '147': 'Bibank',
  '165': 'JPMorgan',
  '191': 'Banco Credicoop',
  '198': 'Banco de Valores',
  '247': 'Banco Roela',
  '254': 'Banco Mariva',
  '266': 'BNP Paribas',
  '268': 'Banco Provincia de Tierra del Fuego',
  '269': 'Banco de la República Oriental del Uruguay',
  '277': 'Banco Saenz',
  '281': 'Banco Meridian',
  '285': 'Banco Macro',
  '299': 'Banco Comafi',
  '300': 'BICE',
  '301': 'Banco Piano',
  '305': 'Banco Julio',
  '309': 'Banco Rioja',
  '310': 'Banco del Sol',
  '311': 'Nuevo Banco del Chaco',
  '312': 'Banco Voii',
  '315': 'Banco de Formosa',
  '319': 'Banco CMF',
  '321': 'Banco de Santiago del Estero',
  '322': 'Banco Industrial',
  '330': 'Nuevo Banco de Santa Fe',
  '331': 'Banco Cetelem',
  '332': 'Banco de Servicios Financieros',
  '338': 'Banco de Servicios y Transacciones',
  '339': 'RCI Banque',
  '340': 'BACS',
  '341': 'Banco Masventas',
  '384': 'Ualá',
  '386': 'Nuevo Banco de Entre Ríos',
  '389': 'Banco Columbia',
  '426': 'Banco Bica',
  '431': 'Banco Coinag',
  '432': 'Banco de Comercio',
  '435': 'Banco Sucrédito Regional',
  '448': 'Banco Dino',
}

/** Las billeteras por el principio de su CVU (los CVU empiezan con 000). */
const BILLETERAS: Readonly<Record<string, string>> = {
  '0000003': 'Mercado Pago',
  '0000058': 'Ualá',
  '0000168': 'Naranja X',
}

/** Los bancos para sugerir al cargar una tarjeta: los del BCRA y los emisores que no son bancos. */
export const SUGGESTED_BANKS: readonly string[] = [
  ...new Set([...Object.values(BANKS_BY_CODE), ...Object.values(BILLETERAS), 'American Express', 'Naranja X']),
].sort((a, b) => a.localeCompare(b, 'es'))

const digitoVerificador = (bloque: string, pesos: readonly number[]): number => {
  let suma = 0
  for (let i = 0; i < pesos.length; i++) suma += Number(bloque[i]) * (pesos[i] ?? 0)
  return (10 - (suma % 10)) % 10
}

/** Si son los 22 dígitos de un CBU o CVU con sus dos dígitos verificadores bien. */
export const isValidCbu = (cbu: string): boolean =>
  /^\d{22}$/.test(cbu) &&
  digitoVerificador(cbu.slice(0, 7), [7, 1, 3, 9, 7, 1, 3]) === Number(cbu[7]) &&
  digitoVerificador(cbu.slice(8, 21), [3, 9, 7, 1, 3, 9, 7, 1, 3, 9, 7, 1, 3]) === Number(cbu[21])

/** El banco (o la billetera, si es un CVU) por el principio del CBU, o `null` si no lo conoce. */
export const bankFromCbu = (cbu: string): string | null =>
  cbu.startsWith('000') ? (BILLETERAS[cbu.slice(0, 7)] ?? null) : (BANKS_BY_CODE[cbu.slice(0, 3)] ?? null)

/** El vencimiento escrito como MM/AA (o MM/AAAA) como el primer día de ese mes, `AAAA-MM-01`; `null` si no se entiende. */
export const parseCardExpiry = (texto: string): string | null => {
  const partes = /^\s*(\d{1,2})\s*[/-]?\s*(\d{2}|\d{4})\s*$/.exec(texto)
  if (partes === null) return null
  const [, mm = '', aa = ''] = partes
  const mes = Number(mm)
  const anio = aa.length === 2 ? 2000 + Number(aa) : Number(aa)
  if (mes < 1 || mes > 12 || anio < 2000 || anio > 2099) return null
  return `${String(anio)}-${String(mes).padStart(2, '0')}-01`
}

export interface PaymentMethod {
  readonly id: string
  readonly kind: PaymentMethodKind
  readonly cardBrand: CardBrand | null
  /** `null` en un débito, y en una tarjeta traída de Zoho hasta que se cargue. */
  readonly holderName: string | null
  /** `AAAA-MM-01`, el mes en que vence. */
  readonly cardExpiry: string | null
  /** `null` si no se supo al traerlo de Zoho. */
  readonly bank: string | null
  readonly last4: string
  readonly updatedAt: Date
  readonly updatedBy: string | null
}

export interface PaymentMethodInput {
  /** Al editar no cambia: el tipo queda el que era. */
  readonly kind: string
  /** Vacío al editar: queda el número que estaba. */
  readonly number: string
  /** La marca que eligió el equipo; vale sólo si el número no la dice. */
  readonly cardBrand: string
  readonly holderName: string
  readonly cardExpiry: string
  readonly bank: string
}

export interface PaymentMethodData {
  readonly kind: PaymentMethodKind
  readonly cardBrand: CardBrand | null
  readonly holderName: string | null
  readonly cardExpiry: string | null
  readonly bank: string | null
  /** Los dígitos, para cifrar; `null` si queda el que estaba. */
  readonly number: string | null
}

export type PaymentMethodProblem = 'tipo' | 'numero' | 'marca' | 'titular' | 'vencimiento' | 'cbu' | 'banco'

export type CleanPaymentMethodResult =
  | { readonly kind: 'ok'; readonly data: PaymentMethodData }
  | { readonly kind: 'invalid'; readonly problem: PaymentMethodProblem }

const unaLinea = (texto: string): string => texto.replace(/\s+/g, ' ').trim()

/**
 * Los datos como se guardan, o qué falta. `actual` es el medio que se edita: su tipo manda, y
 * sin número nuevo quedan su número y su marca. La marca del número le gana a la elegida; el
 * banco del CBU completa el banco si quedó vacío. Uno nuevo pide titular y banco; al editar
 * pueden quedar vacíos, como los que vienen de Zoho.
 */
export const cleanPaymentMethod = (
  input: PaymentMethodInput,
  actual?: { readonly kind: PaymentMethodKind; readonly cardBrand: CardBrand | null },
): CleanPaymentMethodResult => {
  const kind = actual?.kind ?? input.kind
  if (kind !== 'CREDITO' && kind !== 'DEBITO') return { kind: 'invalid', problem: 'tipo' }
  const numero = digitos(input.number)
  const nuevo = actual === undefined
  if (numero === '' && nuevo) return { kind: 'invalid', problem: kind === 'CREDITO' ? 'numero' : 'cbu' }
  let bank = unaLinea(input.bank)
  const bancoMal = (): boolean => (bank === '' && nuevo) || bank.length > 80

  if (kind === 'DEBITO') {
    if (numero !== '' && !isValidCbu(numero)) return { kind: 'invalid', problem: 'cbu' }
    if (bank === '' && numero !== '') bank = bankFromCbu(numero) ?? ''
    if (bancoMal()) return { kind: 'invalid', problem: 'banco' }
    const data: PaymentMethodData = { kind, cardBrand: null, holderName: null, cardExpiry: null, bank: bank === '' ? null : bank, number: numero === '' ? null : numero }
    return { kind: 'ok', data }
  }

  if (numero !== '' && (!/^\d{13,19}$/.test(numero) || !passesLuhn(numero))) return { kind: 'invalid', problem: 'numero' }
  const elegida = isCardBrand(input.cardBrand) ? input.cardBrand : null
  const cardBrand = (numero === '' ? null : cardBrandFromNumber(numero)) ?? elegida ?? actual?.cardBrand ?? null
  if (cardBrand === null) return { kind: 'invalid', problem: 'marca' }
  const holderName = unaLinea(input.holderName)
  if ((holderName === '' && nuevo) || holderName.length > 120) return { kind: 'invalid', problem: 'titular' }
  const cardExpiry = parseCardExpiry(input.cardExpiry)
  if (cardExpiry === null) return { kind: 'invalid', problem: 'vencimiento' }
  if (bancoMal()) return { kind: 'invalid', problem: 'banco' }
  const data: PaymentMethodData = { kind, cardBrand, holderName: holderName === '' ? null : holderName, cardExpiry, bank: bank === '' ? null : bank, number: numero === '' ? null : numero }
  return { kind: 'ok', data }
}

/** Los medios de pago de un cliente, del más viejo al más nuevo. Del número, sólo los cuatro últimos. */
export const listPaymentMethods = async (sql: QueryExecutor, partyId: string): Promise<PaymentMethod[]> =>
  sql<PaymentMethod[]>`
    select m.id, m.kind, m.card_brand as "cardBrand", m.holder_name as "holderName",
      to_char(m.card_expiry, 'YYYY-MM-DD') as "cardExpiry", m.bank, m.number_last4 as "last4",
      coalesce(m.updated_at, m.created_at) as "updatedAt",
      authz.nombre_integrante(coalesce(m.updated_by_user_id, m.created_by_user_id)) as "updatedBy"
    from party_payment_method m
    where m.party_id = ${partyId}
    order by m.created_at, m.id`

/** El tipo y la marca de un medio de pago de ese cliente, para editarlo; `null` si no es suyo. */
export const getPaymentMethodKind = async (
  sql: QueryExecutor,
  partyId: string,
  id: string,
): Promise<{ readonly kind: PaymentMethodKind; readonly cardBrand: CardBrand | null } | null> => {
  const [fila] = await sql<{ kind: PaymentMethodKind; cardBrand: CardBrand | null }[]>`
    select kind, card_brand as "cardBrand" from party_payment_method where id = ${id} and party_id = ${partyId}`
  return fila ?? null
}

/** Si la parte existe y quien actúa la ve. */
export const partyIsVisible = async (sql: QueryExecutor, partyId: string): Promise<boolean> => {
  const [fila] = await sql<{ existe: boolean }[]>`select exists (select 1 from party where id = ${partyId}) as existe`
  return fila?.existe === true
}

/** Suma un medio de pago con su número ya cifrado. */
export const addPaymentMethod = async (
  sql: QueryExecutor,
  partyId: string,
  data: PaymentMethodData,
  last4: string,
  cipher: Uint8Array,
): Promise<string> => {
  const [fila] = await sql<{ id: string }[]>`
    insert into party_payment_method (party_id, kind, card_brand, holder_name, card_expiry, bank, number_last4, number_cipher, created_by_user_id)
    values (${partyId}, ${data.kind}, ${data.cardBrand}, ${data.holderName}, ${data.cardExpiry}, ${data.bank}, ${last4}, ${Buffer.from(cipher)}, authz.usuario())
    returning id`
  if (fila === undefined) throw new Error('el medio de pago no se guardó')
  return fila.id
}

/** Cambia los datos; con `numero`, también el número. `false` si el medio no es de ese cliente. */
export const updatePaymentMethod = async (
  sql: QueryExecutor,
  partyId: string,
  id: string,
  data: PaymentMethodData,
  numero: { readonly last4: string; readonly cipher: Uint8Array } | null,
): Promise<boolean> => {
  const filas =
    numero === null
      ? await sql`
          update party_payment_method
          set card_brand = ${data.cardBrand}, holder_name = ${data.holderName}, card_expiry = ${data.cardExpiry}, bank = ${data.bank},
            updated_by_user_id = authz.usuario(), updated_at = clock_timestamp()
          where id = ${id} and party_id = ${partyId} and kind = ${data.kind}
          returning id`
      : await sql`
          update party_payment_method
          set card_brand = ${data.cardBrand}, holder_name = ${data.holderName}, card_expiry = ${data.cardExpiry}, bank = ${data.bank},
            number_last4 = ${numero.last4}, number_cipher = ${Buffer.from(numero.cipher)},
            updated_by_user_id = authz.usuario(), updated_at = clock_timestamp()
          where id = ${id} and party_id = ${partyId} and kind = ${data.kind}
          returning id`
  return filas.length === 1
}

/**
 * El número cifrado de un medio de pago, para mostrarlo o copiarlo. Deja en la auditoría
 * quién lo pidió y cuándo. `null` si el medio no es de ese cliente.
 */
export const revealPaymentMethodNumber = async (sql: QueryExecutor, partyId: string, id: string): Promise<Uint8Array | null> => {
  const [fila] = await sql<{ cipher: Uint8Array }[]>`
    select number_cipher as cipher from party_payment_method where id = ${id} and party_id = ${partyId}`
  if (fila === undefined) return null
  await sql`
    insert into audit_event (actor_user_id, origin, action, object_type, object_id, outcome)
    values (authz.usuario(), 'app', 'payment_method.reveal', 'party_payment_method', ${id}, 'ok')`
  return fila.cipher
}

/** Borra el medio de pago para siempre. `false` si no era de ese cliente. */
export const deletePaymentMethod = async (sql: QueryExecutor, partyId: string, id: string): Promise<boolean> => {
  const filas = await sql`delete from party_payment_method where id = ${id} and party_id = ${partyId} returning id`
  if (filas.length !== 1) return false
  await sql`
    insert into audit_event (actor_user_id, origin, action, object_type, object_id, outcome)
    values (authz.usuario(), 'app', 'payment_method.delete', 'party_payment_method', ${id}, 'ok')`
  return true
}
