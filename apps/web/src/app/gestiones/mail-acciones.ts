'use server'

// El mail del próximo paso de una renovación, una caución o un endoso: se prepara al abrir el modal y sale del Gmail de
// quien está en sesión. Pasan por el guard de sesión y por `conDatos`.

import type {
  MailAparteDeCaucion,
  MailAparteDeRenovacion,
  MailDeEndoso,
  MailDeEndosoPreparado,
  MailDePasoDeCaucion,
  MailDePasoDeRenovacion,
  ResultadoDeMailDeRenovacion,
} from '@del-campo/api'
import {
  enviarMailDeEndoso,
  enviarMailDePasoDeCaucion,
  enviarMailDePasoDeRenovacion,
  esDestinatarioDeCaucion,
  esDestinatarioDeRenovacion,
  esMailAparteDeCaucion,
  esMailAparteDeRenovacion,
  esMailDeEndoso,
  prepararMailDeEndoso,
  prepararMailDePasoDeCaucion,
  prepararMailDePasoDeRenovacion,
  prepararReclamoDePoliza,
} from '@del-campo/api'
import { revalidatePath } from 'next/cache'

import type { ResultadoDelEnvio } from '@/app/_componentes/ModalDeMail'
import { AVISOS_DE_ENVIO, avisoDeRegistro, mailDelFormulario, textoDe } from '@/lib/mail-de-gestion'
import { consultar, requireAdmitted } from '@/lib/sesion'

export async function prepararMailDeLaRenovacion(
  gestion: string,
  para: string | null,
  aparte: MailAparteDeRenovacion | null,
): Promise<MailDePasoDeRenovacion | { readonly estado: 'ERROR' }> {
  const principal = await requireAdmitted()
  try {
    return await consultar(
      prepararMailDePasoDeRenovacion(principal, gestion, esDestinatarioDeRenovacion(para) ? para : null, esMailAparteDeRenovacion(aparte) ? aparte : null),
    )
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('renovaciones: no se pudo preparar el mail', error instanceof Error ? error.name : 'error')
    return { estado: 'ERROR' }
  }
}

export async function prepararReclamo(gestion: string, claves: readonly string[]): Promise<MailDePasoDeRenovacion | { readonly estado: 'ERROR' }> {
  const principal = await requireAdmitted()
  try {
    return await consultar(prepararReclamoDePoliza(principal, gestion, claves.slice(0, 300)))
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('renovaciones: no se pudo preparar el reclamo', error instanceof Error ? error.name : 'error')
    return { estado: 'ERROR' }
  }
}

const AVISOS: Readonly<Record<Exclude<ResultadoDeMailDeRenovacion['estado'], 'ENVIADO'>, string>> = {
  ...AVISOS_DE_ENVIO,
  INEXISTENTE: 'No se encontró la gestión.',
  CERRADO: 'La gestión está cerrada.',
}

export async function enviarMailDeLaRenovacion(_previo: ResultadoDelEnvio, form: FormData): Promise<ResultadoDelEnvio> {
  return enviar(form)
}

/** El reclamo por la póliza nueva: además del mail, deja en la historia qué se reclamó y pasa a esperar a la compañía. */
export async function enviarReclamo(claves: readonly string[], _previo: ResultadoDelEnvio, form: FormData): Promise<ResultadoDelEnvio> {
  return enviar(form, claves.slice(0, 300))
}

async function enviar(form: FormData, reclamar?: readonly string[]): Promise<ResultadoDelEnvio> {
  const principal = await requireAdmitted()
  const gestionId = textoDe(form, 'gestion')
  try {
    const resultado = await consultar(enviarMailDePasoDeRenovacion(principal, { gestionId, ...(await mailDelFormulario(form)), ...(reclamar === undefined ? {} : { reclamar }) }))
    if (resultado.estado !== 'ENVIADO') return { ok: false, error: AVISOS[resultado.estado] }
    revalidatePath(`/gestiones/${gestionId}`)
    revalidatePath('/renovaciones')
    return {
      ok: true,
      aviso: avisoDeRegistro(resultado.sinRegistrar, {
        CORREO: 'no quedó en los correos de la gestión',
        SEGUIMIENTO: reclamar === undefined ? 'no se marcó ningún requisito' : 'no quedó anotado el reclamo en la gestión',
      }),
    }
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('renovaciones: no se pudo enviar el mail', error instanceof Error ? error.name : 'error')
    return { ok: false, error: AVISOS.INCIERTO }
  }
}

