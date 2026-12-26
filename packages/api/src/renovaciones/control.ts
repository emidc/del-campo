// El control de la póliza renovada antes de enviarla (pedido de Emiliano, 26/12/2026): en qué
// cambió respecto de la anterior. Compara contra la anterior, no contra lo acordado, que no es
// un dato: lo sabe quien llevó la renovación. Por eso lo que no cambió también se muestra.

import type { CheckedPolicy } from '@del-campo/db'
import { policiesToCheck } from '@del-campo/db'

import { conDatos } from '../acceso/datos.ts'
import type { Conexion } from '../comunicacion/persistence/database.ts'
import { sql } from '../db.ts'
import { fechaCorta } from '../envios/plantillas.ts'
import { esUuid } from '../polizas/edicion.ts'
import type { Principal } from '../session/admission.ts'

export interface DatoControlado {
  /** Estable entre dos lecturas, para volver a encontrar lo que se tildó. */
  readonly clave: string
  readonly que: string
  /** El bien o la ubicación. */
  readonly detalle: string | null
  /** `null`: no figura en esa póliza. */
  readonly antes: string | null
  readonly ahora: string | null
  /** Por qué hay que revisarlo, en dos o tres palabras. */
  readonly aviso: string | null
  /** Dónde está en la póliza nueva o, si no figura, en la anterior. */
  readonly fuente: string | null
}

export interface Comparacion {
  /** Lo que puede perjudicar al cliente. */
  readonly revisar: readonly DatoControlado[]
  readonly otros: readonly DatoControlado[]
  readonly iguales: readonly DatoControlado[]
  /** De qué póliza no hay coberturas cargadas: sin las dos, no se comparan. */
  readonly sinCoberturas: 'ANTERIOR' | 'NUEVA' | 'LAS_DOS' | null
}

type Cobertura = CheckedPolicy['coverages'][number]
type Grupo = 'revisar' | 'otros' | 'iguales'

const normal = (t: string | null): string =>
  (t ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()

const NUMERO = /\d+(?:[.,]\d+)*/g

/** «5.000», «5000,50» y «5000.5» como número; el punto seguido de tres cifras separa miles. */
const aNumero = (t: string): number => {
  const sinMiles = /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t) ? t.replaceAll('.', '') : t
  return Number(sinMiles.replace(',', '.'))
}

const monto = (valor: string, moneda: string | null): string =>
  `${moneda === null || moneda === 'ARS' ? '$' : moneda} ${Number(valor).toLocaleString('es-AR', { maximumFractionDigits: 2 })}`

/** Si la franquicia subió o bajó, cuando los dos textos dicen lo mismo salvo un número; si no, `null`. */
export const cambioDeFranquicia = (antes: string, ahora: string): 'SUBE' | 'BAJA' | null => {
  const [a, b] = [antes.match(NUMERO), ahora.match(NUMERO)]
  if (a?.length !== 1 || b?.length !== 1 || normal(antes.replace(NUMERO, '#')) !== normal(ahora.replace(NUMERO, '#'))) return null
  const [x, y] = [aNumero(a[0]), aNumero(b[0])]
  return !Number.isFinite(x) || !Number.isFinite(y) || x === y ? null : y > x ? 'SUBE' : 'BAJA'
}

const mismoTexto = (a: string | null, b: string | null): boolean => normal(a) === normal(b)

const TIPO: Readonly<Record<Cobertura['kind'], string>> = { COBERTURA: '', SUBLIMITE: 'Sublímite: ', CONDICION: 'Condición: ', EXCLUSION: 'Exclusión: ' }
const NUEVA: Readonly<Record<Cobertura['kind'], string | null>> = { COBERTURA: null, SUBLIMITE: 'Sublímite nuevo', CONDICION: 'Condición nueva', EXCLUSION: 'Exclusión nueva' }

