// Comisiones de las compañías (0078): el control de cada mes, la historia y la importación.
// Por `conDatos`: como `broker_app`, a nombre de quien mira. La base deja pasar sólo a quien
// ve las comisiones (`authz.ve_comisiones`).

import type { Collection, Commission, CommissionAccount, CommissionAccountData, CommissionData, ImportedCollection } from '@del-campo/db'
import {
  addMonthlyInflation,
  deleteCommission,
  importCollections,
  listCollections,
  isDate,
  listCommissionAccounts,
  listCommissions,
  listImportedConcepts,
  listMonthlyCollections,
  listPriceIndex,
  mergeCommissionAccounts,
  saveCommission,
  saveCommissionAccount,
  seesCommissions,
} from '@del-campo/db'

import type { Conexion } from '../acceso/base.ts'
import type { Ejecutor } from '../acceso/datos.ts'
import { conDatos } from '../acceso/datos.ts'
import { sql } from '../db.ts'
import { esUuid, todayInMendoza } from '../polizas/edicion.ts'
import type { Principal } from '../session/admission.ts'
import type { ControlDeComisiones } from './estado.ts'
import { armarControl } from './estado.ts'
import type { HistoriaDeComisiones, TotalDelMes } from './historia.ts'
import { armarHistoria, totalDelMes } from './historia.ts'

export type ProblemaDeComision =
  | 'sin_acceso'
  | 'compania'
  | 'titular'
  | 'nota'
  | 'dia'
  | 'cuenta'
  | 'mes'
  | 'referencia'
  | 'fecha'
  | 'importe'
  | 'factura'
  | 'cobro'
  | 'vacia'
  | 'repetido'
  | 'cuenta_repetida'
  | 'union'
  | 'choque'
  | 'inexistente'
  | 'inflacion'
  | 'importacion'

export type ResultadoDeComision = 'guardado' | ProblemaDeComision

export const MENSAJE_DE_COMISION: Readonly<Record<ResultadoDeComision, string>> = {
  guardado: 'Guardado.',
  sin_acceso: 'Las comisiones las ven y las cargan sólo Jimena, Manuel y Emiliano.',
  compania: 'Escribí la compañía (hasta 100 caracteres).',
  titular: 'El titular va hasta 100 caracteres.',
  nota: 'La nota es demasiado larga.',
  dia: 'El día límite va de 1 a 31.',
  cuenta: 'Elegí la compañía.',
  mes: 'Elegí a qué mes corresponde.',
  referencia: 'El detalle va hasta 60 caracteres.',
  fecha: 'Alguna de las fechas no es válida.',
  importe: 'Alguno de los importes no es válido. Por ejemplo: 124.842,44',
  factura: 'El número de factura va hasta 40 caracteres.',
  cobro: 'El cobro necesita la fecha y el importe.',
  vacia: 'Cargá al menos la liquidación, la factura o el cobro.',
  repetido: 'Ya está cargado. Si es otra liquidación del mismo mes, distinguila en el detalle: por ejemplo, 2ª quincena.',
  cuenta_repetida: 'Ya hay una compañía con ese nombre y titular. Para juntarlas, marcá las dos en Compañías y tocá Unir.',
  union: 'Marcá al menos dos compañías.',
  choque: 'No se unieron: hay comisiones cargadas del mismo mes y con el mismo detalle. Distinguilas en el detalle y volvé a probar.',
  inexistente: 'Ya no está. Actualizá la página.',
  inflacion: 'La inflación va en por ciento, con hasta dos decimales. Por ejemplo: 1,5',
  importacion: 'Hay movimientos que no se pueden leer. Volvé a elegir el archivo.',
}

const unaLinea = (texto: string): string => texto.replace(/\s+/g, ' ').trim()
const oNulo = (texto: string): string | null => (texto === '' ? null : texto)

/** «1.234,56», «1234.56» o «-88,00» como texto decimal; `null` si no se entiende. */
export const leerImporte = (texto: string): string | null => {
  const t = texto.replace(/\s|\$|AR/g, '')
  const normal = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : /^-?\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t
  return /^-?\d{1,14}(\.\d{1,2})?$/.test(normal) ? normal : null
}

