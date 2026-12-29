'use server'

// Acciones de Comisiones. Cada una vuelve a pasar por el guard de sesión y por `conDatos`; la
// base deja pasar sólo a quien ve las comisiones.

import type { CobroParaImportar, ResultadoDeComision } from '@del-campo/api'
import { MENSAJE_DE_COMISION, cargarInflacion, eliminarComision, guardarComision, guardarCuenta, importarCobros, unirCuentas } from '@del-campo/api'
import { revalidatePath } from 'next/cache'

import type { Resultado } from '@/app/_componentes/Edicion'
import { consultar, requireAdmitted } from '@/lib/sesion'

const FALLO = 'No se pudo guardar. Probá de nuevo en un momento.'

const responder = async (escritura: Promise<ResultadoDeComision>): Promise<Resultado> => {
  try {
    const r = await consultar(escritura)
    if (r !== 'guardado') return { ok: false, error: MENSAJE_DE_COMISION[r] }
    revalidatePath('/comisiones')
    return { ok: true }
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error // redirect y notFound de Next
    console.error('comisiones: no se pudo guardar', error instanceof Error ? error.name : 'error')
    return { ok: false, error: FALLO }
  }
}

const texto = (form: FormData, campo: string): string => {
  const valor = form.get(campo)
  return typeof valor === 'string' ? valor.trim() : ''
}

export async function guardarComisionDesde(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  if (texto(form, 'eliminar') !== '') return responder(eliminarComision(principal, texto(form, 'id')))
  return responder(
    guardarComision(principal, texto(form, 'id'), {
      cuenta: texto(form, 'cuenta'),
      mes: texto(form, 'mes'),
      detalle: texto(form, 'detalle'),
      liquidada: texto(form, 'liquidada'),
      importeLiquidado: texto(form, 'importeLiquidado'),
      llevaFactura: texto(form, 'sinFactura') === '',
      facturada: texto(form, 'facturada'),
      factura: texto(form, 'factura'),
      cobrada: texto(form, 'cobrada'),
      importeCobrado: texto(form, 'importeCobrado'),
      nota: texto(form, 'nota'),
    }),
  )
}

export async function guardarCuentaDesde(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  return responder(
    guardarCuenta(principal, texto(form, 'id'), {
      compania: texto(form, 'compania'),
      titular: texto(form, 'titular'),
      comoSeFactura: texto(form, 'comoSeFactura'),
      diaLimite: texto(form, 'diaLimite'),
      mensual: texto(form, 'mensual') !== '',
    }),
  )
}

export async function unirCuentasDesde(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const titular = texto(form, 'titular')
  return responder(
    unirCuentas(principal, {
      cuentas: form.getAll('cuentas').filter((c) => typeof c === 'string'),
      compania: texto(form, 'compania'),
      ...(titular === 'NINGUNO' ? { titular: '' } : titular.startsWith('=') ? { titular: titular.slice(1) } : {}),
    }),
  )
}

export async function cargarInflacionDesde(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  return responder(cargarInflacion(principal, texto(form, 'mes'), texto(form, 'inflacion')))
}

export type RespuestaDeImportacion = { readonly ok: true; readonly nuevos: number; readonly salteados: number } | { readonly ok: false; readonly error: string }

export async function importar(cobros: readonly CobroParaImportar[]): Promise<RespuestaDeImportacion> {
  const principal = await requireAdmitted()
  try {
    const r = await consultar(importarCobros(principal, cobros))
    if (!r.ok) return { ok: false, error: MENSAJE_DE_COMISION[r.problema] }
    revalidatePath('/comisiones')
    return r
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('comisiones: no se pudo importar', error instanceof Error ? error.name : 'error')
    return { ok: false, error: FALLO }
  }
}
