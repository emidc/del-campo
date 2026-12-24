// El próximo paso de un siniestro y el mail que lo mueve, para que el responsable lo revise,
// lo corrija y lo envíe desde la ficha (pedido de Emiliano, 24/12/2026). Funciones puras: el
// paso sale del primer requisito pendiente de la etapa actual y del plazo de la compañía.
// Los textos son la primera versión: se ajustan con el análisis de los mails de Manuel y de
// Pilar.

import type { ClaimDetail, ClaimStage } from '@del-campo/db'
import { CLAIM_EVENT_TYPE_LABELS, CLAIM_STAGE_LABELS, DOCUMENTATION_DELIVERED_REQUIREMENT, INSURER_RESPONSE_REQUIREMENT } from '@del-campo/db'

import { esperaPronunciamiento, plazoSugerido } from '../agenda/agendar.ts'
import { fechaCorta, saludoDe } from '../envios/plantillas.ts'

/** A quién se le escribe en esta primera etapa: el asegurado, el gestor que asignó la compañía o el liquidador. */
export const DESTINATARIOS_DE_SINIESTRO = ['ASEGURADO', 'GESTOR', 'LIQUIDADOR'] as const
export type DestinatarioDeSiniestro = (typeof DESTINATARIOS_DE_SINIESTRO)[number]

export const NOMBRES_DE_DESTINATARIO: Readonly<Record<DestinatarioDeSiniestro, string>> = {
  ASEGURADO: 'Asegurado',
  GESTOR: 'Gestor de la compañía',
  LIQUIDADOR: 'Liquidador',
}

export const esDestinatarioDeSiniestro = (valor: unknown): valor is DestinatarioDeSiniestro =>
  typeof valor === 'string' && (DESTINATARIOS_DE_SINIESTRO as readonly string[]).includes(valor)

/** Qué hay que hacer y a quién escribirle. */
export interface ProximoPaso {
  /** Lo que hay que hacer, en una frase: «Presentar la denuncia a la compañía». */
  readonly que: string
  readonly para: DestinatarioDeSiniestro
  /** El requisito pendiente que lo motiva; `null` si no hay ninguno. */
  readonly requisito: { readonly id: string; readonly nombre: string } | null
  /** Enviar el mail cumple el requisito (por ejemplo, «Pedido de documentación enviado»): el modal ofrece tildarlo. */
  readonly cumpleAlEnviar: boolean
  /** Venció el plazo de la compañía para pronunciarse (art. 56, Ley 17.418). */
  readonly plazoVencido: boolean
}

type Siniestro = Pick<
  ClaimDetail,
  | 'stage'
  | 'status'
  | 'documentationCompleteAt'
  | 'insurerResponded'
  | 'claimNumber'
  | 'policyNumber'
  | 'insurerName'
  | 'partyName'
  | 'partyFirstName'
  | 'eventType'
  | 'occurredOn'
  | 'location'
  | 'narrative'
  | 'case'
>

/** Lo que se sabe de cada paso de fábrica (los requisitos de `0053_siniestros.sql`). */
interface Plantilla {
  readonly que: string
  readonly para: DestinatarioDeSiniestro | 'LIQUIDADOR_O_GESTOR'
  readonly cumpleAlEnviar: boolean
}

const PASOS: Readonly<Record<string, Plantilla>> = {
  'Contacto del asegurado verificado': { que: 'Confirmarle al asegurado que recibimos el aviso', para: 'ASEGURADO', cumpleAlEnviar: false },
  'Cobertura financiera verificada': { que: 'Confirmar con la compañía que la póliza está al día', para: 'GESTOR', cumpleAlEnviar: false },
  'Denuncia presentada a la compañía': { que: 'Presentar la denuncia a la compañía', para: 'GESTOR', cumpleAlEnviar: true },
  'Pedido de documentación enviado al asegurado': { que: 'Pedirle la documentación al asegurado', para: 'ASEGURADO', cumpleAlEnviar: true },
  'Fotos o constancias del daño': { que: 'Pedirle al asegurado las fotos del daño', para: 'ASEGURADO', cumpleAlEnviar: false },
  'Presupuesto o detalle de daños': { que: 'Pedirle al asegurado el presupuesto', para: 'ASEGURADO', cumpleAlEnviar: false },
  [DOCUMENTATION_DELIVERED_REQUIREMENT]: { que: 'Entregar la documentación completa', para: 'LIQUIDADOR_O_GESTOR', cumpleAlEnviar: true },
  'Inspección o peritaje realizado': { que: 'Coordinar la inspección', para: 'LIQUIDADOR_O_GESTOR', cumpleAlEnviar: false },
  [INSURER_RESPONSE_REQUIREMENT]: { que: 'Pedir la liquidación', para: 'LIQUIDADOR_O_GESTOR', cumpleAlEnviar: false },
  'Liquidación aceptada por el asegurado': { que: 'Pasarle la liquidación al asegurado', para: 'ASEGURADO', cumpleAlEnviar: false },
  'Indemnización transferida por la compañía': { que: 'Pedir la fecha de pago', para: 'GESTOR', cumpleAlEnviar: false },
  'Asegurado recibió la indemnización': { que: 'Confirmar con el asegurado que cobró', para: 'ASEGURADO', cumpleAlEnviar: false },
}

