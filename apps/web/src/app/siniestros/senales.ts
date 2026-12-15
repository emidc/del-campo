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

export type Senal =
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

/** Una sola señal por tarjeta, en este orden: venció el plazo de la compañía, qué falta, o listo para avanzar. */
export const senalDeTarjeta = (
  s: Pick<ClaimSummary, 'stage' | 'status' | 'documentationCompleteAt' | 'insurerResponded' | 'firstPending' | 'stageTotal' | 'stageDone'>,
  hoy: string,
): Senal => {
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
