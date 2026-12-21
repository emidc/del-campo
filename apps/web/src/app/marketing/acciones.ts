'use server'

// Lo que el equipo marca desde Marketing: el seguimiento de una oportunidad, el permiso para
// ofertas, «no contactar», el umbral de «Aumento fuerte» y un momento saludado por otro
// medio. Los envíos por mail y WhatsApp usan las acciones de Renovaciones.

import type { ResultadoDeMarketing } from '@del-campo/api'
import { esMomento, guardarPermiso, guardarUmbral, marcarMomento, noContactar, seguirOportunidad } from '@del-campo/api'

import type { Resultado } from '@/app/_componentes/Edicion'
import { consultar, requireAdmitted } from '@/lib/sesion'

const texto = (form: FormData, campo: string): string => {
  const valor = form.get(campo)
  return typeof valor === 'string' ? valor : ''
}

const resultado = (r: ResultadoDeMarketing, invalido: string): Resultado =>
  r === 'guardado'
    ? { ok: true }
    : {
        ok: false,
        error:
          r === 'invalido'
            ? invalido
            : r === 'esperar'
              ? 'Al cliente ya se le ofreció otra cosa hace menos de 60 días: esperá para ofrecerle de nuevo.'
              : 'No se encontró el cliente.',
      }

const intentar = async (accion: () => Promise<ResultadoDeMarketing>, invalido: string): Promise<Resultado> => {
  try {
    return resultado(await consultar(accion()), invalido)
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('marketing: no se pudo guardar', error instanceof Error ? error.name : 'error')
    return { ok: false, error: 'No se pudo guardar. Probá de nuevo.' }
  }
}

export async function guardarOportunidad(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  return intentar(
    () =>
      seguirOportunidad(principal, {
        partyId: texto(form, 'cliente'),
        tipo: texto(form, 'tipo'),
        itemId: texto(form, 'item'),
        estado: texto(form, 'estado'),
        motivo: texto(form, 'motivo'),
        polizaId: texto(form, 'poliza'),
      }),
    'Para descartarla, escribí el motivo (hasta 300 caracteres); para marcarla ganada, elegí la póliza.',
  )
}

export async function guardarPermisoDeOfertas(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const cliente = texto(form, 'cliente')
  const r = await intentar(
    () => guardarPermiso(principal, cliente, texto(form, 'permiso'), texto(form, 'canal'), texto(form, 'dia')),
    'Elegí el canal y una fecha que no sea futura.',
  )
  if (r?.ok !== true) return r
  return intentar(() => noContactar(principal, cliente, texto(form, 'no-contactar') === 'si'), 'No se encontró el cliente.')
}

export async function guardarUmbralDeAumento(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  return intentar(() => guardarUmbral(principal, texto(form, 'umbral')), 'El umbral es un número entero de 1 a 1000.')
}

/** Registra el saludo hecho por otro medio. */
export async function marcarComoSaludado(poliza: string, momento: string): Promise<Resultado> {
  const principal = await requireAdmitted()
  if (!esMomento(momento)) return { ok: false, error: 'No se pudo marcar.' }
  return intentar(() => marcarMomento(principal, poliza, momento), 'No se encontró la póliza.')
}
