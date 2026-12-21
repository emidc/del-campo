'use server'

// Acciones de la sección Comentarios de la ficha de póliza: escribir, editar y borrar un comentario.
// Pasan por el guard de sesión y por `conDatos`; la base decide.

import type { ResultadoDeComentarioDePoliza } from '@del-campo/api'
import { MENSAJE_DE_COMENTARIO_DE_POLIZA, borrarComentarioDePoliza, comentarPoliza, editarComentarioDePoliza } from '@del-campo/api'
import { revalidatePath } from 'next/cache'

import type { Resultado } from '@/app/_componentes/Edicion'
import { consultar, requireAdmitted } from '@/lib/sesion'

const texto = (form: FormData, campo: string): string => {
  const valor = form.get(campo)
  return typeof valor === 'string' ? valor : ''
}

const responder = async (poliza: string, escritura: Promise<ResultadoDeComentarioDePoliza>): Promise<Resultado> => {
  let resultado: ResultadoDeComentarioDePoliza
  try {
    resultado = await consultar(escritura)
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('comentarios de la póliza: no se pudo guardar', error)
    return { ok: false, error: 'No se pudo guardar. Probá de nuevo en un momento.' }
  }
  // Un comentario que ya no está también refresca la lista, para que deje de verse.
  if (resultado !== 'vacio') revalidatePath(`/poliza/${poliza}`)
  return resultado === 'guardado' ? { ok: true } : { ok: false, error: MENSAJE_DE_COMENTARIO_DE_POLIZA[resultado] }
}

export async function comentar(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const poliza = texto(form, 'poliza')
  return responder(poliza, comentarPoliza(principal, poliza, texto(form, 'texto')))
}

export async function borrarComentario(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const poliza = texto(form, 'poliza')
  return responder(poliza, borrarComentarioDePoliza(principal, poliza, texto(form, 'comentario')))
}

export async function editarComentario(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const poliza = texto(form, 'poliza')
  return responder(poliza, editarComentarioDePoliza(principal, poliza, texto(form, 'comentario'), texto(form, 'texto')))
}
