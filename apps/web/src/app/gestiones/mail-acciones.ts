'use server'

// El mail del próximo paso de una renovación: se prepara al abrir el modal y sale del Gmail de
// quien está en sesión. Pasan por el guard de sesión y por `conDatos`.

import type { MailAparteDeRenovacion, MailDePasoDeRenovacion, ResultadoDeMailDeRenovacion } from '@del-campo/api'
import {
  enviarMailDePasoDeRenovacion,
  esDestinatarioDeRenovacion,
  esMailAparteDeRenovacion,
  prepararMailDePasoDeRenovacion,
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

const AVISOS: Readonly<Record<Exclude<ResultadoDeMailDeRenovacion['estado'], 'ENVIADO'>, string>> = {
  ...AVISOS_DE_ENVIO,
  INEXISTENTE: 'No se encontró la gestión.',
  CERRADO: 'La gestión está cerrada.',
}

export async function enviarMailDeLaRenovacion(_previo: ResultadoDelEnvio, form: FormData): Promise<ResultadoDelEnvio> {
  const principal = await requireAdmitted()
  const gestionId = textoDe(form, 'gestion')
  try {
    const resultado = await consultar(enviarMailDePasoDeRenovacion(principal, { gestionId, ...(await mailDelFormulario(form)) }))
    if (resultado.estado !== 'ENVIADO') return { ok: false, error: AVISOS[resultado.estado] }
    revalidatePath(`/gestiones/${gestionId}`)
    revalidatePath('/renovaciones')
    return {
      ok: true,
      aviso: avisoDeRegistro(resultado.sinRegistrar, {
        CORREO: 'no quedó en los correos de la gestión',
        SEGUIMIENTO: 'no se marcó ningún requisito',
      }),
    }
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('renovaciones: no se pudo enviar el mail', error instanceof Error ? error.name : 'error')
    return { ok: false, error: AVISOS.INCIERTO }
  }
}