export interface DatosDeCuenta {
  readonly compania: string
  readonly titular: string
  readonly comoSeFactura: string
  readonly diaLimite: string
  readonly mensual: boolean
}

export const limpiarCuenta = (d: DatosDeCuenta): CommissionAccountData | ProblemaDeComision => {
  const [company, holder, nota, dia] = [unaLinea(d.compania), unaLinea(d.titular), d.comoSeFactura.trim(), d.diaLimite.trim()]
  if (company === '' || company.length > 100) return 'compania'
  if (holder.length > 100) return 'titular'
  if (nota.length > 300) return 'nota'
  if (dia !== '' && !(/^\d{1,2}$/.test(dia) && Number(dia) >= 1 && Number(dia) <= 31)) return 'dia'
  return { company, holder: oNulo(holder), billingNote: oNulo(nota), billByDay: dia === '' ? null : Number(dia), monthly: d.mensual }
}

export interface DatosDeComision {
  readonly cuenta: string
  /** `AAAA-MM`. */
  readonly mes: string
  readonly detalle: string
  readonly liquidada: string
  readonly importeLiquidado: string
  readonly llevaFactura: boolean
  readonly facturada: string
  readonly factura: string
  readonly cobrada: string
  readonly importeCobrado: string
  readonly nota: string
}

export const limpiarComision = (d: DatosDeComision): CommissionData | ProblemaDeComision => {
  if (!esUuid(d.cuenta)) return 'cuenta'
  if (!isDate(`${d.mes}-01`)) return 'mes'
  const [reference, factura, nota] = [unaLinea(d.detalle), unaLinea(d.factura), d.nota.trim()]
  if (reference.length > 60) return 'referencia'
  if (factura.length > 40) return 'factura'
  if (nota.length > 1000) return 'nota'
  const [settledOn, invoicedOn, collectedOn] = [d.liquidada.trim(), d.facturada.trim(), d.cobrada.trim()].map(oNulo) as [string | null, string | null, string | null]
  if ([settledOn, invoicedOn, collectedOn].some((f) => f !== null && !isDate(f))) return 'fecha'
  const [settledAmount, collectedAmount] = [d.importeLiquidado, d.importeCobrado].map((i) => (i.trim() === '' ? null : leerImporte(i))) as [string | null, string | null]
  if ((d.importeLiquidado.trim() !== '' && settledAmount === null) || (d.importeCobrado.trim() !== '' && collectedAmount === null)) return 'importe'
  if ((collectedOn === null) !== (collectedAmount === null)) return 'cobro'
  if (settledOn === null && settledAmount === null && invoicedOn === null && collectedOn === null) return 'vacia'
  return {
    accountId: d.cuenta,
    period: `${d.mes}-01`,
    reference: oNulo(reference),
    settledOn,
    settledAmount,
    invoiceNeeded: d.llevaFactura,
    invoicedOn,
    invoiceNumber: oNulo(factura),
    collectedOn,
    collectedAmount,
    note: oNulo(nota),
  }
}

/** Corre `accion` sólo si quien mira ve las comisiones; si no, responde `si_no`. */
const conComisiones = <T>(conexion: Conexion, principal: Principal, siNo: T, accion: (tx: Ejecutor) => Promise<T>): Promise<T> =>
  conDatos(conexion, principal, async (tx) => ((await seesCommissions(tx)) ? accion(tx) : siNo))

export const veComisionesCon = (conexion: Conexion, principal: Principal): Promise<boolean> => conDatos(conexion, principal, seesCommissions)

export interface ControlConCuentas extends ControlDeComisiones {
  readonly cuentas: readonly CommissionAccount[]
}

/** `null` si quien mira no ve las comisiones. */
export const controlDeComisionesCon = (conexion: Conexion, principal: Principal, mes: string, hoy: string = todayInMendoza()): Promise<ControlConCuentas | null> =>
  conComisiones<ControlConCuentas | null>(conexion, principal, null, async (tx) => {
    const cuentas = await listCommissionAccounts(tx)
    return { cuentas, ...armarControl(cuentas, await listCommissions(tx), mes, hoy) }
  })