const pendientes = (s: Siniestro, etapa: ClaimStage) => s.case.requirements.filter((r) => r.stage === etapa && r.doneAt === null)

/** Si venció el plazo de la compañía: documentación entregada hace más de 30 días y sin liquidación ni rechazo. */
export const plazoVencido = (s: Pick<Siniestro, 'stage' | 'status' | 'documentationCompleteAt' | 'insurerResponded'>, hoy: string): boolean =>
  s.status !== 'CERRADA' &&
  esperaPronunciamiento(s.stage) &&
  s.documentationCompleteAt !== null &&
  !s.insurerResponded &&
  plazoSugerido(s.documentationCompleteAt, hoy) < hoy

/**
 * El próximo paso: con el plazo de la compañía vencido, reclamarle; si no, el primer requisito
 * pendiente de la etapa actual; sin pendientes, contarle al asegurado cómo va. `liquidador`
 * dice si hay un liquidador entre los interlocutores: los pasos de la compañía van a él.
 * Un siniestro cerrado no tiene próximo paso.
 */
export const proximoPaso = (s: Siniestro, hoy: string, liquidador: boolean): ProximoPaso | null => {
  if (s.status === 'CERRADA') return null
  const aLaCompania: DestinatarioDeSiniestro = liquidador ? 'LIQUIDADOR' : 'GESTOR'
  const vencido = plazoVencido(s, hoy)
  const [primero] = pendientes(s, s.stage)
  if (vencido) {
    const respuesta = s.case.requirements.find((r) => r.name === INSURER_RESPONSE_REQUIREMENT && r.doneAt === null)
    return {
      que: 'Reclamar la respuesta de la compañía: venció su plazo',
      para: aLaCompania,
      requisito: respuesta === undefined ? null : { id: respuesta.id, nombre: respuesta.name },
      cumpleAlEnviar: false,
      plazoVencido: true,
    }
  }
  if (primero === undefined)
    return { que: 'Contarle al asegurado cómo va el siniestro', para: 'ASEGURADO', requisito: null, cumpleAlEnviar: false, plazoVencido: false }
  const plantilla = PASOS[primero.name]
  return {
    que: plantilla?.que ?? `Pedirle al asegurado: ${primero.name}`,
    para: plantilla === undefined ? 'ASEGURADO' : plantilla.para === 'LIQUIDADOR_O_GESTOR' ? aLaCompania : plantilla.para,
    requisito: { id: primero.id, nombre: primero.name },
    cumpleAlEnviar: plantilla?.cumpleAlEnviar ?? false,
    plazoVencido: false,
  }
}

/** Lo que el mail necesita además del siniestro. */
export interface DatosDelMail {
  readonly hoy: string
  /** El nombre del interlocutor al que se le escribe (gestor o liquidador); `null` si no se sabe. */
  readonly nombre: string | null
  /** Lo que va después de «Saludos,»: el nombre de quien envía y Del Campo Broker, o nada si abajo va su firma de Gmail. */
  readonly cierre: readonly string[]
}

const pila = (nombre: string | null): string => (nombre ?? '').trim().split(/\s+/)[0] ?? ''

/** «siniestro de choque», o sólo «siniestro» si no tiene tipo. */
const evento = (s: Siniestro): string =>
  s.eventType === null || s.eventType === 'OTROS' ? 'siniestro' : `siniestro de ${CLAIM_EVENT_TYPE_LABELS[s.eventType].toLocaleLowerCase('es')}`

/** Los datos que la compañía necesita para ubicar el siniestro, uno por línea. */
const referencia = (s: Siniestro): string[] =>
  [
    `• Asegurado: ${s.partyName ?? 'sin nombre'}`,
    s.policyNumber === null ? null : `• Póliza: ${s.policyNumber}`,
    s.claimNumber === null ? null : `• Siniestro n.º: ${s.claimNumber}`,
    s.occurredOn === null ? null : `• Fecha del hecho: ${fechaCorta(s.occurredOn)}`,
    s.location === null ? null : `• Lugar: ${s.location}`,
  ].filter((l) => l !== null)

