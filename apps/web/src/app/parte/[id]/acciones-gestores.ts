'use server'

// Acciones de «Gestores» en la ficha de una compañía: sumar (a mano o desde una sugerencia),
// editar y eliminar. Cada una vuelve a pasar por el guard de sesión y por `conDatos`; la base
// decide.

import type { ResultadoDeGestor } from '@del-campo/api'
import { MENSAJE_DE_GESTOR, eliminarGestor, guardarGestor } from '@del-campo/api'
import { revalidatePath } from 'next/cache'

import type { Resultado } from '@/app/_componentes/Edicion'
import { consultar, requireAdmitted } from '@/lib/sesion'

const texto = (form: FormData, campo: string): string => {
  const valor = form.get(campo)
  return typeof valor === 'string' ? valor.slice(0, 500) : ''
}

const responder = async (parte: string, escritura: Promise<ResultadoDeGestor>): Promise<Resultado> => {
  let resultado: ResultadoDeGestor
  try {
    resultado = await consultar(escritura)
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('gestores: no se pudo guardar', error instanceof Error ? error.message : error)
    return { ok: false, error: 'No se pudo guardar. Probá de nuevo en un momento.' }
  }
  if (resultado !== 'guardado') return { ok: false, error: MENSAJE_DE_GESTOR[resultado] }
  revalidatePath(`/parte/${parte}`)
  return { ok: true }
}

/** Sin `gestor`, suma uno nuevo; con `gestor`, cambia ése. */
export async function guardarGestorDeCompania(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const parte = texto(form, 'parte')
  return responder(
    parte,
    guardarGestor(principal, parte, texto(form, 'gestor'), {
      nombre: texto(form, 'nombre'),
      telefono: texto(form, 'telefono'),
      mail: texto(form, 'mail'),
    }),
  )
}

export async function borrarGestorDeCompania(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const parte = texto(form, 'parte')
  return responder(parte, eliminarGestor(principal, parte, texto(form, 'gestor')))
}
