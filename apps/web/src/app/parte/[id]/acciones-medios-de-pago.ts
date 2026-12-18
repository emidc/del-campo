'use server'

// Acciones de «Medios de pago» en la ficha de un cliente: sumar, editar y eliminar una tarjeta
// o un débito en cuenta, y pedir su número entero para verlo o copiarlo. Cada una vuelve a
// pasar por el guard de sesión y por `conDatos`; la base decide. El número sólo sale por
// `pedirNumero`, que deja registrado quién lo pidió, y nunca se escribe en los logs.

import type { ResultadoDeMedioDePago } from '@del-campo/api'
import { MENSAJE_DE_MEDIO_DE_PAGO, MENSAJE_SIN_NUMERO, eliminarMedioDePago, guardarMedioDePago, revelarNumero } from '@del-campo/api'
import { revalidatePath } from 'next/cache'

import type { Resultado } from '@/app/_componentes/Edicion'
import { consultar, requireAdmitted } from '@/lib/sesion'

import type { ValorPedido } from './ValorOculto'

const texto = (form: FormData, campo: string): string => {
  const valor = form.get(campo)
  return typeof valor === 'string' ? valor : ''
}

const FALLO: Resultado = { ok: false, error: 'No se pudo guardar. Probá de nuevo en un momento.' }

const responder = async (parte: string, escritura: Promise<ResultadoDeMedioDePago>): Promise<Resultado> => {
  let resultado: ResultadoDeMedioDePago
  try {
    resultado = await consultar(escritura)
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('medios de pago: no se pudo guardar', error instanceof Error ? error.message : error)
    return FALLO
  }
  if (resultado !== 'guardado') return { ok: false, error: MENSAJE_DE_MEDIO_DE_PAGO[resultado] }
  revalidatePath(`/parte/${parte}`)
  return { ok: true }
}

/** Sin `medio`, suma uno nuevo; con `medio`, cambia ése. Número vacío al editar: queda el que estaba. */
export async function guardarMedioDePagoDeCliente(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const parte = texto(form, 'parte')
  return responder(
    parte,
    guardarMedioDePago(principal, parte, texto(form, 'medio'), {
      tipo: texto(form, 'tipo'),
      numero: texto(form, 'numero'),
      marca: texto(form, 'marca'),
      titular: texto(form, 'titular'),
      vencimiento: texto(form, 'vencimiento'),
      banco: texto(form, 'banco'),
    }),
  )
}

export async function borrarMedioDePago(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const parte = texto(form, 'parte')
  return responder(parte, eliminarMedioDePago(principal, parte, texto(form, 'medio')))
}

/** El número entero de un medio de pago, para Ver o Copiar. Cada pedido queda en la auditoría. */
export async function pedirNumero(parte: unknown, medio: unknown): Promise<ValorPedido> {
  const principal = await requireAdmitted()
  if (typeof parte !== 'string' || typeof medio !== 'string') return { ok: false, error: MENSAJE_SIN_NUMERO.inexistente }
  try {
    const revelado = await consultar(revelarNumero(principal, parte, medio))
    return revelado.ok ? { ok: true, valor: revelado.numero } : { ok: false, error: MENSAJE_SIN_NUMERO[revelado.motivo] }
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('medios de pago: no se pudo leer el número', error instanceof Error ? error.message : error)
    return { ok: false, error: 'No se pudo leer el número. Probá de nuevo en un momento.' }
  }
}
