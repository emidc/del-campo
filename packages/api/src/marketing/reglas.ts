// Vista Marketing, primera versión (especificación de Emiliano, 21/12/2026). Las reglas que
// arman cada pestaña a partir de la cartera (`marketingSnapshot`): puras, para probarlas
// contra casos chicos. Nada masivo: cada fila es una acción con su motivo, y una persona
// decide si la hace. No hay ranking ni puntaje de clientes.

import type {
  MarketingClient,
  MarketingOpportunity,
  MarketingPolicy,
  MarketingSnapshot,
  OpportunityKind,
  OpportunityStatus,
  RenewalPremium,
} from '@del-campo/db'
import { normalizarTelefono } from '@del-campo/db'

import { esDireccion } from '../correo/redactar.ts'

// ── Fechas ──────────────────────────────────────────────────────────────────

const DIA = 86_400_000

const aFecha = (iso: string): Date => new Date(`${iso.slice(0, 10)}T12:00:00Z`)

export const sumarDias = (iso: string, dias: number): string => {
  const d = aFecha(iso)
  d.setUTCDate(d.getUTCDate() + dias)
  return d.toISOString().slice(0, 10)
}

const diasEntre = (desde: string, hasta: string): number => Math.round((aFecha(hasta).getTime() - aFecha(desde).getTime()) / DIA)

/** Un instante como día de Mendoza. */
const diaDe = (instante: Date): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Mendoza', year: 'numeric', month: '2-digit', day: '2-digit' }).format(instante)

const esBisiesto = (anio: number): boolean => (anio % 4 === 0 && anio % 100 !== 0) || anio % 400 === 0

/**
 * Los días de cumpleaños que muestra la lista: desde el último día hábil hasta mañana. El
 * lunes suma el sábado y el domingo, que nadie vio.
 */
export const ventanaDeCumpleanos = (hoy: string): { readonly desde: string; readonly hasta: string } => {
  const lunes = aFecha(hoy).getUTCDay() === 1
  return { desde: sumarDias(hoy, lunes ? -2 : -1), hasta: sumarDias(hoy, 1) }
}

/** El día de la ventana en que cumple años, o `null`. Quien nació un 29 de febrero, en un año común, el 28. */
export const cumpleEnVentana = (nacimiento: string, desde: string, hasta: string): string | null => {
  const mesDia = nacimiento.slice(5, 10)
  for (let dia = desde; dia <= hasta; dia = sumarDias(dia, 1)) {
    const anio = Number(dia.slice(0, 4))
    const buscado = mesDia === '02-29' && !esBisiesto(anio) ? '02-28' : mesDia
    if (dia.slice(5, 10) === buscado) return dia
  }
  return null
}

// ── Ramos ───────────────────────────────────────────────────────────────────