export async function prepararMailDeLaCaucion(
  gestion: string,
  para: string | null,
  aparte: MailAparteDeCaucion | null,
): Promise<MailDePasoDeCaucion | { readonly estado: 'ERROR' }> {
  const principal = await requireAdmitted()
  try {
    return await consultar(
      prepararMailDePasoDeCaucion(principal, gestion, esDestinatarioDeCaucion(para) ? para : null, esMailAparteDeCaucion(aparte) ? aparte : null),
    )
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('cauciones: no se pudo preparar el mail', error instanceof Error ? error.name : 'error')
    return { estado: 'ERROR' }
  }
}

/** Con `aparte` en CORRECCION, además del mail la póliza vuelve a Emisión, a esperar la corregida. */
export async function enviarMailDeLaCaucion(aparte: MailAparteDeCaucion | null, _previo: ResultadoDelEnvio, form: FormData): Promise<ResultadoDelEnvio> {
  const principal = await requireAdmitted()
  const gestionId = textoDe(form, 'gestion')
  try {
    const resultado = await consultar(enviarMailDePasoDeCaucion(principal, { gestionId, ...(await mailDelFormulario(form)), corregir: aparte === 'CORRECCION' }))
    if (resultado.estado !== 'ENVIADO') return { ok: false, error: AVISOS[resultado.estado] }
    revalidatePath(`/gestiones/${gestionId}`)
    revalidatePath('/gestiones')
    return {
      ok: true,
      aviso: avisoDeRegistro(resultado.sinRegistrar, {
        CORREO: 'no quedó en los correos de la gestión',
        SEGUIMIENTO: aparte === 'CORRECCION' ? 'la gestión no volvió a Emisión' : 'no se marcó ningún requisito',
      }),
    }
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('cauciones: no se pudo enviar el mail', error instanceof Error ? error.name : 'error')
    return { ok: false, error: AVISOS.INCIERTO }
  }
}

export async function prepararMailDelEndoso(gestion: string, mail: MailDeEndoso): Promise<MailDeEndosoPreparado | { readonly estado: 'ERROR' }> {
  const principal = await requireAdmitted()
  if (!esMailDeEndoso(mail)) return { estado: 'NO_CORRESPONDE' }
  try {
    return await consultar(prepararMailDeEndoso(principal, gestion, mail))
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('endosos: no se pudo preparar el mail', error instanceof Error ? error.name : 'error')
    return { estado: 'ERROR' }
  }
}

/** El pedido y la entrega cumplen su paso; la corrección lo devuelve a Emisión. */
export async function enviarMailDelEndoso(mail: MailDeEndoso, _previo: ResultadoDelEnvio, form: FormData): Promise<ResultadoDelEnvio> {
  const principal = await requireAdmitted()
  const gestionId = textoDe(form, 'gestion')
  const cambio = { ok: false, error: 'La gestión cambió y este mail ya no corresponde. Cerrá y mirá el próximo paso.' } as const
  if (!esMailDeEndoso(mail)) return cambio
  try {
    const resultado = await consultar(enviarMailDeEndoso(principal, { gestionId, mail, ...(await mailDelFormulario(form)) }))
    if (resultado.estado === 'NO_CORRESPONDE') return cambio
    if (resultado.estado !== 'ENVIADO') return { ok: false, error: AVISOS[resultado.estado] }
    revalidatePath(`/gestiones/${gestionId}`)
    revalidatePath('/gestiones')
    return {
      ok: true,
      aviso: avisoDeRegistro(resultado.sinRegistrar, { CORREO: 'no quedó en los correos de la gestión', SEGUIMIENTO: 'el paso no cambió' }),
    }
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('endosos: no se pudo enviar el mail', error instanceof Error ? error.name : 'error')
    return { ok: false, error: AVISOS.INCIERTO }
  }
}
