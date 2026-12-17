'use server'

// Acciones de «Accesos al portal» en la ficha de una compañía: sumar, editar y eliminar el
// acceso de un productor, y pedir su contraseña para verla o copiarla. Cada una vuelve a
// pasar por el guard de sesión y por `conDatos`; la base decide. La contraseña sólo sale por
// `pedirContrasena`, que deja registrado quién la pidió, y nunca se escribe en los logs.

import type { ResultadoDeAcceso } from '@del-campo/api'
import { MENSAJE_DE_ACCESO, MENSAJE_SIN_CONTRASENA, eliminarAcceso, guardarAcceso, revelarContrasena } from '@del-campo/api'
import { revalidatePath } from 'next/cache'

import type { Resultado } from '@/app/_componentes/Edicion'
import { consultar, requireAdmitted } from '@/lib/sesion'

const texto = (form: FormData, campo: string): string => {
  const valor = form.get(campo)
  return typeof valor === 'string' ? valor : ''
}

const FALLO: Resultado = { ok: false, error: 'No se pudo guardar. Probá de nuevo en un momento.' }

const responder = async (parte: string, escritura: Promise<ResultadoDeAcceso>): Promise<Resultado> => {
  let resultado: ResultadoDeAcceso
  try {
    resultado = await consultar(escritura)
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('accesos al portal: no se pudo guardar', error instanceof Error ? error.message : error)
    return FALLO
  }
  if (resultado !== 'guardado') return { ok: false, error: MENSAJE_DE_ACCESO[resultado] }
  revalidatePath(`/parte/${parte}`)
  return { ok: true }
}

/** Sin `acceso`, suma uno nuevo; con `acceso`, cambia ése. Contraseña vacía al editar: queda la que estaba. */
export async function guardarAccesoAlPortal(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const parte = texto(form, 'parte')
  return responder(
    parte,
    guardarAcceso(principal, parte, texto(form, 'acceso'), {
      productor: texto(form, 'productor'),
      usuario: texto(form, 'usuario'),
      contrasena: texto(form, 'contrasena'),
      codigo: texto(form, 'codigo'),
      portal: texto(form, 'portal'),
    }),
  )
}

export async function borrarAccesoAlPortal(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const parte = texto(form, 'parte')
  return responder(parte, eliminarAcceso(principal, parte, texto(form, 'acceso')))
}

export type ContrasenaPedida = { readonly ok: true; readonly contrasena: string } | { readonly ok: false; readonly error: string }

/** La contraseña de un acceso, para Ver o Copiar. Cada pedido queda en la auditoría. */
export async function pedirContrasena(parte: unknown, acceso: unknown): Promise<ContrasenaPedida> {
  const principal = await requireAdmitted()
  if (typeof parte !== 'string' || typeof acceso !== 'string') return { ok: false, error: MENSAJE_SIN_CONTRASENA.inexistente }
  try {
    const revelada = await consultar(revelarContrasena(principal, parte, acceso))
    return revelada.ok ? { ok: true, contrasena: revelada.contrasena } : { ok: false, error: MENSAJE_SIN_CONTRASENA[revelada.motivo] }
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('accesos al portal: no se pudo leer la contraseña', error instanceof Error ? error.message : error)
    return { ok: false, error: 'No se pudo leer la contraseña. Probá de nuevo en un momento.' }
  }
}