/** Sin tildes, mayúsculas ni espacios de más: «Combinado Familiar» = «combinado familiar». */
export const claveDeRiesgo = (riesgo: string | null): string =>
  (riesgo ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()

/** Un riesgo de automotor: auto, moto, camión, utilitario. */
export const esAutomotor = (riesgo: string | null): boolean => /automotor|\bautos?\b|\bmotos?\b|camion|utilitario|pick ?up/.test(claveDeRiesgo(riesgo))

/** Un riesgo de la vivienda: Hogar, Combinado familiar o Incendio de la vivienda. */
export const esHogar = (riesgo: string | null): boolean =>
  /hogar|combinado familiar|integral familiar|incendio.*vivienda|vivienda.*incendio/.test(claveDeRiesgo(riesgo))

/**
 * Responsabilidad civil general de una empresa. La RC automotor de una flota no cuenta, ni la
 * patronal, la profesional o la de directores, que cubren otra cosa.
 */
export const esRcGeneral = (riesgo: string | null): boolean => {
  const r = claveDeRiesgo(riesgo)
  if (!/responsabilidad civil|\br\.? ?c\.?\b/.test(r)) return false
  return !/automotor|\bautos?\b|flota|vehiculo|patronal|profesional|mala praxis|directores|d ?& ?o/.test(r)
}

// ── Momentos ────────────────────────────────────────────────────────────────

export interface Cumpleanos {
  readonly partyId: string
  readonly nombre: string
  /** El día de la ventana en que cumple. */
  readonly dia: string
  readonly edad: number
  /** Una póliza vigente suya, para el modal de envío. */
  readonly polizaId: string
  readonly responsable: string | null
  readonly conMail: boolean
  readonly conCelular: boolean
}

export interface Aniversario {
  readonly partyId: string
  readonly nombre: string
  /** El día de la ventana en que cumple años como cliente. */
  readonly dia: string
  readonly anios: number
  /** Desde cuándo es cliente: el inicio de su primera póliza. */
  readonly desde: string
  /** Una póliza vigente suya, para el modal de envío. */
  readonly polizaId: string
  readonly responsable: string | null
  readonly conMail: boolean
  readonly conCelular: boolean
}

export interface Bienvenida {
  readonly partyId: string
  readonly nombre: string
  /** La primera póliza, para el modal de envío. */
  readonly polizaId: string
  readonly poliza: string
  readonly riesgo: string | null
  readonly compania: string
  /** Cuándo se cargó la primera póliza. */
  readonly desde: string
  readonly responsable: string | null
  readonly permiso: boolean | null
  readonly conMail: boolean
  readonly conCelular: boolean
}

/** Días después de la primera póliza en que todavía se da la bienvenida. */
export const DIAS_DE_BIENVENIDA = 14
/** Un saludo de cumpleaños o aniversario de este año: el de hace un año ya no cuenta. */
const DIAS_DE_UN_SALUDO = 30

const tieneMail = (c: MarketingClient): boolean => c.emails.some((m) => esDireccion(m.trim().toLowerCase()))
const tieneCelular = (c: MarketingClient): boolean => c.phones.some((t) => normalizarTelefono(t, true).kind === 'ok')

const porCliente = (polizas: readonly MarketingPolicy[]): Map<string, MarketingPolicy[]> => {
  const mapa = new Map<string, MarketingPolicy[]>()
  for (const p of polizas) mapa.set(p.partyId, [...(mapa.get(p.partyId) ?? []), p])
  return mapa
}

export const cumpleanos = (datos: MarketingSnapshot, hoy: string): Cumpleanos[] => {
  const { desde, hasta } = ventanaDeCumpleanos(hoy)
  const vigentes = porCliente(datos.policies)
  const lista: Cumpleanos[] = []
  for (const c of datos.clients) {
    const poliza = vigentes.get(c.partyId)?.[0]
    if (c.kind !== 'PERSON' || c.birthDate === null || c.doNotContact || poliza === undefined) continue
    if (c.lastBirthday !== null && diasEntre(diaDe(c.lastBirthday), hoy) < DIAS_DE_UN_SALUDO) continue
    const dia = cumpleEnVentana(c.birthDate, desde, hasta)
    if (dia === null) continue
    lista.push({
      partyId: c.partyId,
      nombre: c.name,
      dia,
      edad: Number(dia.slice(0, 4)) - Number(c.birthDate.slice(0, 4)),
      polizaId: poliza.policyId,
      responsable: c.responsible,
      conMail: tieneMail(c),
      conCelular: tieneCelular(c),
    })
  }
  return lista.sort((a, b) => a.dia.localeCompare(b.dia) || a.nombre.localeCompare(b.nombre, 'es'))
}

/**
 * Los años como cliente que se cumplen cerca de `hoy` (la ventana de cumpleaños): cuenta
 * redondeando, así el saludo de mañana ya dice el año que cumple.
 */
export const aniosComoCliente = (desde: string, hoy: string): number => Math.round(diasEntre(desde, hoy) / 365.2425)

/**
 * Quien cumple años como cliente en la ventana de cumpleaños, contado desde el inicio de su
 * primera póliza. Con una póliza vigente y al menos un año.
 */
export const aniversarios = (datos: MarketingSnapshot, hoy: string): Aniversario[] => {
  const { desde, hasta } = ventanaDeCumpleanos(hoy)
  const vigentes = porCliente(datos.policies)
  const lista: Aniversario[] = []
  for (const c of datos.clients) {
    const poliza = vigentes.get(c.partyId)?.[0]
    if (c.clientSince === null || c.doNotContact || poliza === undefined) continue
    if (c.lastAnniversary !== null && diasEntre(diaDe(c.lastAnniversary), hoy) < DIAS_DE_UN_SALUDO) continue
    const dia = cumpleEnVentana(c.clientSince, desde, hasta)
    if (dia === null) continue
    const anios = Number(dia.slice(0, 4)) - Number(c.clientSince.slice(0, 4))
    if (anios < 1) continue
    lista.push({
      partyId: c.partyId,
      nombre: c.name,
      dia,
      anios,
      desde: c.clientSince,
      polizaId: poliza.policyId,
      responsable: c.responsible,
      conMail: tieneMail(c),
      conCelular: tieneCelular(c),
    })
  }
  return lista.sort((a, b) => a.dia.localeCompare(b.dia) || b.anios - a.anios || a.nombre.localeCompare(b.nombre, 'es'))
}

/**
 * Clientes nuevos: su primera póliza se cargó hace 14 días o menos, ninguna renueva a otra
 * (no es un cliente de antes) y todavía no recibieron la bienvenida.
 */
export const bienvenidas = (datos: MarketingSnapshot, hoy: string): Bienvenida[] => {
  const vigentes = porCliente(datos.policies)
  const lista: Bienvenida[] = []
  for (const c of datos.clients) {
    if (c.firstPolicyAt === null || c.hasRenewal || c.welcomedAt !== null || c.doNotContact) continue
    const desde = diaDe(c.firstPolicyAt)
    if (diasEntre(desde, hoy) > DIAS_DE_BIENVENIDA) continue
    // La primera que se cargó, la que motiva la bienvenida.
    const poliza = [...(vigentes.get(c.partyId) ?? [])].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0]
    if (poliza === undefined) continue
    lista.push({
      partyId: c.partyId,
      nombre: c.name,
      polizaId: poliza.policyId,
      poliza: poliza.policyNumber,
      riesgo: poliza.productReference,
      compania: poliza.insurerName,
      desde,
      responsable: c.responsible,
      permiso: c.consent,
      conMail: tieneMail(c),
      conCelular: tieneCelular(c),
    })
  }
  return lista.sort((a, b) => a.desde.localeCompare(b.desde) || a.nombre.localeCompare(b.nombre, 'es'))
}

