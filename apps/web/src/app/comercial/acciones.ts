'use server'

// Acciones de Comercial. Cada una vuelve a pasar por el guard de sesión y por `conDatos`: lo que
// la persona puede escribir lo decide RLS, no el formulario. Lo que no se pudo guardar vuelve a
// la ficha como aviso.

import {
  COMMERCIAL_CHANNELS,
  COMMERCIAL_COVERAGES,
  COMMERCIAL_ORIGINS,
  anotarContacto,
  anotarGestion,
  anotarMensaje,
  asignarGestion,
  cambiarPropuesta,
  crearOportunidad,
  esUuid,
  guardarRevisionComercial,
  marcarRequisitoComercial,
  pausarOportunidad,
  perderOportunidad,
  reabrirOportunidad,
  responderPropuesta,
  retomarOportunidad,
} from '@del-campo/api'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'

import type { Resultado } from '@/app/_componentes/Edicion'
import { fechaDeHoy } from '@/lib/criterios'
import { consultar, requireAdmitted } from '@/lib/sesion'

import { MOTIVOS_DE_PAUSA, MOTIVOS_DE_PERDIDA } from './senales'

const texto = (form: FormData, campo: string): string => {
  const valor = form.get(campo)
  return typeof valor === 'string' ? valor.trim() : ''
}

const FECHA = /^\d{4}-\d{2}-\d{2}$/
const esFecha = (valor: string): boolean => FECHA.test(valor) && !Number.isNaN(Date.parse(valor))
const esFutura = (valor: string): boolean => esFecha(valor) && valor > fechaDeHoy()

const uno = <T extends string>(valores: readonly T[], valor: string): T | undefined => valores.find((v) => v === valor)

const FALLO = 'No se pudo guardar. Probá de nuevo.'
const FALTAN = 'Faltan datos o una fecha no es válida. No se guardó.'

const refrescar = (id: string): void => {
  revalidatePath(`/comercial/${id}`)
  revalidatePath('/comercial')
}

/** Corre la escritura; `false` si falló. Las redirecciones de la sesión siguen su camino. */
const guardar = async (id: string, escritura: () => Promise<unknown>): Promise<boolean> => {
  if (!esUuid(id)) return false
  try {
    await consultar(escritura())
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('comercial: no se pudo guardar', error instanceof Error ? error.message : 'error')
    return false
  }
  refrescar(id)
  return true
}

const conAviso = (id: string, aviso: string): never => redirect(`/comercial/${encodeURIComponent(id)}?aviso=${encodeURIComponent(aviso)}`)

/** Guarda y vuelve a la ficha, que muestra la etapa actual. */
const guardarYVolver = async (id: string, escritura: () => Promise<unknown>): Promise<never> =>
  (await guardar(id, escritura)) ? redirect(`/comercial/${id}`) : conAviso(id, FALLO)

export async function tildar(id: string, requisito: string, cumplido: boolean): Promise<Resultado> {
  const principal = await requireAdmitted()
  const ok = await guardar(id, () => marcarRequisitoComercial(principal, id, requisito, { kind: cumplido ? 'CUMPLIDO' : 'PENDIENTE' }, fechaDeHoy()))
  return ok ? { ok } : { ok, error: FALLO }
}

export async function noAplica(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  const kind = texto(form, 'valor') === '1' ? 'NO_APLICA' : 'PENDIENTE'
  if (!(await guardar(id, () => marcarRequisitoComercial(principal, id, texto(form, 'requisito'), { kind }, fechaDeHoy())))) conAviso(id, FALLO)
}

/** Un requisito que se cumple escribiendo un dato. */
export async function guardarDato(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  const answer = texto(form, 'dato')
  const vence = texto(form, 'vence')
  if (answer === '' || (vence !== '' && !esFecha(vence))) conAviso(id, FALTAN)
  const cambio = { kind: 'CUMPLIDO', answer, currentPolicyEndsOn: vence === '' ? null : vence } as const
  if (!(await guardar(id, () => marcarRequisitoComercial(principal, id, texto(form, 'requisito'), cambio, fechaDeHoy())))) conAviso(id, FALLO)
}

export async function contactar(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  const channel = uno(COMMERCIAL_CHANNELS, texto(form, 'canal'))
  const answered = texto(form, 'respondio') === '1'
  const elegida = texto(form, 'cuando')
  const nextContactOn = elegida === 'otra' ? texto(form, 'fecha') : elegida
  const what = texto(form, 'que').slice(0, 1000)
  const goal = texto(form, 'objetivo').slice(0, 200)
  const nextStep = texto(form, 'proximo').slice(0, 200)
  if (channel === undefined || !esFutura(nextContactOn) || nextStep === '' || (answered && (what === '' || goal === ''))) return conAviso(id, FALTAN)
  return guardarYVolver(id, () => anotarContacto(principal, id, { channel, answered, what, goal, nextStep, nextContactOn }))
}