/** «Siniestro 12345 · Póliza 678 · Pérez»: el asunto con el que la compañía lo encuentra. */
const asuntoDeCompania = (s: Siniestro, que: string): string =>
  [
    s.claimNumber === null ? 'Siniestro' : `Siniestro ${s.claimNumber}`,
    s.policyNumber === null ? null : `Póliza ${s.policyNumber}`,
    s.partyName,
  ]
    .filter((p) => p !== null && p !== '')
    .join(' · ') + ` — ${que}`

const conCierre = (lineas: readonly string[], cierre: readonly string[]): string => [...lineas, '', 'Saludos,', ...cierre].join('\n')

/** El texto de un pedido de documentación: lo que falta de Documentación, como lista. */
const loQueFalta = (s: Siniestro): string[] => {
  const docs = pendientes(s, 'DOCUMENTACION')
    .map((r) => r.name)
    .filter((n) => n !== DOCUMENTATION_DELIVERED_REQUIREMENT && n !== 'Pedido de documentación enviado al asegurado')
  return (docs.length === 0 ? ['Fotos o constancias del daño', 'Presupuesto o detalle de daños'] : docs).map((n) => `• ${n}`)
}

/**
 * El mail del paso para el destinatario elegido. Si se elige otro destinatario que el del
 * paso, va un pedido de novedades (a la compañía) o cómo va el siniestro (al asegurado).
 */