// ── En riesgo ───────────────────────────────────────────────────────────────

export type Senal = 'PERDIDA' | 'AUMENTO' | 'SINIESTRO'

export interface EnRiesgo {
  readonly partyId: string
  readonly nombre: string
  readonly senal: Senal
  readonly detalle: string
  /** Cuándo pasó: la baja, el inicio de la renovación o la apertura del siniestro. */
  readonly fecha: string
  /** Adónde ir: la póliza o el siniestro. */
  readonly href: string
  readonly responsable: string | null
  /** El primer teléfono del cliente, para llamarlo. */
  readonly telefono: string | null
}

/** Días que un siniestro puede seguir abierto antes de pasar a «Siniestro demorado». */
export const DIAS_DE_SINIESTRO = 60

/** El premio de un año, para comparar pólizas de distinta duración. `null` sin premio o sin días. */
export const anualizado = (premio: string | null, dias: number): number | null => {
  const n = premio === null ? Number.NaN : Number(premio)
  return Number.isFinite(n) && n > 0 && dias > 0 ? (n / dias) * 365 : null
}

/** Los dos premios de una renovación, con los días de vigencia de cada uno. */
export type PremiosDeRenovacion = Pick<RenewalPremium, 'premium' | 'termDays' | 'currency' | 'previousPremium' | 'previousTermDays' | 'previousCurrency'>

/** Hasta estos días, la vigencia cuenta como semestral. */
const DIAS_DE_SEMESTRE = 190

export const esSemestral = (dias: number): boolean => dias <= DIAS_DE_SEMESTRE

/** El límite de las semestrales: 25 % cuando el anual es 40 % (Emiliano, 25/12/2026), y en esa proporción si el anual cambia. */
export const umbralSemestral = (anual: number): number => Math.max(1, Math.round((anual * 25) / 40))

/** Desde qué aumento es fuerte. Lo decide la vigencia anterior: es el tiempo que pasó entre un precio y el otro. */
export const umbralDeAumento = (anual: number, diasAnteriores: number): number => (esSemestral(diasAnteriores) ? umbralSemestral(anual) : anual)

/** Dos vigencias que duran lo mismo, salvo los días que cambian de un mes a otro. */
export const mismaVigencia = (a: number, b: number): boolean => Math.abs(a - b) <= 5

