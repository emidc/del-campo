'use server'

// Agendar en Google Calendar una tarea o el plazo de un siniestro, desde su ficha. Es
// opcional: va al calendario de quien toca el botón, con su permiso (D-0092).

import type { AvisoDeAgenda, EstadoEnCalendar, QueSeAgenda } from '@del-campo/api'
import { AVISOS_DE_AGENDA, agendarEnCalendar, estadoEnCalendar, quitarDeCalendar } from '@del-campo/api'

import { errorDeAgenda } from '@/app/agenda/errores'
import { consultar, requireAdmitted } from '@/lib/sesion'

export type ResultadoDeAgendar = { readonly ok: true; readonly mensaje: string; readonly enlace: string } | { readonly ok: false; readonly error: string } | null

const texto = (form: FormData, campo: string): string => {
  const valor = form.get(campo)
  return typeof valor === 'string' ? valor.trim() : ''
}


const queDe = (valor: string): QueSeAgenda => (valor === 'PLAZO_DE_SINIESTRO' ? 'PLAZO_DE_SINIESTRO' : 'TAREA')

export async function agendar(_previo: ResultadoDeAgendar, form: FormData): Promise<ResultadoDeAgendar> {
  const principal = await requireAdmitted()
  const que = queDe(texto(form, 'que'))
  const hora = texto(form, 'hora')
  const avisoPedido = Number(texto(form, 'aviso'))
  const aviso: AvisoDeAgenda = AVISOS_DE_AGENDA.find((a) => a === avisoPedido) ?? null
  const resultado = await consultar(
    agendarEnCalendar(principal, { que, id: texto(form, 'id'), fecha: texto(form, 'fecha'), hora: hora === '' ? null : hora, aviso }),
  )
  if (resultado.estado === 'AGENDADO') return { ok: true, mensaje: 'Quedó en tu Google Calendar.', enlace: resultado.enlace }
  if (resultado.estado === 'ACTUALIZADO') return { ok: true, mensaje: 'Ya estaba en tu Google Calendar: se actualizó.', enlace: resultado.enlace }
  return { ok: false, error: errorDeAgenda(resultado.estado) }
}

/** Si ya está en el Calendar de quien mira: con eso la ficha muestra «Agendada» o el botón de agendar. */
export async function estadoDeAgenda(que: string, id: string): Promise<EstadoEnCalendar> {
  const principal = await requireAdmitted()
  return consultar(estadoEnCalendar(principal, queDe(que), id))
}

export type ResultadoDeQuitar = { readonly ok: true } | { readonly ok: false; readonly error: string } | null

/** Borra el evento del Calendar de quien toca el botón. */
export async function quitar(_previo: ResultadoDeQuitar, form: FormData): Promise<ResultadoDeQuitar> {
  const principal = await requireAdmitted()
  const resultado = await consultar(quitarDeCalendar(principal, queDe(texto(form, 'que')), texto(form, 'id')))
  if (resultado.estado === 'BORRADO') return { ok: true }
  return { ok: false, error: errorDeAgenda(resultado.estado) }
}
