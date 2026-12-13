'use server'

// Agendar en Google Calendar una tarea o el plazo de un siniestro, desde su ficha. Es
// opcional: va al calendario de quien toca el botón, con su permiso (D-0092).

import type { AvisoDeAgenda, QueSeAgenda } from '@del-campo/api'
import { AVISOS_DE_AGENDA, agendarEnCalendar } from '@del-campo/api'

import { consultar, requireAdmitted } from '@/lib/sesion'

export type ResultadoDeAgendar = { readonly ok: true; readonly mensaje: string; readonly enlace: string } | { readonly ok: false; readonly error: string } | null

const texto = (form: FormData, campo: string): string => {
  const valor = form.get(campo)
  return typeof valor === 'string' ? valor.trim() : ''
}

const ERRORES: Readonly<Record<string, string>> = {
  SIN_CONFIGURAR: 'Google todavía no está configurado en este entorno.',
  SIN_CONECTAR: 'Conectá tu Gmail en Comunicación para agendar en tu Calendar.',
  RECONECTAR: 'Reconectá tu Gmail en Comunicación y aceptá el permiso de Calendar.',
  INEXISTENTE: 'No se encontró lo que querés agendar.',
  INVALIDO: 'Revisá la fecha y la hora.',
  ERROR: 'Google no respondió. Probá de nuevo en un rato.',
}

export async function agendar(_previo: ResultadoDeAgendar, form: FormData): Promise<ResultadoDeAgendar> {
  const principal = await requireAdmitted()
  const que: QueSeAgenda = texto(form, 'que') === 'PLAZO_DE_SINIESTRO' ? 'PLAZO_DE_SINIESTRO' : 'TAREA'
  const hora = texto(form, 'hora')
  const avisoPedido = Number(texto(form, 'aviso'))
  const aviso: AvisoDeAgenda = AVISOS_DE_AGENDA.find((a) => a === avisoPedido) ?? null
  const resultado = await consultar(
    agendarEnCalendar(principal, { que, id: texto(form, 'id'), fecha: texto(form, 'fecha'), hora: hora === '' ? null : hora, aviso }),
  )
  if (resultado.estado === 'AGENDADO') return { ok: true, mensaje: 'Quedó en tu Google Calendar.', enlace: resultado.enlace }
  if (resultado.estado === 'ACTUALIZADO') return { ok: true, mensaje: 'Ya estaba en tu Google Calendar: se actualizó.', enlace: resultado.enlace }
  return { ok: false, error: ERRORES[resultado.estado] ?? ERRORES.ERROR ?? '' }
}