/** El mensaje que la persona manda desde su WhatsApp: Broker OS sólo lo deja anotado. */
export async function anotarWhatsapp(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  const body = texto(form, 'mensaje').slice(0, 1000)
  const nextContactOn = texto(form, 'fecha')
  if (body === '' || !esFutura(nextContactOn)) return conAviso(id, FALTAN)
  const about = texto(form, 'motivo') === 'SEGUIMIENTO_3' ? 'SEGUIMIENTO' : 'OTRO'
  return guardarYVolver(id, () => anotarMensaje(principal, id, { channel: 'WHATSAPP', body, nextContactOn, about, today: fechaDeHoy() }))
}

export async function anotar(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  const nota = texto(form, 'nota')
  if (nota !== '' && !(await guardar(id, () => anotarGestion(principal, id, nota)))) conAviso(id, FALLO)
}

export async function asignar(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  const responsable = texto(form, 'responsable')
  if (!(await guardar(id, () => asignarGestion(principal, id, responsable === '' ? null : responsable)))) conAviso(id, FALLO)
}

export async function responder(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  return guardarYVolver(id, () => responderPropuesta(principal, id, texto(form, 'respuesta') === 'ACEPTO' ? 'ACEPTO' : 'AJUSTE', fechaDeHoy()))
}

export async function pausar(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  const motivo = uno(MOTIVOS_DE_PAUSA, texto(form, 'motivo'))
  const hasta = texto(form, 'fecha')
  if (motivo === undefined || !esFutura(hasta)) return conAviso(id, FALTAN)
  return guardarYVolver(id, () => pausarOportunidad(principal, id, motivo, hasta))
}

export async function retomar(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  return guardarYVolver(id, () => retomarOportunidad(principal, id, fechaDeHoy()))
}

export async function perder(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  const motivo = uno(MOTIVOS_DE_PERDIDA, texto(form, 'motivo'))
  const volver = texto(form, 'fecha')
  if (motivo === undefined || (volver !== '' && !esFutura(volver))) return conAviso(id, FALTAN)
  return guardarYVolver(id, () => perderOportunidad(principal, id, motivo, volver === '' ? null : volver))
}

export async function reabrir(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  return guardarYVolver(id, () => reabrirOportunidad(principal, id, fechaDeHoy()))
}

export async function editarPropuesta(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  const valor = texto(form, 'valor')
  const esValidez = texto(form, 'campo') === 'validez'
  if (esValidez && valor !== '' && !esFecha(valor)) return { ok: false, error: 'La fecha no es válida.' }
  const dato = valor === '' ? null : valor
  const ok = await guardar(id, () => cambiarPropuesta(principal, id, esValidez ? { validUntil: dato } : { proposal: dato }))
  return ok ? { ok } : { ok, error: FALLO }
}

export async function crear(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const coverage = uno(COMMERCIAL_COVERAGES, texto(form, 'cobertura'))
  const origin = uno(COMMERCIAL_ORIGINS, texto(form, 'origen'))
  const nextContactOn = texto(form, 'fecha')
  const parte = texto(form, 'parte')
  const nombre = texto(form, 'nombre')
  if (parte === '' && nombre === '') return { ok: false, error: 'Elegí un cliente de la lista o cargá a alguien nuevo.' }
  if (coverage === undefined || origin === undefined || !esFecha(nextContactOn) || nextContactOn < fechaDeHoy()) return { ok: false, error: FALTAN }
  const persona = texto(form, 'tipo') === 'PERSON'
  let creada
  try {
    creada = await consultar(
      crearOportunidad(
        principal,
        esUuid(parte)
          ? { partyId: parte }
          : {
              nuevo: {
                kind: persona ? 'PERSON' : 'ORGANIZATION',
                name: nombre,
                lastName: persona ? texto(form, 'apellido') : '',
                phone: texto(form, 'telefono'),
                email: texto(form, 'mail'),
                origin: origin === 'WEB' || origin === 'INSTAGRAM' ? origin : 'MANUAL',
              },
            },
        { coverage, origin, nextContactOn },
      ),
    )
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('comercial: no se pudo crear', error instanceof Error ? error.message : 'error')
    return { ok: false, error: FALLO }
  }
  if (!creada.ok) return { ok: false, error: creada.error }
  revalidatePath('/comercial')
  redirect(`/comercial/${creada.id}`)
}

// ── Revisión semanal ──

const guardarRevision = async (cambio: Parameters<typeof guardarRevisionComercial>[2]): Promise<void> => {
  const principal = await requireAdmitted()
  await consultar(guardarRevisionComercial(principal, fechaDeHoy(), cambio))
  revalidatePath('/comercial')
}

/** Suma o saca una de las elegidas; recibe las que se estaban viendo. */
export async function elegirParaRevisar(form: FormData): Promise<void> {
  const vistas = texto(form, 'vistas').split(',').filter(esUuid)
  const sumar = texto(form, 'sumar')
  const sacar = texto(form, 'sacar')
  const ids = [...new Set([...vistas.filter((v) => v !== sacar), ...(esUuid(sumar) ? [sumar] : [])])].slice(0, 5)
  await guardarRevision({ ids })
}

export async function anotarMejora(form: FormData): Promise<void> {
  await guardarRevision({ improvement: texto(form, 'mejora') })
}