/** El aumento de la renovación, en por ciento, o `null` si no se puede comparar. */
export const aumento = (r: PremiosDeRenovacion): number | null => {
  if ((r.currency ?? 'ARS') !== (r.previousCurrency ?? 'ARS')) return null
  // Un semestre tiene de 181 a 184 días: con la misma vigencia se comparan los precios tal cual.
  const dias = mismaVigencia(r.termDays, r.previousTermDays) ? r.previousTermDays : r.termDays
  const nuevo = anualizado(r.premium, dias)
  const viejo = anualizado(r.previousPremium, r.previousTermDays)
  // Redondeado: sin esto, 25 % exacto da 24,9999… y no llega al límite.
  return nuevo === null || viejo === null ? null : Math.round((nuevo / viejo - 1) * 10_000) / 100
}

const POR_CIENTO = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 })

export const enRiesgo = (datos: MarketingSnapshot, hoy: string): EnRiesgo[] => {
  const clientes = new Map(datos.clients.map((c) => [c.partyId, c]))
  const vigentes = porCliente(datos.policies)
  const fila = (partyId: string, resto: Omit<EnRiesgo, 'partyId' | 'nombre' | 'responsable' | 'telefono'>): EnRiesgo => ({
    partyId,
    nombre: clientes.get(partyId)?.name ?? 'sin nombre',
    responsable: clientes.get(partyId)?.responsible ?? null,
    telefono: clientes.get(partyId)?.phones[0] ?? null,
    ...resto,
  })
  const lista: EnRiesgo[] = []

  for (const p of datos.lost) {
    // Con otra póliza vigente del mismo ramo, la reemplazó: no se perdió.
    const reemplazo = (vigentes.get(p.partyId) ?? []).some((v) => v.policyId !== p.policyId && claveDeRiesgo(v.productReference) === claveDeRiesgo(p.productReference))
    if (reemplazo) continue
    lista.push(
      fila(p.partyId, {
        senal: 'PERDIDA',
        detalle: `${p.reason === 'ANULADA' ? 'Anulada' : 'Vencida sin renovar'}: ${p.productReference ?? 'póliza'} ${p.policyNumber} · ${p.insurerName}`,
        fecha: p.lostOn,
        href: `/poliza/${p.policyId}`,
      }),
    )
  }

  for (const r of datos.renewals) {
    const pct = aumento(r)
    if (pct === null || pct < umbralDeAumento(datos.strongIncreasePct, r.previousTermDays)) continue
    lista.push(
      fila(r.partyId, {
        senal: 'AUMENTO',
        detalle: `Aumento de ${POR_CIENTO.format(pct)} %, vigencia ${esSemestral(r.previousTermDays) ? 'semestral' : 'anual'}: ${r.productReference ?? 'póliza'} ${r.policyNumber} · ${r.insurerName}`,
        fecha: r.termStartDate,
        href: `/poliza/${r.policyId}`,
      }),
    )
  }

  for (const s of datos.claims) {
    const dias = diasEntre(s.openedOn, hoy)
    if (dias <= DIAS_DE_SINIESTRO) continue
    lista.push(fila(s.partyId, { senal: 'SINIESTRO', detalle: `Abierto hace ${String(dias)} días: ${s.title}`, fecha: s.openedOn, href: `/siniestros/${s.caseId}` }))
  }

  return lista.sort((a, b) => b.fecha.localeCompare(a.fecha) || a.nombre.localeCompare(b.nombre, 'es'))
}

// ── Oportunidades ───────────────────────────────────────────────────────────

export type EstadoDeOportunidad = 'NUEVA' | OpportunityStatus

export interface Oportunidad {
  readonly partyId: string
  readonly nombre: string
  readonly tipo: OpportunityKind
  readonly itemId: string | null
  readonly motivo: string
  readonly responsable: string | null
  /** El próximo vencimiento del cliente: el momento para ofrecerlo en esa conversación. */
  readonly vencimiento: { readonly fecha: string; readonly poliza: string; readonly riesgo: string | null } | null
  readonly estado: EstadoDeOportunidad
  readonly actualizada: { readonly en: Date; readonly por: string | null } | null
  readonly permiso: boolean | null
  /** Si al cliente ya se le ofreció algo en los últimos 60 días: hasta cuándo esperar. */
  readonly esperarHasta: string | null
  /** Sus pólizas vigentes, para vincular la ganada. */
  readonly polizas: readonly { readonly id: string; readonly numero: string; readonly riesgo: string | null }[]
}

/** Días entre dos ofertas al mismo cliente, sumando todos los canales. */
export const DIAS_ENTRE_OFERTAS = 60
/** Una oportunidad descartada no vuelve a aparecer en este tiempo. */
export const DIAS_DE_DESCARTE = 365
/** Días desde que se propuso la transferencia hasta que es una oportunidad. */
export const DIAS_SIN_TRANSFERIR = 30

