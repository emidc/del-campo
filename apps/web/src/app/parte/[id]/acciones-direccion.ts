'use server'

// Acciones de la dirección del cliente y de las ubicaciones de la empresa (0059). Cada una
// vuelve a pasar por el guard de sesión y por `conDatos`; la base decide. Devuelven `{ ok }`
// o `{ error }` para que la fila quede abierta si falla.

import type { AddressInput, AddressResult, ResultadoDeUbicacion } from '@del-campo/api'
import { MENSAJE_DE_UBICACION, agregarUbicacion, corregirUbicacion, editarDireccion, esUuid, quitarUbicacion } from '@del-campo/api'
import { revalidatePath } from 'next/cache'

import type { Resultado } from '@/app/_componentes/Edicion'
import { consultar, requireAdmitted } from '@/lib/sesion'

const texto = (form: FormData, campo: string): string => {
  const valor = form.get(campo)
  return typeof valor === 'string' ? valor.trim() : ''
}

const direccion = (form: FormData): AddressInput => ({
  address: texto(form, 'domicilio'),
  locality: texto(form, 'distrito'),
  province: texto(form, 'provincia'),
  postalCode: texto(form, 'cp'),
})

const FALLO: Resultado = { ok: false, error: 'No se pudo guardar. Probá de nuevo en un momento.' }
const SIN_CLIENTE: Resultado = { ok: false, error: 'No se encontró el cliente.' }

const intentar = async <T>(escritura: Promise<T>): Promise<T | null> => {
  try {
    return await consultar(escritura)
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error // redirect y notFound de Next
    console.error('dirección y ubicaciones: no se pudo guardar', error)
    return null
  }
}

export async function guardarDireccion(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const parte = texto(form, 'parte')
  if (!esUuid(parte)) return SIN_CLIENTE
  const r: AddressResult | null = await intentar(editarDireccion(principal, parte, direccion(form)))
  if (r === null) return FALLO
  if (r.kind === 'invalid') return { ok: false, error: r.message }
  if (r.kind === 'not_found') return SIN_CLIENTE
  revalidatePath(`/parte/${parte}`)
  return { ok: true }
}

const deUbicacion = (parte: string, r: ResultadoDeUbicacion | null): Resultado => {
  if (r === null) return FALLO
  if (r === 'guardado' || r === 'quitado') {
    revalidatePath(`/parte/${parte}`)
    return { ok: true }
  }
  return { ok: false, error: MENSAJE_DE_UBICACION[r] }
}

export async function agregarUbicacionDeEmpresa(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const parte = texto(form, 'parte')
  if (!esUuid(parte)) return SIN_CLIENTE
  return deUbicacion(parte, await intentar(agregarUbicacion(principal, parte, texto(form, 'nombre'), direccion(form))))
}

export async function corregirUbicacionDeEmpresa(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const parte = texto(form, 'parte')
  if (!esUuid(parte)) return SIN_CLIENTE
  return deUbicacion(parte, await intentar(corregirUbicacion(principal, parte, texto(form, 'ubicacion'), texto(form, 'nombre'), direccion(form))))
}

export async function eliminarUbicacionDeEmpresa(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const parte = texto(form, 'parte')
  if (!esUuid(parte)) return SIN_CLIENTE
  return deUbicacion(parte, await intentar(quitarUbicacion(principal, parte, texto(form, 'ubicacion'))))
}