const nombreDe = (c: Cobertura): string => `${TIPO[c.kind]}${c.coverage.trim()}`
const lugarDe = (c: Cobertura): string | null => [c.asset, c.locationName].filter((x) => x !== null).join(' · ') || null
const fuenteDe = (c: Cobertura): string => `${c.sourceDocument}, ${c.sourceLocation}`
const limiteDe = (c: Cobertura): string | null =>
  c.limitAmount === null ? c.limitBasis : [monto(c.limitAmount, c.currency), c.limitBasis].filter((x) => x !== null).join(', ')
const resumenDe = (c: Cobertura): string =>
  [limiteDe(c), c.deductible === null ? null : `franquicia ${c.deductible}`, c.detail].filter((x) => x !== null).join(' · ') || 'Figura'

const diasEntre = (desde: string, hasta: string): number => Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000)

export const compararPolizas = (anterior: CheckedPolicy, nueva: CheckedPolicy): Comparacion => {
  const grupos: Record<Grupo, DatoControlado[]> = { revisar: [], otros: [], iguales: [] }
  const sumar = (grupo: Grupo, d: Omit<DatoControlado, 'detalle' | 'aviso' | 'fuente'> & Partial<DatoControlado>) => {
    grupos[grupo].push({ detalle: null, aviso: null, fuente: null, ...d })
  }

  // ── Coberturas ──
  const [a, b] = [anterior.coverages.length === 0, nueva.coverages.length === 0]
  const sinCoberturas = a && b ? 'LAS_DOS' : a ? 'ANTERIOR' : b ? 'NUEVA' : null

  const comparar = (clave: string, x: Cobertura, y: Cobertura) => {
    const base = { detalle: lugarDe(y), fuente: fuenteDe(y) }
    const antes = grupos.revisar.length + grupos.otros.length
    const [lx, ly] = [limiteDe(x), limiteDe(y)]
    if (!mismoTexto(lx, ly)) {
      const [nx, ny] = [x.limitAmount, y.limitAmount].map((n) => (n === null ? null : Number(n)))
      const aviso =
        nx !== null && ny !== null && x.currency !== y.currency
          ? 'Cambió la moneda'
          : !mismoTexto(x.limitBasis, y.limitBasis)
            ? 'Cambió la base'
            : nx !== null && nx !== undefined && ny !== null && ny !== undefined
              ? ny < nx
                ? 'Límite más bajo'
                : null
              : 'Cambió el límite'
      sumar(aviso === null ? 'otros' : 'revisar', { ...base, clave: `${clave}|limite`, que: `${nombreDe(y)}: límite`, antes: lx, ahora: ly, aviso })
    }
    if (!mismoTexto(x.deductible, y.deductible)) {
      const cambio = x.deductible === null ? 'SUBE' : y.deductible === null ? 'BAJA' : cambioDeFranquicia(x.deductible, y.deductible)
      const aviso = x.deductible === null ? 'Franquicia nueva' : cambio === 'SUBE' ? 'Franquicia más alta' : cambio === 'BAJA' ? null : 'Cambió la franquicia'
      sumar(aviso === null ? 'otros' : 'revisar', { ...base, clave: `${clave}|franquicia`, que: `${nombreDe(y)}: franquicia`, antes: x.deductible, ahora: y.deductible, aviso })
    }
    if (!mismoTexto(x.detail, y.detail)) sumar('otros', { ...base, clave: `${clave}|detalle`, que: `${nombreDe(y)}: detalle`, antes: x.detail, ahora: y.detail })
    if (grupos.revisar.length + grupos.otros.length === antes) sumar('iguales', { ...base, clave, que: nombreDe(y), antes: resumenDe(x), ahora: resumenDe(y) })
  }

  if (sinCoberturas === null) {
    const claveDe = (c: Cobertura): string => [c.kind, normal(c.coverage), normal(c.asset), c.locationId ?? ''].join('|')
    const agrupar = (lista: readonly Cobertura[]) => {
      const m = new Map<string, Cobertura[]>()
      for (const c of lista) m.set(claveDe(c), [...(m.get(claveDe(c)) ?? []), c])
      return m
    }
    const [deAntes, deAhora] = [agrupar(anterior.coverages), agrupar(nueva.coverages)]
    for (const clave of new Set([...deAntes.keys(), ...deAhora.keys()])) {
      const xs = [...(deAntes.get(clave) ?? [])]
      const ys = [...(deAhora.get(clave) ?? [])]
      // Con el mismo nombre repetido, primero se juntan las que dicen lo mismo.
      const pares: [Cobertura, Cobertura][] = []
      for (const x of [...xs]) {
        const y = ys.find((c) => normal(resumenDe(c)) === normal(resumenDe(x)))
        if (y === undefined) continue
        pares.push([x, y])
        xs.splice(xs.indexOf(x), 1)
        ys.splice(ys.indexOf(y), 1)
      }
      // Una sola de cada lado es la misma cobertura; con más, no se adivina cuál es cuál.
      const [x, y] = [xs[0], ys[0]]
      if (xs.length === 1 && ys.length === 1 && x !== undefined && y !== undefined) {
        pares.push([x, y])
        xs.length = 0
        ys.length = 0
      }
      pares.forEach(([p, q], i) => {
        comparar(`${clave}|${String(i)}`, p, q)
      })
      xs.forEach((c, i) => {
        const afecta = c.kind === 'COBERTURA' || c.kind === 'SUBLIMITE'
        sumar(afecta ? 'revisar' : 'otros', { clave: `${clave}|falta|${String(i)}`, que: nombreDe(c), detalle: lugarDe(c), antes: resumenDe(c), ahora: null, aviso: afecta ? 'No figura' : null, fuente: fuenteDe(c) })
      })
      ys.forEach((c, i) => {
        const aviso = NUEVA[c.kind]
        sumar(aviso === null ? 'otros' : 'revisar', { clave: `${clave}|nueva|${String(i)}`, que: nombreDe(c), detalle: lugarDe(c), antes: null, ahora: resumenDe(c), aviso, fuente: fuenteDe(c) })
      })
    }
  }

  // ── Datos de la póliza ──
  const hueco = diasEntre(anterior.termEndDate, nueva.termStartDate)
  const vigencia = (p: CheckedPolicy): string => `${fechaCorta(p.termStartDate)} a ${fechaCorta(p.termEndDate)}`
  sumar(hueco > 0 ? 'revisar' : 'otros', {
    clave: 'vigencia',
    que: 'Vigencia',
    antes: vigencia(anterior),
    ahora: vigencia(nueva),
    aviso: hueco > 0 ? `${String(hueco)} ${hueco === 1 ? 'día' : 'días'} sin cobertura` : null,
  })
  const monedas = [anterior.currency ?? 'ARS', nueva.currency ?? 'ARS']
  const otraMoneda = monedas[0] !== monedas[1]
  const dinero = (clave: string, que: string, x: string | null, y: string | null, menosEsPeor: boolean) => {
    if (x === null && y === null) return
    const [antes, ahora] = [x === null ? null : monto(x, anterior.currency), y === null ? null : monto(y, nueva.currency)]
    const igual = !otraMoneda && x !== null && y !== null && Number(x) === Number(y)
    const aviso = !menosEsPeor || igual ? null : y === null ? 'No figura' : otraMoneda ? 'Cambió la moneda' : x !== null && Number(y) < Number(x) ? 'Suma más baja' : null
    sumar(igual ? 'iguales' : aviso === null ? 'otros' : 'revisar', { clave, que, antes, ahora, aviso })
  }
  dinero('suma', 'Suma asegurada', anterior.sumInsured, nueva.sumInsured, true)
  dinero('prima', 'Prima', anterior.premium, nueva.premium, false)
  dinero('premio', 'Premio', anterior.totalPremium, nueva.totalPremium, false)
  for (const [clave, que, x, y] of [
    ['compania', 'Compañía', anterior.insurerName, nueva.insurerName],
    ['ramo', 'Riesgo', anterior.productReference, nueva.productReference],
    ['pago', 'Forma de pago', anterior.paymentMethod, nueva.paymentMethod],
  ] as const)
    if (x !== null || y !== null) sumar(mismoTexto(x, y) ? 'iguales' : 'otros', { clave, que, antes: x, ahora: y })

  return { ...grupos, sinCoberturas }
}

