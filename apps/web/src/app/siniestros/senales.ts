// Lo que la vista de Siniestros calcula para mostrar: la señal de cada tarjeta del tablero,
// el plazo de la compañía, los días sin novedades y el orden de cada columna. Funciones
// puras, sin base, para poder probarlas.

import type { ClaimStage, ClaimSummary, ServiceCaseStatus } from '@del-campo/api'
import { ETAPAS_DE_SINIESTRO } from '@del-campo/api'

/** Días que tiene la compañía para pronunciarse desde la documentación completa (art. 56, Ley 17.418). */
export const DIAS_DE_LA_COMPANIA = 30

/** Desde cuántos días sin movimiento un siniestro abierto se marca «sin novedades». */
export const DIAS_SIN_NOVEDADES = 14

const dia = (iso: string): number => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)))

/** Días enteros entre dos fechas (o marcas de tiempo) `AAAA-MM-DD…`. */
export const diasEntre = (desde: string, hasta: string): number => Math.round((dia(hasta) - dia(desde)) / 86_400_000)

const sumarDias = (iso: string, dias: number): string => new Date(dia(iso) + dias * 86_400_000).toISOString().slice(0, 10)

/** Las etapas en las que se espera que la compañía se pronuncie. */
const esperaALaCompania = (etapa: ClaimStage): boolean => etapa === 'INSPECCION' || etapa === 'LIQUIDACION'

export interface Plazo {
  /** Fecha límite `AAAA-MM-DD`. */
  readonly vence: string
  /** Días que faltan; negativo si ya venció. */
  readonly faltan: number
}

/**
 * El plazo de la compañía, mientras corre: siniestro abierto, en Inspección o Liquidación, con
 * la documentación completa y sin que la compañía haya liquidado o rechazado.
 */
export const plazoDeLaCompania = (
  s: Pick<ClaimSummary, 'stage' | 'status' | 'documentationCompleteAt' | 'insurerResponded'>,
  hoy: string,
): Plazo | null => {
  if (s.status === 'CERRADA' || !esperaALaCompania(s.stage) || s.documentationCompleteAt === null || s.insurerResponded) return null
  const vence = sumarDias(s.documentationCompleteAt, DIAS_DE_LA_COMPANIA)
  return { vence, faltan: diasEntre(hoy, vence) }
}

/** Días sin movimiento, si son al menos `DIAS_SIN_NOVEDADES` y el siniestro está abierto. */
export const diasSinNovedades = (s: Pick<ClaimSummary, 'status' | 'lastActivityAt'>, hoy: string): number | null => {
  if (s.status === 'CERRADA') return null
  const dias = diasEntre(s.lastActivityAt, hoy)
  return dias >= DIAS_SIN_NOVEDADES ? dias : null
}

const fechaLegible = (iso: string): string => iso.slice(0, 10).split('-').reverse().join('/')

export type Senal =
  | { readonly tipo: 'JUICIO'; readonly texto: string }
  | { readonly tipo: 'PLAZO_VENCIDO'; readonly texto: string }
  | { readonly tipo: 'FALTA'; readonly texto: string }
  | { readonly tipo: 'LISTO'; readonly texto: string }

const ETAPA_SIGUIENTE: Readonly<Record<ClaimStage, ClaimStage | null>> = {
  DENUNCIA: 'DOCUMENTACION',
  DOCUMENTACION: 'INSPECCION',
  INSPECCION: 'LIQUIDACION',
  LIQUIDACION: 'PAGO',
  PAGO: null,
  CIERRE: null,
}

/** Una sola señal por tarjeta, en este orden: en juicio, su próxima fecha; venció el plazo de la compañía, qué falta, o listo para avanzar. */
export const senalDeTarjeta = (
  s: Pick<
    ClaimSummary,
    'stage' | 'status' | 'litigation' | 'documentationCompleteAt' | 'insurerResponded' | 'firstPending' | 'stageTotal' | 'stageDone'
  >,
  hoy: string,
): Senal => {
  if (s.litigation !== null) {
    const { nextDate } = s.litigation
    const texto =
      nextDate === null
        ? 'Sin próxima fecha cargada'
        : nextDate < hoy
          ? `Pasó la fecha del ${fechaLegible(nextDate)}: cargá la próxima`
          : `Próxima fecha: ${fechaLegible(nextDate)}`
    return { tipo: 'JUICIO', texto }
  }
  const plazo = plazoDeLaCompania(s, hoy)
  if (plazo !== null && plazo.faltan < 0) {
    const dias = -plazo.faltan
    return { tipo: 'PLAZO_VENCIDO', texto: `Venció el plazo de la compañía hace ${String(dias)} ${dias === 1 ? 'día' : 'días'}` }
  }
  if (s.firstPending !== null) {
    const mas = s.stageTotal - s.stageDone - 1
    return { tipo: 'FALTA', texto: `Falta: ${s.firstPending}${mas > 0 ? ` y ${String(mas)} más` : ''}` }
  }
  const siguiente = ETAPA_SIGUIENTE[s.stage]
  return { tipo: 'LISTO', texto: siguiente === null ? 'Listo para cerrar' : `Listo para avanzar a ${ETAPAS_DE_SINIESTRO[siguiente]}` }
}

