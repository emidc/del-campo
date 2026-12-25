'use server'

// El mail del próximo paso de un siniestro: se prepara al abrir el modal y sale del Gmail de
// quien está en sesión. Pasan por el guard de sesión y por `conDatos`.

import type { DestinatarioDeSiniestro, MailAparte, MailDeSiniestro, ResultadoDeMailDeSiniestro } from '@del-campo/api'
import { enviarMailDeSiniestro, esDestinatarioDeSiniestro, esMailAparte, prepararMailDeSiniestro } from '@del-campo/api'
import { revalidatePath } from 'next/cache'

import type { ResultadoDelEnvio } from '@/app/_componentes/ModalDeMail'
import { AVISOS_DE_ENVIO, avisoDeRegistro, mailDelFormulario, textoDe } from '@/lib/mail-de-gestion'
import { consultar, requireAdmitted } from '@/lib/sesion'

export type MailDeSiniestroPreparado = MailDeSiniestro | { readonly estado: 'ERROR' }

export async function prepararMailDelPaso(
  siniestro: string,
  para: DestinatarioDeSiniestro | null,
  aparte: MailAparte | null,
): Promise<MailDeSiniestroPreparado> {
  const principal = await requireAdmitted()
  try {
    return await consultar(prepararMailDeSiniestro(principal, siniestro, para, esMailAparte(aparte) ? aparte : null))
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('siniestros: no se pudo preparar el mail', error instanceof Error ? error.name : 'error')
    return { estado: 'ERROR' }
  }
}

const AVISOS: Readonly<Record<Exclude<ResultadoDeMailDeSiniestro['estado'], 'ENVIADO'>, string>> = {
  ...AVISOS_DE_ENVIO,
  INEXISTENTE: 'No se encontró el siniestro.',
  CERRADO: 'El siniestro está cerrado.',
}

export async function enviarMailDelPaso(_previo: ResultadoDelEnvio, form: FormData): Promise<ResultadoDelEnvio> {
  const principal = await requireAdmitted()
  const destinatario = textoDe(form, 'destinatario')
  if (!esDestinatarioDeSiniestro(destinatario)) return { ok: false, error: AVISOS.DESTINATARIO }
  const siniestroId = textoDe(form, 'gestion')
  try {
    const resultado = await consultar(enviarMailDeSiniestro(principal, { siniestroId, destinatario, ...(await mailDelFormulario(form)) }))
    if (resultado.estado !== 'ENVIADO') return { ok: false, error: AVISOS[resultado.estado] }
    revalidatePath(`/siniestros/${siniestroId}`)
    return {
      ok: true,
      aviso: avisoDeRegistro(resultado.sinRegistrar, {
        CORREO: 'no quedó en los correos del siniestro',
        SEGUIMIENTO: 'no se actualizó el último contacto ni se marcó ningún requisito',
      }),
    }
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('siniestros: no se pudo enviar el mail', error instanceof Error ? error.name : 'error')
    return { ok: false, error: AVISOS.INCIERTO }
  }
}