/** Un cobro del mes, con su cuenta. `comision` viene sólo si se cargó en Broker OS, para abrirla. */
export interface CobroDelMes extends Collection {
  readonly cuenta: CommissionAccount
  readonly comision: Commission | null
}

export interface MesDeComisiones extends TotalDelMes {
  readonly cobros: readonly CobroDelMes[]
}

/** Lo que entró en un mes, importado o cargado. `null` si quien mira no ve las comisiones. */
export const mesDeComisionesCon = (conexion: Conexion, principal: Principal, mes: string, hoy: string = todayInMendoza()): Promise<MesDeComisiones | null> =>
  conComisiones<MesDeComisiones | null>(conexion, principal, null, async (tx) => {
    const cuentas = new Map((await listCommissionAccounts(tx)).map((c) => [c.id, c]))
    const cargadas = new Map((await listCommissions(tx)).map((c) => [c.id, c]))
    const cobros = (await listCollections(tx, mes)).flatMap((c): CobroDelMes[] => {
      const cuenta = cuentas.get(c.accountId)
      return cuenta === undefined ? [] : [{ ...c, cuenta, comision: cargadas.get(c.id) ?? null }]
    })
    return { cobros, ...totalDelMes(await listMonthlyCollections(tx), await listPriceIndex(tx), mes, hoy.slice(0, 7)) }
  })

export const historiaDeComisionesCon = (conexion: Conexion, principal: Principal, hoy: string = todayInMendoza()): Promise<HistoriaDeComisiones | null> =>
  conComisiones<HistoriaDeComisiones | null>(conexion, principal, null, async (tx) =>
    armarHistoria(await listMonthlyCollections(tx), await listPriceIndex(tx), hoy.slice(0, 7)),
  )

export const guardarCuentaCon = (conexion: Conexion, principal: Principal, id: string, datos: DatosDeCuenta): Promise<ResultadoDeComision> => {
  if (id !== '' && !esUuid(id)) return Promise.resolve('inexistente')
  const limpia = limpiarCuenta(datos)
  if (typeof limpia === 'string') return Promise.resolve(limpia)
  return conComisiones<ResultadoDeComision>(conexion, principal, 'sin_acceso', async (tx) => {
    const { result } = await saveCommissionAccount(tx, oNulo(id), limpia)
    return result === 'repetido' ? 'cuenta_repetida' : result
  })
}

export interface UnionDeCuentas {
  readonly cuentas: readonly string[]
  /** El nombre con el que queda la compañía. */
  readonly compania: string
  /** `undefined` conserva el titular de cada una; vacío las deja sin titular. */
  readonly titular?: string
}

class NoSeUnen extends Error {
  readonly problema: ProblemaDeComision
  constructor(problema: ProblemaDeComision) {
    super(problema)
    this.problema = problema
  }
}

/** Une compañías repetidas, todas o ninguna. Si conservan el titular, queda una por titular. */
export const unirCuentasCon = async (conexion: Conexion, principal: Principal, u: UnionDeCuentas): Promise<ResultadoDeComision> => {
  const ids = [...new Set(u.cuentas)]
  if (ids.length < 2) return 'union'
  if (!ids.every(esUuid)) return 'inexistente'
  const limpia = limpiarCuenta({ compania: u.compania, titular: u.titular ?? '', comoSeFactura: '', diaLimite: '', mensual: false })
  if (typeof limpia === 'string') return limpia
  try {
    return await conComisiones<ResultadoDeComision>(conexion, principal, 'sin_acceso', async (tx) => {
      const elegidas = (await listCommissionAccounts(tx)).filter((c) => ids.includes(c.id))
      if (elegidas.length !== ids.length) return 'inexistente'
      const porTitular = new Map<string, { holder: string | null; ids: string[] }>()
      for (const c of elegidas) {
        const holder = u.titular === undefined ? c.holder : limpia.holder
        const grupo = porTitular.get((holder ?? '').toLowerCase()) ?? { holder, ids: [] }
        grupo.ids.push(c.id)
        porTitular.set((holder ?? '').toLowerCase(), grupo)
      }
      for (const g of porTitular.values()) {
        const r = await mergeCommissionAccounts(tx, g.ids, limpia.company, g.holder)
        if (r !== 'guardado') throw new NoSeUnen(r === 'repetido' ? 'choque' : r)
      }
      return 'guardado'
    })
  } catch (error) {
    if (error instanceof NoSeUnen) return error.problema
    throw error
  }
}