/** Dentro de cada columna: primero los de plazo vencido, después los que llevan más tiempo sin movimiento. */
export const ordenDelTablero = <T extends Pick<ClaimSummary, 'stage' | 'status' | 'documentationCompleteAt' | 'insurerResponded' | 'lastActivityAt'>>(
  lista: readonly T[],
  hoy: string,
): T[] =>
  [...lista].sort((a, b) => {
    const va = (plazoDeLaCompania(a, hoy)?.faltan ?? 0) < 0 ? 0 : 1
    const vb = (plazoDeLaCompania(b, hoy)?.faltan ?? 0) < 0 ? 0 : 1
    return va - vb || a.lastActivityAt.localeCompare(b.lastActivityAt)
  })

/** En la columna «En juicio»: primero la fecha más próxima (o ya pasada); al final, los que no tienen. */
export const ordenDeJuicios = <T extends Pick<ClaimSummary, 'litigation'>>(lista: readonly T[]): T[] =>
  [...lista].sort((a, b) => (a.litigation?.nextDate ?? '9999').localeCompare(b.litigation?.nextDate ?? '9999'))

/** Quién tiene que mover el siniestro. Abierta y En curso son «Nos toca». */
export type Espera = 'NOS_TOCA' | 'COMPANIA' | 'CLIENTE'

export const esperaDe = (estado: ServiceCaseStatus): Espera =>
  estado === 'ESPERANDO_COMPANIA' ? 'COMPANIA' : estado === 'ESPERANDO_CLIENTE' ? 'CLIENTE' : 'NOS_TOCA'

export const ESPERAS: readonly (readonly [Espera, string, ServiceCaseStatus])[] = [
  ['NOS_TOCA', 'Nos toca', 'EN_CURSO'],
  ['COMPANIA', 'Esperando a la compañía', 'ESPERANDO_COMPANIA'],
  ['CLIENTE', 'Esperando al cliente', 'ESPERANDO_CLIENTE'],
]

/**
 * El estado del siniestro en palabras para el cliente, listo para pegar en WhatsApp. No nombra
 * requisitos internos: dice en qué etapa está y quién tiene que mover. Saluda por el nombre
 * sólo a una persona.
 */
export const novedadesParaElCliente = (s: {
  readonly nombre: string | null
  readonly insurerName: string | null
  readonly claimNumber: string | null
  readonly etapa: string
  readonly espera: Espera
}): string => {
  const siniestro = [
    'tu siniestro',
    s.claimNumber === null ? null : `n.º ${s.claimNumber}`,
    s.insurerName === null ? null : `de ${s.insurerName}`,
  ]
    .filter((x) => x !== null)
    .join(' ')
  const espera =
    s.espera === 'COMPANIA'
      ? 'Estamos esperando la respuesta de la compañía.'
      : s.espera === 'CLIENTE'
        ? 'Para seguir, necesitamos lo que te pedimos.'
        : 'Lo estamos gestionando nosotros.'
  return `Hola${s.nombre === null ? '' : ` ${s.nombre}`}, te cuento cómo va ${siniestro}: está en la etapa de ${s.etapa}. ${espera} Cualquier cosa, escribinos.`
}

/** Desde cuántos días antes de vencer el plazo de la compañía se avisa «por vencer». */
export const DIAS_POR_VENCER = 7

export type Urgencia = 'VENCIDO' | 'POR_VENCER' | 'QUIETO'

/**
 * La urgencia de un siniestro en curso, para el borde de su tarjeta: el plazo de la compañía
 * vencido o por vencer, o muchos días sin movimiento. En juicio sólo apura su próxima fecha,
 * cerca o ya pasada: un juicio pasa meses quieto. `null` si no hay nada que apurar.
 */
export const urgenciaDe = (
  s: Pick<ClaimSummary, 'stage' | 'status' | 'litigation' | 'documentationCompleteAt' | 'insurerResponded' | 'lastActivityAt'>,
  hoy: string,
): Urgencia | null => {
  if (s.litigation !== null) {
    const { nextDate } = s.litigation
    return s.status !== 'CERRADA' && nextDate !== null && diasEntre(hoy, nextDate) <= DIAS_POR_VENCER ? 'POR_VENCER' : null
  }
  const plazo = plazoDeLaCompania(s, hoy)
  if (plazo !== null && plazo.faltan < 0) return 'VENCIDO'
  if (plazo !== null && plazo.faltan <= DIAS_POR_VENCER) return 'POR_VENCER'
  return diasSinNovedades(s, hoy) === null ? null : 'QUIETO'
}

/**
 * Cuándo pasó algo, corto: «hoy 19:47», «ayer 10:02», «15/12 19:47» en el mismo año y
 * «15/12/2025 19:47» si es de otro. Lee la fecha y la hora como vienen en la marca.
 */
export const cuandoFue = (marca: string, hoy: string): string => {
  const dia = marca.slice(0, 10)
  const hora = marca.slice(11, 16)
  const conHora = (texto: string): string => (hora === '' ? texto : `${texto} ${hora}`)
  if (dia === hoy) return conHora('hoy')
  if (diasEntre(dia, hoy) === 1) return conHora('ayer')
  const [anio = '', mes = '', d = ''] = dia.split('-')
  return conHora(anio === hoy.slice(0, 4) ? `${d}/${mes}` : `${d}/${mes}/${anio}`)
}

/** Un teléfono argentino como número de WhatsApp (549 + característica + número), o `null` si no se puede saber. */
export const numeroDeWhatsapp = (telefono: string): string | null => {
  let d = telefono.replace(/\D/g, '')
  if (d.startsWith('00')) d = d.slice(2)
  if (d.startsWith('54')) d = d.slice(2)
  if (d.startsWith('9')) d = d.slice(1)
  if (d.startsWith('0')) d = d.slice(1)
  return d.length === 10 ? `549${d}` : null
}
