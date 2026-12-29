'use server'

// Los mails de una oportunidad: se preparan al abrir el modal y salen del Gmail de quien está en
// sesión. Pasan por el guard de sesión y por `conDatos`.

import type { ResultadoDeMailDeOportunidad } from '@del-campo/api'
import { enviarMailDeOportunidad, esPlantillaComercial, prepararMailDeOportunidad } from '@del-campo/api'
import { revalidatePath } from 'next/cache'

import type { MailPreparado, ResultadoDelEnvio } from '@/app/_componentes/ModalDeMail'
import { fechaDeHoy } from '@/lib/criterios'
import { AVISOS_DE_ENVIO, avisoDeRegistro, mailDelFormulario, textoDe } from '@/lib/mail-de-gestion'
import { consultar, requireAdmitted } from '@/lib/sesion'

export async function prepararMail(oportunidad: string, plantilla: string | null): Promise<MailPreparado> {
  const principal = await requireAdmitted()
  try {
    return await consultar(prepararMailDeOportunidad(principal, oportunidad, esPlantillaComercial(plantilla) ? plantilla : null))
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('comercial: no se pudo preparar el mail', error instanceof Error ? error.name : 'error')
    return { estado: 'ERROR' }
  }
}

const AVISOS: Readonly<Record<Exclude<ResultadoDeMailDeOportunidad['estado'], 'ENVIADO'>, string>> = {
  ...AVISOS_DE_ENVIO,
  INEXISTENTE: 'No se encontró la oportunidad.',
  CERRADO: 'La oportunidad está cerrada.',
}

const FECHA = /^\d{4}-\d{2}-\d{2}$/

export async function enviarMail(_previo: ResultadoDelEnvio, form: FormData): Promise<ResultadoDelEnvio> {
  const principal = await requireAdmitted()
  const plantilla = textoDe(form, 'destinatario')
  const oportunidadId = textoDe(form, 'gestion')
  const proximoContacto = textoDe(form, 'proximo')
  const validez = textoDe(form, 'validez')
  if (!esPlantillaComercial(plantilla)) return { ok: false, error: 'Elegí una plantilla.' }
  if (!FECHA.test(proximoContacto) || proximoContacto <= fechaDeHoy() || (validez !== '' && !FECHA.test(validez)))
    return { ok: false, error: 'Revisá la fecha del próximo contacto: tiene que ser posterior a hoy.' }
  try {
    const resultado = await consultar(
      enviarMailDeOportunidad(principal, {
        oportunidadId,
        plantilla,
        proximoContacto,
        validez: validez === '' ? null : validez,
        ...(await mailDelFormulario(form)),
      }),
    )
    if (resultado.estado !== 'ENVIADO') return { ok: false, error: AVISOS[resultado.estado] }
    revalidatePath(`/comercial/${oportunidadId}`)
    revalidatePath('/comercial')
    return {
      ok: true,
      aviso: avisoDeRegistro(resultado.sinRegistrar, {
        CORREO: 'no quedó en los correos de la oportunidad',
        SEGUIMIENTO: 'no se anotó en la historia ni cambió el próximo contacto',
      }),
    }
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('comercial: no se pudo enviar el mail', error instanceof Error ? error.name : 'error')
    return { ok: false, error: AVISOS.INCIERTO }
  }
}
