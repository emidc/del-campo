'use server'

// El mail del próximo paso de un siniestro: se prepara al abrir el modal y sale del Gmail de
// quien está en sesión. Pasan por el guard de sesión y por `conDatos`.

import type { DestinatarioDeSiniestro, MailAparte, MailDeSiniestro, ResultadoDeMailDeSiniestro } from '@del-campo/api'
import { enviarMailDeSiniestro, esDestinatarioDeSiniestro, esMailAparte, prepararMailDeSiniestro } from '@del-campo/api'
import { revalidatePath } from 'next/cache'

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
  SIN_CONFIGURAR: 'El envío por mail no está disponible.',
  SIN_CONECTAR: 'Para enviar, conectá tu Gmail en Comunicación.',
  RECONECTAR: 'Reconectá tu Gmail en Comunicación y aceptá el permiso para enviar.',
  INEXISTENTE: 'No se encontró el siniestro.',
  CERRADO: 'El siniestro está cerrado.',
  DESTINATARIO: 'Revisá los destinatarios: hace falta al menos uno, hasta 10, y cada uno con la forma nombre@dominio.com.',
  TEXTO: 'Revisá el asunto (una línea, hasta 200 caracteres) y el texto.',
  ADJUNTOS: 'Los adjuntos suman más de 4 MB. Sacá alguno o pasá un enlace de Drive en el texto.',
  ERROR: 'Gmail no aceptó el mail y no salió. Probá de nuevo.',
  INCIERTO: 'Gmail no confirmó el envío y puede haber salido. Antes de volver a enviarlo, fijate en tus Enviados de Gmail.',
  REMITENTE: 'La dirección elegida en «De» ya no está en tu Gmail. Cerrá y volvé a abrir el envío.',
}

/** El mail salió y algo no quedó registrado: qué falta anotar, sin invitar a enviarlo otra vez. */
const avisoDeRegistro = (falta: readonly ('CORREO' | 'SEGUIMIENTO')[]): string | null => {
  if (falta.length === 0) return null
  const que = [
    ...(falta.includes('CORREO') ? ['no quedó en los correos del siniestro'] : []),
    ...(falta.includes('SEGUIMIENTO') ? ['no se actualizó el último contacto ni se marcó ningún requisito'] : []),
  ].join(' y ')
  return `El mail salió: no lo envíes de nuevo. En Broker OS ${que}. Lo encontrás en tus Enviados de Gmail.`
}

export type ResultadoDelMailDelPaso = null | { readonly ok: true; readonly aviso: string | null } | { readonly ok: false; readonly error: string }

export async function enviarMailDelPaso(_previo: ResultadoDelMailDelPaso, form: FormData): Promise<ResultadoDelMailDelPaso> {
  const principal = await requireAdmitted()
  const texto = (campo: string): string => {
    const valor = form.get(campo)
    return typeof valor === 'string' ? valor : ''
  }
  const destinatario = texto('destinatario')
  if (!esDestinatarioDeSiniestro(destinatario)) return { ok: false, error: AVISOS.DESTINATARIO }
  const siniestroId = texto('siniestro')
  const archivos = form.getAll('adjuntos').filter((a): a is File => a instanceof File && a.size > 0)
  try {
    const adjuntos = await Promise.all(
      archivos.map(async (a) => ({ nombre: a.name, tipo: a.type, contenido: Buffer.from(await a.arrayBuffer()) })),
    )
    const resultado = await consultar(
      enviarMailDeSiniestro(principal, {
        siniestroId,
        destinatario,
        para: form.getAll('para').filter((d): d is string => typeof d === 'string'),
        asunto: texto('asunto'),
        cuerpo: texto('cuerpo'),
        de: texto('de'),
        conFirma: texto('firma') === 'gmail',
        adjuntos,
        cumplir: texto('cumplir') === '' ? null : texto('cumplir'),
      }),
    )
    if (resultado.estado !== 'ENVIADO') return { ok: false, error: AVISOS[resultado.estado] }
    revalidatePath(`/siniestros/${siniestroId}`)
    return { ok: true, aviso: avisoDeRegistro(resultado.sinRegistrar) }
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('siniestros: no se pudo enviar el mail', error instanceof Error ? error.name : 'error')
    return { ok: false, error: AVISOS.INCIERTO }
  }
}
