'use server'

// T-0064 — El cliente comenta un ítem de su empresa desde el portal. Pasa por el guard del
// portal y por `conDatos`: la base decide qué ítem puede comentar.

import { MENSAJE_DE_ITEM, comentarEnPortal } from '@del-campo/api'
import { revalidatePath } from 'next/cache'

import type { Resultado } from '@/app/_componentes/Edicion'
import { consultar, requireCliente } from '@/lib/sesion'

const texto = (form: FormData, campo: string): string => {
  const valor = form.get(campo)
  return typeof valor === 'string' ? valor : ''
}

export async function comentarDesdeElPortal(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireCliente()
  try {
    const resultado = await consultar(comentarEnPortal(principal, texto(form, 'item'), texto(form, 'comentario')))
    if (resultado !== 'guardado') return { ok: false, error: MENSAJE_DE_ITEM[resultado] }
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('portal: no se pudo guardar el comentario', error)
    return { ok: false, error: 'No se pudo enviar. Probá de nuevo en un momento.' }
  }
  revalidatePath('/portal')
  return { ok: true }
}