export const mailDelPaso = (
  s: Siniestro,
  paso: ProximoPaso,
  para: DestinatarioDeSiniestro,
  d: DatosDelMail,
): { readonly asunto: string; readonly cuerpo: string } => {
  const requisito = paso.requisito?.nombre ?? null
  const etapa = CLAIM_STAGE_LABELS[s.stage]
  if (para === 'ASEGURADO') {
    const saludo = saludoDe(s.partyFirstName, s.partyName)
    const hola = saludo === '' ? 'Hola:' : `Hola, ${saludo}:`
    const tu = `tu ${evento(s)}${s.insurerName === null ? '' : ` con ${s.insurerName}`}`
    const asunto = (que: string) => `Tu siniestro${s.claimNumber === null ? '' : ` n.º ${s.claimNumber}`}: ${que}`
    const propio = paso.para === 'ASEGURADO' && !paso.plazoVencido
    if (propio && requisito === 'Contacto del asegurado verificado')
      return {
        asunto: asunto('recibimos el aviso'),
        cuerpo: conCierre(
          [
            hola,
            '',
            `Recibimos el aviso de ${tu}${s.occurredOn === null ? '' : ` del ${fechaCorta(s.occurredOn)}`} y ya lo estamos gestionando.`,
            '',
            '¿Me confirmás un teléfono para comunicarnos y me contás brevemente qué pasó? Con eso hacemos la denuncia a la compañía.',
          ],
          d.cierre,
        ),
      }
    if (propio && (requisito === 'Pedido de documentación enviado al asegurado' || requisito === 'Fotos o constancias del daño' || requisito === 'Presupuesto o detalle de daños'))
      return {
        asunto: asunto(requisito === 'Pedido de documentación enviado al asegurado' ? 'documentación que necesitamos' : 'nos falta documentación'),
        cuerpo: conCierre(
          [
            hola,
            '',
            `Para seguir con ${tu}, la compañía necesita:`,
            '',
            ...loQueFalta(s),
            '',
            'Podés responder este mail con los archivos adjuntos. Cuando los tengamos, se los presentamos a la compañía.',
          ],
          d.cierre,
        ),
      }
    if (propio && requisito === 'Liquidación aceptada por el asegurado')
      return {
        asunto: asunto('propuesta de liquidación'),
        cuerpo: conCierre(
          [
            hola,
            '',
            `La compañía nos envió la propuesta de liquidación de ${tu}. Te la paso para que la revises.`,
            '',
            'Si estás de acuerdo, respondeme este mail y avanzamos con el pago. Si algo no te cierra, lo vemos juntos antes de responderle a la compañía.',
          ],
          d.cierre,
        ),
      }
    if (propio && requisito === 'Asegurado recibió la indemnización')
      return {
        asunto: asunto('¿te llegó el pago?'),
        cuerpo: conCierre(
          [hola, '', `La compañía nos informó que transfirió la indemnización de ${tu}. ¿Me confirmás si ya te llegó?`],
          d.cierre,
        ),
      }
    if (propio && requisito !== null)
      return {
        asunto: asunto('nos falta un dato'),
        cuerpo: conCierre([hola, '', `Para seguir con ${tu}, necesitamos: ${requisito}.`, '', '¿Nos lo podés enviar respondiendo este mail?'], d.cierre),
      }
    const espera =
      s.status === 'ESPERANDO_COMPANIA'
        ? 'Estamos esperando la respuesta de la compañía y te avisamos apenas la tengamos.'
        : s.status === 'ESPERANDO_CLIENTE'
          ? 'Para seguir, necesitamos lo que te pedimos.'
          : 'Lo estamos gestionando nosotros.'
    return {
      asunto: asunto('cómo va'),
      cuerpo: conCierre([hola, '', `Te cuento cómo va ${tu}: está en la etapa de ${etapa}. ${espera}`, '', 'Cualquier duda, escribime.'], d.cierre),
    }
  }

  const nombre = pila(d.nombre)
  const hola = nombre === '' ? 'Hola, ¿cómo estás?' : `Hola, ${nombre}, ¿cómo estás?`
  // Un paso de la compañía vale igual para el gestor o el liquidador.
  const propio = paso.para !== 'ASEGURADO'
  const datos = ['', ...referencia(s)]
  if (paso.plazoVencido && s.documentationCompleteAt !== null)
    return {
      asunto: asuntoDeCompania(s, 'pedido de pronunciamiento'),
      cuerpo: conCierre(
        [
          hola,
          '',
          `Te escribo por el siguiente siniestro, cuya documentación completa entregamos el ${fechaCorta(s.documentationCompleteAt)}:`,
          ...datos,
          '',
          `Ya pasaron los 30 días que tiene la compañía para pronunciarse (art. 56, Ley 17.418) y todavía no tenemos respuesta. ¿Me podés informar el estado y cuándo tendremos la liquidación?`,
        ],
        d.cierre,
      ),
    }
  if (propio && requisito === 'Cobertura financiera verificada')
    return {
      asunto: asuntoDeCompania(s, 'consulta de cobertura'),
      cuerpo: conCierre([hola, '', '¿Me confirmás que la siguiente póliza estaba vigente y al día con los pagos a la fecha del hecho?', ...datos], d.cierre),
    }
  if (propio && requisito === 'Denuncia presentada a la compañía')
    return {
      asunto: asuntoDeCompania(s, 'denuncia de siniestro'),
      cuerpo: conCierre(
        [
          hola,
          '',
          'Te paso la denuncia del siguiente siniestro:',
          ...datos,
          ...(s.narrative === null ? [] : ['', `Qué pasó: ${s.narrative}`]),
          '',
          '¿Me confirmás el número de siniestro y quién lo va a gestionar?',
        ],
        d.cierre,
      ),
    }
  if (propio && requisito === DOCUMENTATION_DELIVERED_REQUIREMENT)
    return {
      asunto: asuntoDeCompania(s, 'documentación completa'),
      cuerpo: conCierre(
        [hola, '', 'Te adjunto la documentación completa del siguiente siniestro:', ...datos, '', '¿Me confirmás que la recibiste y que no falta nada?'],
        d.cierre,
      ),
    }
  if (propio && requisito === 'Inspección o peritaje realizado')
    return {
      asunto: asuntoDeCompania(s, 'inspección'),
      cuerpo: conCierre(
        [hola, '', 'Para el siguiente siniestro, ¿me pasás cuándo y quién hace la inspección, así lo coordinamos con el asegurado?', ...datos],
        d.cierre,
      ),
    }
  if (propio && requisito === INSURER_RESPONSE_REQUIREMENT)
    return {
      asunto: asuntoDeCompania(s, 'estado de la liquidación'),
      cuerpo: conCierre([hola, '', '¿Me contás cómo viene la liquidación del siguiente siniestro?', ...datos], d.cierre),
    }
  if (propio && requisito === 'Indemnización transferida por la compañía')
    return {
      asunto: asuntoDeCompania(s, 'fecha de pago'),
      cuerpo: conCierre([hola, '', 'El asegurado aceptó la liquidación del siguiente siniestro. ¿Me confirmás la fecha de pago?', ...datos], d.cierre),
    }
  return {
    asunto: asuntoDeCompania(s, 'novedades'),
    cuerpo: conCierre([hola, '', `¿Me contás si hay novedades del siguiente siniestro? Lo tenemos en la etapa de ${etapa}.`, ...datos], d.cierre),
  }
}
