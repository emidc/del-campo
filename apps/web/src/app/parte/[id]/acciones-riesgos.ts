'use server'

// T-0061 — Acciones de la sección Riesgos de la ficha: crear, editar, dar de baja y comentar
// un ítem de las listas. Cada una vuelve a pasar por el guard de sesión y por `conDatos`; la
// base decide. Devuelven `{ ok }` o `{ error }` para que el formulario quede abierto si falla.

import type { ResultadoDeItem } from '@del-campo/api'
import {
  MENSAJE_DE_ITEM,
  RISK_LIST_COLUMNS,
  comentarItemDeRiesgo,
  crearItemDeRiesgo,
  darDeBajaItemDeRiesgo,
  editarCampoDeRiesgo,
  esListaDeRiesgos,
  invitarAlPortal,
  quitarDelPortal,
} from '@del-campo/api'
import { revalidatePath } from 'next/cache'

import type { Resultado } from '@/app/_componentes/Edicion'
import { consultar, requireAdmitted } from '@/lib/sesion'

const texto = (form: FormData, campo: string): string => {
  const valor = form.get(campo)
  return typeof valor === 'string' ? valor : ''
}

const FALLO: Resultado = { ok: false, error: 'No se pudo guardar. Probá de nuevo en un momento.' }
const SIN_LISTA: Resultado = { ok: false, error: 'No se encontró la lista.' }

const responder = async (parte: string, escritura: Promise<ResultadoDeItem>): Promise<Resultado> => {
  let resultado: ResultadoDeItem
  try {
    resultado = await consultar(escritura)
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('riesgos de la ficha: no se pudo guardar', error)
    return FALLO
  }
  if (resultado !== 'guardado') return { ok: false, error: MENSAJE_DE_ITEM[resultado] }
  revalidatePath(`/parte/${parte}`)
  return { ok: true }
}

// Las etiquetas llegan como varias casillas con el mismo nombre: se guardan separadas por coma.
const camposDe = (form: FormData, lista: keyof typeof RISK_LIST_COLUMNS): Record<string, string> =>
  Object.fromEntries(
    RISK_LIST_COLUMNS[lista].map(({ key }) => [
      key,
      form
        .getAll(`campo_${key}`)
        .filter((v) => typeof v === 'string')
        .join(', '),
    ]),
  )

export async function crearItem(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const parte = texto(form, 'parte')
  const lista = texto(form, 'lista')
  if (!esListaDeRiesgos(lista)) return SIN_LISTA
  return responder(parte, crearItemDeRiesgo(principal, parte, lista, texto(form, 'codigo'), camposDe(form, lista)))
}

/** Una sola columna, desde el panel del ítem. Las etiquetas llegan como varias casillas `valor`. */
export async function editarCampoDeItem(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const parte = texto(form, 'parte')
  const lista = texto(form, 'lista')
  if (!esListaDeRiesgos(lista)) return SIN_LISTA
  const valor = form
    .getAll('valor')
    .filter((v) => typeof v === 'string')
    .join(', ')
  return responder(parte, editarCampoDeRiesgo(principal, parte, texto(form, 'item'), lista, texto(form, 'campo'), valor))
}

export async function bajaDeItem(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const parte = texto(form, 'parte')
  return responder(parte, darDeBajaItemDeRiesgo(principal, parte, texto(form, 'item'), texto(form, 'baja') !== 'no'))
}

export async function comentarItem(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const parte = texto(form, 'parte')
  return responder(parte, comentarItemDeRiesgo(principal, parte, texto(form, 'item'), texto(form, 'comentario'), texto(form, 'para_empresa') === 'si'))
}

// T-0064 — Quién de la empresa entra al portal. Sólo un Administrador invita y da de baja:
// la regla la aplica `admin.ts` contra la base.

const RECHAZO_DEL_PORTAL: Readonly<Record<string, string>> = {
  ACTOR_NO_AUTORIZADO: 'Sólo un administrador puede dar acceso al portal.',
  EMAIL_INVALIDO: 'Ese correo no es válido.',
  YA_EXISTE: 'Ese correo ya es de alguien del equipo o de otra empresa.',
  CLIENTE_INEXISTENTE: 'El portal es sólo para empresas.',
  USUARIO_INEXISTENTE: 'Esa persona no tiene acceso a esta empresa.',
}

export async function invitarAlPortalDeEmpresa(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const parte = texto(form, 'parte')
  const motivo = await consultar(invitarAlPortal(principal, parte, texto(form, 'email').trim()))
  if (motivo !== null) return { ok: false, error: RECHAZO_DEL_PORTAL[motivo] ?? 'No se pudo completar.' }
  revalidatePath(`/parte/${parte}`)
  return { ok: true }
}

export async function quitarDelPortalDeEmpresa(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const parte = texto(form, 'parte')
  const motivo = await consultar(quitarDelPortal(principal, parte, texto(form, 'usuario')))
  if (motivo !== null) return { ok: false, error: RECHAZO_DEL_PORTAL[motivo] ?? 'No se pudo completar.' }
  revalidatePath(`/parte/${parte}`)
  return { ok: true }
}
