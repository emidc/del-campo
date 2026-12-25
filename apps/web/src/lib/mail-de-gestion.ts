// Lo común de las acciones que envían el mail de un siniestro o de una renovación: leer el
// formulario del modal y traducir el resultado a un aviso para la persona.

import type { ResultadoDeMailDeRenovacion, ResultadoDeMailDeSiniestro } from '@del-campo/api'

type Fallido = Exclude<(ResultadoDeMailDeRenovacion | ResultadoDeMailDeSiniestro)['estado'], 'ENVIADO'>

export const AVISOS_DE_ENVIO: Readonly<Record<Exclude<Fallido, 'INEXISTENTE' | 'CERRADO'>, string>> = {
  SIN_CONFIGURAR: 'El envío por mail no está disponible.',
  SIN_CONECTAR: 'Para enviar, conectá tu Gmail en Comunicación.',
  RECONECTAR: 'Reconectá tu Gmail en Comunicación y aceptá el permiso para enviar.',
  DESTINATARIO: 'Revisá los destinatarios: hace falta al menos uno, hasta 10, y cada uno con la forma nombre@dominio.com.',
  TEXTO: 'Revisá el asunto (una línea, hasta 200 caracteres) y el texto.',
  ADJUNTOS: 'Los adjuntos suman más de 4 MB. Sacá alguno o pasá un enlace de Drive en el texto.',
  ERROR: 'Gmail no aceptó el mail y no salió. Probá de nuevo.',
  INCIERTO: 'Gmail no confirmó el envío y puede haber salido. Antes de volver a enviarlo, fijate en tus Enviados de Gmail.',
  REMITENTE: 'La dirección elegida en «De» ya no está en tu Gmail. Cerrá y volvé a abrir el envío.',
}

export const textoDe = (form: FormData, campo: string): string => {
  const valor = form.get(campo)
  return typeof valor === 'string' ? valor : ''
}

/** El mail que se escribió en el modal, con sus adjuntos ya leídos. */
export const mailDelFormulario = async (form: FormData) => ({
  para: form.getAll('para').filter((d): d is string => typeof d === 'string'),
  asunto: textoDe(form, 'asunto'),
  cuerpo: textoDe(form, 'cuerpo'),
  de: textoDe(form, 'de'),
  conFirma: textoDe(form, 'firma') === 'gmail',
  cumplir: textoDe(form, 'cumplir') === '' ? null : textoDe(form, 'cumplir'),
  adjuntos: await Promise.all(
    form
      .getAll('adjuntos')
      .filter((a): a is File => a instanceof File && a.size > 0)
      .map(async (a) => ({ nombre: a.name, tipo: a.type, contenido: Buffer.from(await a.arrayBuffer()) })),
  ),
})

/** El mail salió y algo no quedó registrado: qué falta anotar, sin invitar a enviarlo otra vez. */
export const avisoDeRegistro = (
  falta: readonly ('CORREO' | 'SEGUIMIENTO')[],
  frases: Readonly<Record<'CORREO' | 'SEGUIMIENTO', string>>,
): string | null =>
  falta.length === 0
    ? null
    : `El mail salió: no lo envíes de nuevo. En Broker OS ${falta.map((f) => frases[f]).join(' y ')}. Lo encontrás en tus Enviados de Gmail.`
