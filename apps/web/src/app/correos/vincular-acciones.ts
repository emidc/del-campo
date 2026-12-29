'use server'

// El «+» de la sección Correos de una gestión: buscar, vincular con un clic y quitar. Cada una
// vuelve a pasar por el guard de sesión; el Gmail es siempre el de quien está en sesión.

import type { ResultadoDeBusqueda, ResultadoDeVincular } from '@del-campo/api'
import { agruparHilo, buscarCorreosParaGestion, vincularCorreoAGestion } from '@del-campo/api'
import { revalidatePath } from 'next/cache'

import { consultar, requireAdmitted } from '@/lib/sesion'

const refrescar = (): void => {
  for (const ruta of ['/gestiones/[id]', '/siniestros/[id]', '/comercial/[id]', '/correos/[id]', '/parte/[id]']) revalidatePath(ruta, 'page')
  revalidatePath('/comunicacion')
}

export async function buscarCorreos(gestion: string, busqueda: string): Promise<ResultadoDeBusqueda> {
  const principal = await requireAdmitted()
  return consultar(buscarCorreosParaGestion(principal, gestion, busqueda))
}

export async function vincularAGestion(gestion: string, origen: string, id: string): Promise<ResultadoDeVincular> {
  const principal = await requireAdmitted()
  const resultado = await consultar(vincularCorreoAGestion(principal, gestion, { origen, id }))
  if (resultado === 'VINCULADO') refrescar()
  return resultado
}

/** Lo saca de la gestión; el correo sigue guardado en la ficha del cliente. */
export async function quitarDeGestion(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const hilo = form.get('hilo')
  if (typeof hilo !== 'string' || (await consultar(agruparHilo(principal, hilo, null))) !== 'guardado') throw new Error('No se pudo quitar el correo.')
  refrescar()
}