export interface ControlDePoliza {
  readonly anterior: { readonly id: string; readonly numero: string }
  /** `null` mientras la póliza nueva no esté cargada. */
  readonly nueva: { readonly id: string; readonly numero: string; readonly driveUrl: string | null; readonly comparacion: Comparacion } | null
}

export const controlDePolizaCon = async (conexion: Conexion, principal: Principal, gestionId: string): Promise<ControlDePoliza | null> => {
  if (!esUuid(gestionId)) return null
  const leidas = await conDatos(conexion, principal, (tx) => policiesToCheck(tx, gestionId))
  if (leidas === null) return null
  const { previous, next } = leidas
  return {
    anterior: { id: previous.id, numero: previous.number },
    nueva: next === null ? null : { id: next.id, numero: next.number, driveUrl: next.driveUrl, comparacion: compararPolizas(previous, next) },
  }
}

export const controlDePoliza = (principal: Principal, gestionId: string): Promise<ControlDePoliza | null> => controlDePolizaCon(sql(), principal, gestionId)

/** Lo tildado para reclamar, buscado de nuevo en la comparación. */
export const datosTildados = (c: Comparacion, claves: readonly string[]): { readonly dato: DatoControlado; readonly igual: boolean }[] => {
  const pedidas = new Set(claves)
  return [
    ...[...c.revisar, ...c.otros].map((dato) => ({ dato, igual: false })),
    ...c.iguales.map((dato) => ({ dato, igual: true })),
  ].filter(({ dato }) => pedidas.has(dato.clave))
}