/** Sin `id`, suma una comisión; con `id`, cambia ésa. */
export const guardarComisionCon = (conexion: Conexion, principal: Principal, id: string, datos: DatosDeComision): Promise<ResultadoDeComision> => {
  if (id !== '' && !esUuid(id)) return Promise.resolve('inexistente')
  const limpia = limpiarComision(datos)
  if (typeof limpia === 'string') return Promise.resolve(limpia)
  return conComisiones<ResultadoDeComision>(conexion, principal, 'sin_acceso', (tx) => saveCommission(tx, oNulo(id), limpia, 'MANUAL'))
}

export const eliminarComisionCon = (conexion: Conexion, principal: Principal, id: string): Promise<ResultadoDeComision> =>
  esUuid(id)
    ? conComisiones<ResultadoDeComision>(conexion, principal, 'sin_acceso', async (tx) => ((await deleteCommission(tx, id)) ? 'guardado' : 'inexistente'))
    : Promise.resolve('inexistente')

/** La inflación del mes que sigue al último cargado, o la corrección del último. */
export const cargarInflacionCon = (conexion: Conexion, principal: Principal, mes: string, porciento: string): Promise<ResultadoDeComision> => {
  const valor = leerImporte(porciento.replace('%', ''))
  if (!isDate(`${mes}-01`) || valor === null || Number(valor) <= -50 || Number(valor) >= 100) return Promise.resolve('inflacion')
  return conComisiones<ResultadoDeComision>(conexion, principal, 'sin_acceso', async (tx) => ((await addMonthlyInflation(tx, mes, Number(valor))) ? 'guardado' : 'repetido'))
}

// ── ContaMoney ─────────────────────────────────────────────────────────────────────────────

/** Un cobro leído de ContaMoney, ya con la compañía y el titular que confirmó quien importa. */
export interface CobroParaImportar {
  /** Distingue el movimiento: fecha, concepto, importe y número de repetición. */
  readonly clave: string
  readonly fecha: string
  readonly concepto: string
  readonly importe: string
  readonly compania: string
  readonly titular: string
}

export const TOPE_DE_IMPORTACION = 20_000

export interface CuentaDeConcepto {
  readonly concepto: string
  readonly compania: string
  readonly titular: string
}

/** Las cuentas ya cargadas y a cuál fue cada concepto importado antes. `null` si no las ve. */
export const conceptosImportadosCon = (conexion: Conexion, principal: Principal): Promise<readonly CuentaDeConcepto[] | null> =>
  conComisiones<readonly CuentaDeConcepto[] | null>(conexion, principal, null, async (tx) => {
    const cuentas = new Map((await listCommissionAccounts(tx)).map((c) => [c.id, c]))
    return (await listImportedConcepts(tx)).flatMap(({ concept, accountId }) => {
      const c = cuentas.get(accountId)
      return c === undefined ? [] : [{ concepto: concept, compania: c.company, titular: c.holder ?? '' }]
    })
  })

export type ResultadoDeImportacion = { readonly ok: true; readonly nuevos: number; readonly salteados: number } | { readonly ok: false; readonly problema: ProblemaDeComision }

/**
 * Todo o nada. Las cuentas que faltan se crean; quedan como mensuales las que cobraron en al
 * menos cuatro de los últimos seis meses del archivo, y Jimena lo corrige si hace falta.
 */
