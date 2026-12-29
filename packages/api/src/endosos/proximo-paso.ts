// El próximo paso de un endoso y sus mails, para revisarlos y enviarlos desde la gestión, como
// en Cauciones. Funciones puras: el paso es el primer requisito pendiente (0080).

import type { EndorsementStage, ServiceCaseEvent, ServiceCaseRequirement, ServiceCaseStatus } from '@del-campo/db'
import { ENDORSEMENT_STAGES } from '@del-campo/db'

import { saludoDe } from '../envios/plantillas.ts'

export const MAILS_DE_ENDOSO = {
  PEDIDO: { que: 'Pedirle el endoso a la compañía', para: 'COMPANIA', paso: 'PEDIDO' },
  RECLAMO: { que: 'Reclamarle el endoso a la compañía', para: 'COMPANIA', paso: 'EMISION' },
  CORRECCION: { que: 'Pedirle una corrección a la compañía', para: 'COMPANIA', paso: 'ENTREGA' },
  ENTREGA: { que: 'Enviarle el endoso al cliente', para: 'CLIENTE', paso: 'ENTREGA' },
} as const satisfies Readonly<Record<string, { que: string; para: 'CLIENTE' | 'COMPANIA'; paso: EndorsementStage }>>
export type MailDeEndoso = keyof typeof MAILS_DE_ENDOSO
export const esMailDeEndoso = (valor: unknown): valor is MailDeEndoso => typeof valor === 'string' && Object.hasOwn(MAILS_DE_ENDOSO, valor)

/** Los que, al salir, cumplen el requisito del paso. */
export const cumpleElPaso = (mail: MailDeEndoso): boolean => mail === 'PEDIDO' || mail === 'ENTREGA'

export interface EndosoParaMail {
  readonly status: ServiceCaseStatus
  readonly title: string
  readonly requirements: readonly ServiceCaseRequirement[]
  readonly events: readonly ServiceCaseEvent[]
  readonly policyNumber: string | null
  readonly solicitud: string | null
  readonly clienteNombre: string | null
  readonly clienteNombreDePila: string | null
}

/** El requisito del paso actual; `null` si está todo cumplido, cerrada o sin pasos (anterior a 0080). */
export const pasoDeEndoso = (g: Pick<EndosoParaMail, 'status' | 'requirements'>): ServiceCaseRequirement | null =>
  g.status === 'CERRADA' ? null : (ENDORSEMENT_STAGES.flatMap((e) => g.requirements.filter((r) => r.stage === e && r.doneAt === null))[0] ?? null)

/** Lo que se anotó al crear la gestión o, sin nota, su nombre. */
export const queSePidio = (g: Pick<EndosoParaMail, 'title' | 'events'>): string => g.events.find((e) => e.kind === 'ALTA')?.body ?? g.title

/** Lo que sale de una nota interna va entre corchetes: el modal no lo deja enviar sin revisar. */
export const mailDeEndoso = (g: EndosoParaMail, mail: MailDeEndoso, cierre: readonly string[]): { readonly asunto: string; readonly cuerpo: string } => {
  const asunto = ['ENDOSO', (g.clienteNombre ?? '').toLocaleUpperCase('es'), g.policyNumber === null ? '' : `/ Póliza ${g.policyNumber}`]
    .filter((x) => x !== '')
    .join(' ')
    .replace(/\s+/g, ' ')
    .slice(0, 200)
  const nombre = MAILS_DE_ENDOSO[mail].para === 'CLIENTE' ? saludoDe(g.clienteNombreDePila, g.clienteNombre) : ''
  const texto = (...lineas: readonly string[]) => ({
    asunto,
    cuerpo: [nombre === '' ? 'Buen día.' : `Hola, ${nombre}.`, '', ...lineas, '', 'Saludos,', ...cierre].join('\n'),
  })
  const cambio = `[revisar: ${queSePidio(g).replace(/[[\]]/g, '').slice(0, 2000)}]`
  const datos = [
    `- Asegurado: ${g.clienteNombre ?? 'sin nombre'}`,
    `- Póliza: ${g.policyNumber ?? '[completar: número]'}`,
    ...(g.solicitud === null ? [] : [`- N.º de solicitud: ${g.solicitud}`]),
  ]
  switch (mail) {
    case 'PEDIDO':
      return texto('Te pedimos este endoso:', '', ...datos, `- Qué cambiar: ${cambio}`, '', '¿Nos pasás el número de solicitud y para cuándo lo vamos a tener? Desde ya, gracias.')
    case 'RECLAMO':
      return texto('Todavía no recibimos este endoso:', '', ...datos, `- Qué pedimos: ${cambio}`, '', '¿Nos confirmás para cuándo lo vamos a tener y si te falta algún dato? Desde ya, gracias.')
    case 'CORRECCION':
      return texto(
        'Controlamos el endoso que nos enviaron y necesitamos que lo corrijan antes de entregarlo:',
        '',
        ...datos,
        '',
        'Qué corregir: [completar: qué dice y qué tiene que decir]',
        '',
        '¿Nos confirmás cuándo lo vamos a tener? Desde ya, gracias.',
      )
    case 'ENTREGA':
      return texto(
        `Te envío adjunto el endoso${g.policyNumber === null ? '' : ` de tu póliza ${g.policyNumber}`} con el cambio que pediste: ${cambio}`,
        '',
        'Por favor, revisá que esté todo bien. Cualquier duda, respondé este mail.',
      )
  }
}