export const NOMBRES_DE_OPORTUNIDAD: Readonly<Record<OpportunityKind, string>> = {
  RIESGO_SIN_TRANSFERIR: 'Riesgo sin transferir',
  EMPRESA_SIN_RC: 'Empresa sin RC general',
  AUTO_SIN_HOGAR: 'Auto sin hogar',
}

const claveDeOportunidad = (partyId: string, tipo: OpportunityKind, itemId: string | null): string => `${partyId}|${tipo}|${itemId ?? ''}`

/**
 * Las oportunidades de cartera, con su seguimiento. Se dejan afuera los clientes en riesgo,
 * con un siniestro abierto o marcados «no contactar»: a ellos no se les ofrece nada.
 */
export const oportunidades = (datos: MarketingSnapshot, hoy: string, riesgo: readonly EnRiesgo[] = enRiesgo(datos, hoy)): Oportunidad[] => {
  const clientes = new Map(datos.clients.map((c) => [c.partyId, c]))
  const vigentes = porCliente(datos.policies)
  const fuera = new Set([...riesgo.map((r) => r.partyId), ...datos.claims.map((s) => s.partyId)])
  const seguimiento = new Map(datos.opportunities.map((o) => [claveDeOportunidad(o.partyId, o.kind, o.riskItemId), o]))
  const ultimaOferta = new Map<string, Date>()
  for (const o of datos.opportunities) {
    if (o.offeredAt === null) continue
    const antes = ultimaOferta.get(o.partyId)
    if (antes === undefined || o.offeredAt > antes) ultimaOferta.set(o.partyId, o.offeredAt)
  }

  const detectadas: { partyId: string; tipo: OpportunityKind; itemId: string | null; motivo: string }[] = []
  for (const [partyId, polizas] of vigentes) {
    const c = clientes.get(partyId)
    if (c === undefined) continue
    if (c.kind === 'ORGANIZATION' && !polizas.some((p) => esRcGeneral(p.productReference)))
      detectadas.push({ partyId, tipo: 'EMPRESA_SIN_RC', itemId: null, motivo: `Tiene ${String(polizas.length)} ${polizas.length === 1 ? 'póliza vigente' : 'pólizas vigentes'} y ninguna de RC general.` })
    const autos = polizas.filter((p) => esAutomotor(p.productReference))
    if (c.kind === 'PERSON' && autos.length > 0 && !polizas.some((p) => esHogar(p.productReference)))
      detectadas.push({ partyId, tipo: 'AUTO_SIN_HOGAR', itemId: null, motivo: `Asegura ${autos.length === 1 ? 'un automotor' : `${String(autos.length)} automotores`} con nosotros y no su vivienda.` })
  }
  for (const i of datos.untransferred) {
    if (diasEntre(diaDe(i.createdAt), hoy) <= DIAS_SIN_TRANSFERIR) continue
    const que = [i.coverage, i.risks].filter((t): t is string => t !== null).join(' · ')
    detectadas.push({ partyId: i.partyId, tipo: 'RIESGO_SIN_TRANSFERIR', itemId: i.itemId, motivo: `${i.code}${que === '' ? '' : `: ${que}`}. Propuesto el ${diaDe(i.createdAt).split('-').reverse().join('/')} y sin póliza.` })
  }

  const lista: Oportunidad[] = []
  for (const d of detectadas) {
    const c = clientes.get(d.partyId)
    if (c === undefined || c.doNotContact || fuera.has(d.partyId)) continue
    const s: MarketingOpportunity | undefined = seguimiento.get(claveDeOportunidad(d.partyId, d.tipo, d.itemId))
    if (s?.status === 'GANADA') continue
    const descartadaVieja = s?.status === 'DESCARTADA' && diasEntre(diaDe(s.updatedAt), hoy) > DIAS_DE_DESCARTE
    if (s?.status === 'DESCARTADA' && !descartadaVieja) continue
    const polizas = vigentes.get(d.partyId) ?? []
    const proxima = polizas[0]
    const oferta = ultimaOferta.get(d.partyId)
    const esperarHasta = oferta === undefined ? null : sumarDias(diaDe(oferta), DIAS_ENTRE_OFERTAS)
    lista.push({
      partyId: d.partyId,
      nombre: c.name,
      tipo: d.tipo,
      itemId: d.itemId,
      motivo: d.motivo,
      responsable: c.responsible,
      vencimiento: proxima === undefined ? null : { fecha: proxima.termEndDate, poliza: proxima.policyNumber, riesgo: proxima.productReference },
      estado: s === undefined || descartadaVieja ? 'NUEVA' : s.status,
      actualizada: s === undefined || descartadaVieja ? null : { en: s.updatedAt, por: s.updatedBy },
      permiso: c.consent,
      esperarHasta: esperarHasta !== null && esperarHasta > hoy ? esperarHasta : null,
      polizas: polizas.map((p) => ({ id: p.policyId, numero: p.policyNumber, riesgo: p.productReference })),
    })
  }
  return lista.sort(
    (a, b) => (a.vencimiento?.fecha ?? '9999-12-31').localeCompare(b.vencimiento?.fecha ?? '9999-12-31') || a.nombre.localeCompare(b.nombre, 'es'),
  )
}