export const importarCobrosCon = (conexion: Conexion, principal: Principal, cobros: readonly CobroParaImportar[]): Promise<ResultadoDeImportacion> => {
  const no = (problema: ProblemaDeComision): ResultadoDeImportacion => ({ ok: false, problema })
  if (cobros.length === 0 || cobros.length > TOPE_DE_IMPORTACION) return Promise.resolve(no('importacion'))
  const claveDeCuenta = (c: { compania: string; titular: string }): string => JSON.stringify([unaLinea(c.compania).toLowerCase(), unaLinea(c.titular).toLowerCase()])
  const valido = (c: CobroParaImportar): boolean =>
    isDate(c.fecha) &&
    /^-?\d{1,14}\.\d{2}$/.test(c.importe) &&
    c.clave !== '' &&
    c.clave.length <= 300 &&
    c.concepto !== '' &&
    c.concepto.length <= 200
  if (!cobros.every(valido)) return Promise.resolve(no('importacion'))

  const meses = [...new Set(cobros.map((c) => c.fecha.slice(0, 7)))].sort().slice(-6)
  const grupos = new Map<string, { datos: CommissionAccountData; meses: Set<string> }>()
  for (const c of cobros) {
    const clave = claveDeCuenta(c)
    const grupo = grupos.get(clave)
    const mes = c.fecha.slice(0, 7)
    if (grupo !== undefined) {
      grupo.meses.add(mes)
      continue
    }
    const datos = limpiarCuenta({ compania: c.compania, titular: c.titular, comoSeFactura: '', diaLimite: '', mensual: false })
    if (typeof datos === 'string') return Promise.resolve(no(datos))
    grupos.set(clave, { datos, meses: new Set([mes]) })
  }

  return conComisiones<ResultadoDeImportacion>(conexion, principal, no('sin_acceso'), async (tx) => {
    const ids = new Map<string, string>()
    for (const [clave, g] of grupos) {
      const { id } = await saveCommissionAccount(tx, null, { ...g.datos, monthly: meses.filter((m) => g.meses.has(m)).length >= 4 })
      if (id === null) throw new Error('la cuenta de comisiones no se pudo guardar')
      ids.set(clave, id)
    }
    const filas = cobros.map((c): ImportedCollection => ({
      accountId: ids.get(claveDeCuenta(c)) ?? '',
      key: c.clave,
      concept: c.concepto,
      date: c.fecha,
      amount: c.importe,
    }))
    const nuevos = await importCollections(tx, filas)
    return { ok: true, nuevos, salteados: cobros.length - nuevos }
  })
}

// ── Con la conexión de la app ──────────────────────────────────────────────────────────────

export const veComisiones = (principal: Principal): Promise<boolean> => veComisionesCon(sql(), principal)
export const controlDeComisiones = (principal: Principal, mes: string): Promise<ControlConCuentas | null> => controlDeComisionesCon(sql(), principal, mes)
export const historiaDeComisiones = (principal: Principal): Promise<HistoriaDeComisiones | null> => historiaDeComisionesCon(sql(), principal)
export const mesDeComisiones = (principal: Principal, mes: string): Promise<MesDeComisiones | null> => mesDeComisionesCon(sql(), principal, mes)
export const unirCuentas = (principal: Principal, u: UnionDeCuentas): Promise<ResultadoDeComision> => unirCuentasCon(sql(), principal, u)
export const guardarCuenta = (principal: Principal, id: string, datos: DatosDeCuenta): Promise<ResultadoDeComision> => guardarCuentaCon(sql(), principal, id, datos)
export const guardarComision = (principal: Principal, id: string, datos: DatosDeComision): Promise<ResultadoDeComision> => guardarComisionCon(sql(), principal, id, datos)
export const eliminarComision = (principal: Principal, id: string): Promise<ResultadoDeComision> => eliminarComisionCon(sql(), principal, id)
export const cargarInflacion = (principal: Principal, mes: string, porciento: string): Promise<ResultadoDeComision> => cargarInflacionCon(sql(), principal, mes, porciento)
export const conceptosImportados = (principal: Principal): Promise<readonly CuentaDeConcepto[] | null> => conceptosImportadosCon(sql(), principal)
export const importarCobros = (principal: Principal, cobros: readonly CobroParaImportar[]): Promise<ResultadoDeImportacion> => importarCobrosCon(sql(), principal, cobros)