/** El mail a la compañía con lo que hay que corregir. Lo acordado en algo que no cambió sólo lo sabe quien escribe. */
export const mailDeCorreccion = (
  nueva: Pick<CheckedPolicy, 'number' | 'insurerName' | 'productReference'>,
  clienteNombre: string | null,
  datos: ReturnType<typeof datosTildados>,
  cierre: readonly string[],
): { readonly asunto: string; readonly cuerpo: string } => {
  const linea = ({ dato, igual }: (typeof datos)[number], i: number): string => {
    const que = `${String(i + 1)}) ${dato.que}${dato.detalle === null ? '' : ` (${dato.detalle})`}`
    if (igual) return `${que}: dice ${dato.ahora ?? 'nada'}. Lo acordado es: [completar]`
    if (dato.ahora === null) return `${que}: no figura. La póliza anterior tenía: ${dato.antes ?? 'nada'}`
    return dato.antes === null ? `${que}: dice ${dato.ahora} y no estaba en la póliza anterior` : `${que}: dice ${dato.ahora}. La póliza anterior tenía: ${dato.antes}`
  }
  return {
    asunto: `CORRECCIÓN PÓLIZA ${nueva.number} ${(clienteNombre ?? '').toLocaleUpperCase('es')}`.trim().slice(0, 200),
    cuerpo: [
      'Buen día.',
      '',
      'Recibimos la póliza renovada y, al controlarla, encontramos datos que no coinciden con lo acordado:',
      '',
      `- Asegurado: ${clienteNombre ?? 'sin nombre'}`,
      `- Póliza: ${nueva.number}`,
      ...(nueva.productReference === null ? [] : [`- Ramo: ${nueva.productReference}`]),
      '',
      ...datos.map(linea),
      '',
      '¿Nos la envían corregida? Hasta entonces no se la mandamos al asegurado.',
      '',
      'Quedamos a la espera de tu respuesta. Desde ya, gracias.',
      '',
      'Saludos,',
      ...cierre,
    ].join('\n'),
  }
}

/** Cómo empieza en la historia un reclamo por la póliza; con eso la gestión sabe que ya se reclamó. */
export const RECLAMO_EN_LA_HISTORIA = 'Reclamo por la póliza nueva'

export const reclamoParaLaHistoria = (datos: ReturnType<typeof datosTildados>): string =>
  `${RECLAMO_EN_LA_HISTORIA}: ${datos.map(({ dato }) => dato.que).join('; ')}`.slice(0, 1000)
