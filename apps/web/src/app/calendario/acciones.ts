'use server'

// Acciones del calendario interno. Cada una vuelve a pasar por el guard de sesión y por
// `conDatos`: que sea del equipo lo decide RLS, no el formulario.

import type { TeamEventInput } from '@del-campo/api'
import { borrarEventoDelEquipo, crearEventoDelEquipo, editarEventoDelEquipo, esTipoDeEvento } from '@del-campo/api'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'

import type { Resultado } from '@/app/_componentes/Edicion'
import { consultar, requireAdmitted } from '@/lib/sesion'

import type { ValoresDeEvento } from './FormularioDeEvento'

/** Un error vuelve con lo que se había escrito, para no perderlo; `intento` remonta el formulario con esos valores. */
export type ResultadoDeEvento = { readonly ok: false; readonly error: string; readonly valores: ValoresDeEvento; readonly intento: number } | null

const texto = (form: FormData, campo: string): string => {
  const valor = form.get(campo)
  return typeof valor === 'string' ? valor.trim() : ''
}

/** Lo que se escribió, tal cual, para devolverlo al formulario si algo no está bien. */
const escrito = (form: FormData): ValoresDeEvento => ({
  tipo: texto(form, 'tipo'),
  titulo: texto(form, 'titulo'),
  desde: texto(form, 'desde'),
  hasta: texto(form, 'hasta'),
  todoElDia: form.get('todoElDia') === '1',
  horaDesde: texto(form, 'horaDesde'),
  horaHasta: texto(form, 'horaHasta'),
  nota: texto(form, 'nota'),
  invitados: form.getAll('invitados').filter((v): v is string => typeof v === 'string'),
})

const fallo = (form: FormData, error: string): ResultadoDeEvento => ({ ok: false, error, valores: escrito(form), intento: Date.now() })

/** El evento tal como vino del formulario; las validaciones finas están en la base. */
const leer = (form: FormData): TeamEventInput | string => {
  const tipo = texto(form, 'tipo')
  if (!esTipoDeEvento(tipo)) return 'Elegí el tipo de evento.'
  const desde = texto(form, 'desde')
  const hasta = texto(form, 'hasta') || desde
  const todoElDia = form.get('todoElDia') === '1'
  const horaDesde = todoElDia ? '' : texto(form, 'horaDesde')
  const horaHasta = todoElDia ? '' : texto(form, 'horaHasta')
  if (!todoElDia && (horaDesde === '' || horaHasta === '')) return 'Poné la hora de inicio y la de fin, o marcá «Todo el día».'
  const nota = texto(form, 'nota')
  return {
    kind: tipo,
    title: texto(form, 'titulo'),
    startsOn: desde,
    endsOn: hasta,
    startsAt: todoElDia ? null : horaDesde,
    endsAt: todoElDia ? null : horaHasta,
    note: nota === '' ? null : nota,
    guestUserIds: form.getAll('invitados').filter((v): v is string => typeof v === 'string'),
  }
}

const MENSAJES: Readonly<Record<string, string>> = {
  'el evento necesita un nombre de hasta 200 caracteres': 'Poné un nombre al evento.',
  'fechas inválidas': 'Revisá las fechas.',
  'el evento termina antes de empezar': 'El evento termina antes de empezar.',
  'falta la hora de inicio o la de fin': 'Poné la hora de inicio y la de fin, o marcá «Todo el día».',
  'horas inválidas': 'Revisá las horas.',
  'la nota es demasiado larga': 'La nota puede tener hasta 2000 caracteres.',
  'evento inexistente': 'El evento ya no existe: quizás alguien lo borró.',
}

/** Un error de validación vuelve al formulario; cualquier otro sigue su camino. */
const conAviso = async (form: FormData, guardar: () => Promise<void>): Promise<ResultadoDeEvento> => {
  try {
    await guardar()
    return null
  } catch (error) {
    const mensaje = error instanceof Error ? MENSAJES[error.message] : undefined
    if (mensaje === undefined) throw error
    return fallo(form, mensaje)
  }
}

export async function crearEvento(_previo: ResultadoDeEvento, form: FormData): Promise<ResultadoDeEvento> {
  const principal = await requireAdmitted()
  const evento = leer(form)
  if (typeof evento === 'string') return fallo(form, evento)
  let id = ''
  const r = await conAviso(form, async () => {
    id = await consultar(crearEventoDelEquipo(principal, evento))
  })
  if (r !== null) return r
  revalidatePath('/calendario')
  revalidatePath('/inicio')
  redirect(`/calendario/${id}`)
}

export async function editarEvento(_previo: ResultadoDeEvento, form: FormData): Promise<ResultadoDeEvento> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  const evento = leer(form)
  if (typeof evento === 'string') return fallo(form, evento)
  const r = await conAviso(form, () => consultar(editarEventoDelEquipo(principal, id, evento)))
  if (r !== null) return r
  revalidatePath('/calendario')
  revalidatePath(`/calendario/${id}`)
  revalidatePath('/inicio')
  redirect(`/calendario?mes=${evento.startsOn.slice(0, 7)}`)
}

export async function borrarEvento(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  const mes = texto(form, 'mes')
  await consultar(borrarEventoDelEquipo(principal, id)).catch((error: unknown) => {
    if (!(error instanceof Error && error.message === 'evento inexistente')) throw error
  })
  revalidatePath('/calendario')
  revalidatePath('/inicio')
  redirect(/^\d{4}-\d{2}$/.test(mes) ? `/calendario?mes=${mes}` : '/calendario')
}