// ── Resultados ──────────────────────────────────────────────────────────────

export interface Tasa {
  readonly nombre: string
  readonly de: number
  readonly sobre: number
}

export interface Resultados {
  readonly renovacionPorRamo: readonly Tasa[]
  readonly renovacionPorCompania: readonly Tasa[]
  readonly retencion: Tasa
  readonly clientesActivos: number
  readonly polizasActivas: number
  readonly conUnaSola: number
  /** `aceptan`: dijeron que sí a las ofertas; `respondieron`: sí o no. */
  readonly alcance: { readonly conCelular: number; readonly conMail: number; readonly aceptan: number; readonly respondieron: number }
  readonly conversion: readonly Tasa[]
  /** El primer cambio de una oportunidad: la conversión dice algo con 90 días de datos. */
  readonly datosDesde: Date | null
}

/** La ventana de la conversión. */
export const DIAS_DE_CONVERSION = 90

const agrupar = (filas: readonly { nombre: string; de: number; sobre: number }[]): Tasa[] => {
  const mapa = new Map<string, { nombre: string; de: number; sobre: number }>()
  for (const f of filas) {
    const clave = claveDeRiesgo(f.nombre)
    const antes = mapa.get(clave)
    mapa.set(clave, { nombre: antes?.nombre ?? f.nombre, de: (antes?.de ?? 0) + f.de, sobre: (antes?.sobre ?? 0) + f.sobre })
  }
  return [...mapa.values()].sort((a, b) => b.sobre - a.sobre || a.nombre.localeCompare(b.nombre, 'es'))
}

export const resultados = (datos: MarketingSnapshot, hoy: string): Resultados => {
  const vigentes = porCliente(datos.policies)
  const activos = datos.clients.filter((c) => vigentes.has(c.partyId))
  const desde = sumarDias(hoy, -DIAS_DE_CONVERSION)
  const recientes = datos.opportunities.filter((o) => diaDe(o.updatedAt) >= desde)
  const primera = datos.opportunities.reduce<Date | null>((min, o) => (min === null || o.updatedAt < min ? o.updatedAt : min), null)
  return {
    renovacionPorRamo: agrupar(datos.renewalTally.map((r) => ({ nombre: r.productReference ?? 'Sin riesgo', de: r.renewed, sobre: r.expired }))),
    renovacionPorCompania: agrupar(datos.renewalTally.map((r) => ({ nombre: r.insurerName, de: r.renewed, sobre: r.expired }))),
    retencion: { nombre: 'Retención', de: datos.retention.kept, sobre: datos.retention.before },
    clientesActivos: activos.length,
    polizasActivas: datos.policies.length,
    conUnaSola: activos.filter((c) => (vigentes.get(c.partyId)?.length ?? 0) === 1).length,
    alcance: {
      conCelular: activos.filter(tieneCelular).length,
      conMail: activos.filter(tieneMail).length,
      aceptan: activos.filter((c) => c.consent === true).length,
      respondieron: activos.filter((c) => c.consent !== null).length,
    },
    conversion: (Object.keys(NOMBRES_DE_OPORTUNIDAD) as OpportunityKind[]).map((tipo) => {
      const delTipo = recientes.filter((o) => o.kind === tipo)
      const ganadas = delTipo.filter((o) => o.status === 'GANADA').length
      return { nombre: NOMBRES_DE_OPORTUNIDAD[tipo], de: ganadas, sobre: ganadas + delTipo.filter((o) => o.status === 'DESCARTADA').length }
    }),
    datosDesde: primera,
  }
}
