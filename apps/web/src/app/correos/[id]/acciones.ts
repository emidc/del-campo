'use server'

// T-0073 — Las acciones de la página de un hilo guardado: título, cliente, gestión y quitarlo.
// Cada una vuelve a pasar por el guard de sesión y por `conDatos`; la base decide.

import type { ResultadoDeHilo } from '@del-campo/api'
import { MENSAJE_DE_HILO, agruparHilo, quitarHilo, renombrarHilo, vincularHilo } from '@del-campo/api'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'

import type { Resultado } from '@/app/_componentes/Edicion'
import { consultar, requireAdmitted } from '@/lib/sesion'

const texto = (form: FormData, campo: string): string => {
  const valor = form.get(campo)
  return typeof valor === 'string' ? valor.trim() : ''
}

const FALLO: Resultado = { ok: false, error: 'No se pudo guardar. Probá de nuevo en un momento.' }

const intentar = async <T>(escritura: Promise<T>): Promise<T | null> => {
  try {
    return await consultar(escritura)
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error // redirect y notFound de Next
    console.error('correo: no se pudo guardar', error)
    return null
  }
}

const refrescar = (hilo: string): void => {
  revalidatePath(`/correos/${hilo}`)
  revalidatePath('/comunicacion')
}

const responder = (hilo: string, resultado: ResultadoDeHilo | null): Resultado => {
  if (resultado === null) return FALLO
  if (resultado !== 'guardado') return { ok: false, error: MENSAJE_DE_HILO[resultado] }
  refrescar(hilo)
  return { ok: true }
}

export async function renombrar(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const hilo = texto(form, 'id')
  return responder(hilo, await intentar(renombrarHilo(principal, hilo, texto(form, 'nombre'))))
}

export async function vincular(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const hilo = texto(form, 'hilo')
  const parte = texto(form, 'parte')
  if (parte === '') return { ok: false, error: 'Elegí un cliente de la lista.' }
  const resultado = responder(hilo, await intentar(vincularHilo(principal, hilo, parte)))
  if (resultado?.ok === true) revalidatePath(`/parte/${parte}`)
  return resultado
}

/** El tema del hilo: una gestión de su cliente o, con `gestion` vacío, el propio hilo. */
export async function agrupar(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const hilo = texto(form, 'hilo')
  const gestion = texto(form, 'gestion')
  const resultado = await intentar(agruparHilo(principal, hilo, gestion === '' ? null : gestion))
  if (resultado === 'guardado') {
    refrescar(hilo)
    if (gestion !== '') revalidatePath(`/gestiones/${gestion}`)
  }
  redirect(`/correos/${hilo}?aviso=${resultado === 'guardado' ? 'tema' : 'error'}`)
}

export async function quitar(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const hilo = texto(form, 'id')
  const quitado = await intentar(quitarHilo(principal, hilo))
  if (quitado === null) return FALLO
  if (quitado.resultado !== 'guardado') return { ok: false, error: MENSAJE_DE_HILO[quitado.resultado] }
  refrescar(hilo)
  if (quitado.partyId === null) redirect('/comunicacion?correo=quitado')
  revalidatePath(`/parte/${quitado.partyId}`)
  redirect(`/parte/${quitado.partyId}?seccion=comunicacion&canal=correo&quitado=1`)
}
