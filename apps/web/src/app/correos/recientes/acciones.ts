'use server'

// T-0073 — Guardar en Broker OS un hilo de «Mis correos recientes». Vuelve a pasar por el
// guard de sesión; el hilo sale siempre de la casilla de quien está en sesión.

import { guardarCorreoReciente } from '@del-campo/api'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'

import { consultar, requireAdmitted } from '@/lib/sesion'

const texto = (form: FormData, campo: string): string => {
  const valor = form.get(campo)
  return typeof valor === 'string' ? valor.trim() : ''
}

export async function guardarReciente(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const resultado = await consultar(guardarCorreoReciente(principal, texto(form, 'hilo')))
  if (resultado.estado === 'GUARDADO') {
    revalidatePath('/comunicacion')
    // A la página del hilo, para revisar el cliente y el tema.
    redirect(`/correos/${resultado.hiloId}?aviso=${resultado.etiquetado ? 'guardado' : 'guardado-sin-etiqueta'}`)
  }
  const busqueda = texto(form, 'q')
  const volver = new URLSearchParams({ aviso: resultado.estado.toLowerCase().replace('_', '-') })
  if (busqueda !== '') volver.set('q', busqueda)
  redirect(`/correos/recientes?${volver.toString()}`)
}
