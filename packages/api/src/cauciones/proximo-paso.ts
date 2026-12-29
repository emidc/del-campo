// El próximo paso de una caución o de su baja y el mail que lo mueve, para que el responsable lo revise, lo
// corrija y lo envíe desde la gestión, como en Renovaciones. Funciones puras: el paso es el
// primer requisito pendiente (0075_gestion_de_caucion.sql).

import type { QuoteOption, ServiceCaseRequirement, ServiceCaseStatus, SuretyRequest } from '@del-campo/db'
import { SURETY_RELEASE_REQUIREMENTS as B, SURETY_RELEASE_STAGES, SURETY_REQUIREMENTS as R, SURETY_STAGES, formatQuotePremium } from '@del-campo/db'

import { fechaCorta, saludoDe } from '../envios/plantillas.ts'

export type DestinatarioDeCaucion = 'CLIENTE' | 'COMPANIA'

export const esDestinatarioDeCaucion = (valor: unknown): valor is DestinatarioDeCaucion => valor === 'CLIENTE' || valor === 'COMPANIA'

/** Los mails que no son el del paso: reclamar lo que no llega y pedir que corrijan la póliza. */
export const NOMBRES_DE_MAIL_APARTE_DE_CAUCION = {
  RECLAMO: 'Reclamarle a la compañía',
  CORRECCION: 'Pedirle una corrección a la compañía',
} as const
export type MailAparteDeCaucion = keyof typeof NOMBRES_DE_MAIL_APARTE_DE_CAUCION

export const esMailAparteDeCaucion = (valor: unknown): valor is MailAparteDeCaucion => valor === 'RECLAMO' || valor === 'CORRECCION'

/** Qué mirar antes de entregar la póliza: los errores que aparecieron en los mails de 2026. */
export const CONTROL_DE_CAUCION: readonly string[] = [
  'Razón social y CUIT del tomador',
  'Beneficiario: nombre, CUIT y domicilio',
  'Nombre completo de la licitación o el contrato, y expediente',
  'Suma asegurada y plazo',
  'Cláusulas que exige el pliego',
  'Factura igual a la cotización',
]

export interface PasoDeCaucion {
  readonly que: string
  /** `null` si se resuelve adentro de Del Campo, sin mail. */
  readonly para: DestinatarioDeCaucion | null
  readonly requisito: { readonly id: string; readonly nombre: string } | null
  /** `SI`: el mail es el requisito y va tildado. `A_CONFIRMAR`: va sin tildar. */
  readonly cumpleAlEnviar: 'SI' | 'A_CONFIRMAR' | 'NO'
  readonly aparte: MailAparteDeCaucion | null
}

export interface CaucionParaMail {
  readonly status: ServiceCaseStatus
  /** La fecha de apertura, o para cuándo se necesita: «Vence» de la gestión. */
  readonly dueDate: string | null
  readonly requirements: readonly ServiceCaseRequirement[]
  readonly quoteOptions: readonly QuoteOption[]
  readonly datos: SuretyRequest
  readonly clienteNombre: string | null
  readonly clienteNombreDePila: string | null
  readonly clienteCuit: string | null
}

/** Lo que el mail de una baja necesita además: la póliza que se da de baja. */
export interface BajaParaMail extends CaucionParaMail {
  readonly numeroDePoliza: string | null
}

type Plantilla = Pick<PasoDeCaucion, 'que' | 'para' | 'cumpleAlEnviar'>
const PASOS: Readonly<Record<string, Plantilla>> = {
  [R.datos]: { que: 'Completar los datos de la garantía', para: 'CLIENTE', cumpleAlEnviar: 'NO' },
  [R.pliego]: { que: 'Pedirle al cliente el pliego o el contrato', para: 'CLIENTE', cumpleAlEnviar: 'NO' },
  [R.pedido]: { que: 'Pedirles cotización a las compañías', para: 'COMPANIA', cumpleAlEnviar: 'A_CONFIRMAR' },
  [R.respuestas]: { que: 'Cargar lo que respondió cada compañía', para: null, cumpleAlEnviar: 'NO' },
  [R.costo]: { que: 'Pasarle el costo al cliente', para: 'CLIENTE', cumpleAlEnviar: 'SI' },
  [R.aceptacion]: { que: 'Pedirle una respuesta al cliente', para: 'CLIENTE', cumpleAlEnviar: 'NO' },
  [R.orden]: { que: 'Pedirle la emisión a la compañía', para: 'COMPANIA', cumpleAlEnviar: 'SI' },
  [R.recibida]: { que: 'Esperar la póliza y la factura', para: null, cumpleAlEnviar: 'NO' },
  [R.control]: { que: 'Controlar la póliza y la factura antes de entregarlas', para: null, cumpleAlEnviar: 'NO' },
  [R.entrega]: { que: 'Entregarle la póliza al cliente', para: 'CLIENTE', cumpleAlEnviar: 'SI' },
  [B.fin]: { que: 'Confirmar con el cliente si terminó la obligación', para: 'CLIENTE', cumpleAlEnviar: 'NO' },
  [B.nota]: { que: 'Pedirle al cliente la nota o el acta del beneficiario', para: 'CLIENTE', cumpleAlEnviar: 'NO' },
  [B.notaControlada]: { que: 'Controlar la nota: número de póliza, firma, aclaración y sello', para: null, cumpleAlEnviar: 'NO' },
  [B.pedido]: { que: 'Pedirle la baja a la compañía', para: 'COMPANIA', cumpleAlEnviar: 'SI' },
  [B.endoso]: { que: 'Esperar el endoso de baja', para: null, cumpleAlEnviar: 'NO' },
  [B.entregado]: { que: 'Enviarle el endoso de baja al cliente', para: 'CLIENTE', cumpleAlEnviar: 'SI' },
  [B.refacturaciones]: { que: 'Pedir que anulen lo facturado después del fin de la obligación', para: 'COMPANIA', cumpleAlEnviar: 'NO' },
  [B.deuda]: { que: 'Aclarar si queda deuda anterior a la baja', para: null, cumpleAlEnviar: 'NO' },
  [R.fin]: { que: 'Cargar cuándo termina la obligación, en los datos de la garantía', para: null, cumpleAlEnviar: 'NO' },
}

type Etapas = Pick<CaucionParaMail, 'status' | 'requirements'>
const primeroPendiente = (c: Etapas): ServiceCaseRequirement | undefined =>
  c.status === 'CERRADA' ? undefined : [...SURETY_STAGES, ...SURETY_RELEASE_STAGES].flatMap((etapa) => c.requirements.filter((r) => r.stage === etapa && r.doneAt === null))[0]

/** El primer requisito pendiente y qué hacer con él; `null` si está cerrada o con todo cumplido. */
export const proximoPasoDeCaucion = (c: Etapas): PasoDeCaucion | null => {
  const primero = primeroPendiente(c)
  if (primero === undefined) return null
  const plantilla = PASOS[primero.name] ?? { que: primero.name, para: null, cumpleAlEnviar: 'NO' as const }
  return { ...plantilla, requisito: { id: primero.id, nombre: primero.name }, aparte: null }
}

/** El reclamo, mientras se espera a la compañía; la corrección, mientras se controla la póliza. */
export const mailAparteDeCaucion = (c: Etapas): MailAparteDeCaucion | null => {
  const nombre = primeroPendiente(c)?.name
  return nombre === R.respuestas || nombre === R.recibida || nombre === B.endoso ? 'RECLAMO' : nombre === R.control ? 'CORRECCION' : null
}

export const pasoAparteDeCaucion = (c: Etapas, aparte: MailAparteDeCaucion): PasoDeCaucion | null =>
  mailAparteDeCaucion(c) === aparte
    ? { que: NOMBRES_DE_MAIL_APARTE_DE_CAUCION[aparte], para: 'COMPANIA', requisito: null, cumpleAlEnviar: 'NO', aparte }
    : null

const numerada = (lista: readonly string[]): string[] => lista.map((l, i) => `${String(i + 1)}) ${l}`)

/** Con quién se emite: la que eligió el cliente o, si cotizó una sola, esa. */
export const companiaElegida = (opciones: readonly QuoteOption[]): QuoteOption | null => {
  const cotizadas = opciones.filter((o) => o.status === 'COTIZADA')
  return opciones.find((o) => o.status === 'ELEGIDA') ?? (cotizadas.length === 1 ? (cotizadas[0] ?? null) : null)
}

const costo = (o: QuoteOption): string => (o.premium === null ? '[completar: costo]' : formatQuotePremium(o.premium, o.currency))

/** El mail del paso. Lo que falta cargar queda entre corchetes, y el modal no deja enviarlo sin completar. */
export const mailDeCaucion = (
  c: CaucionParaMail,
  paso: PasoDeCaucion,
  para: DestinatarioDeCaucion,
  cierre: readonly string[],
): { readonly asunto: string; readonly cuerpo: string } => {
  const d = c.datos
  const tipo = d.guaranteeType === null ? 'la caución' : `la caución de ${d.guaranteeType.toLocaleLowerCase('es')}`
  const asunto = ['CAUCIÓN', (c.clienteNombre ?? '').toLocaleUpperCase('es'), d.beneficiary === null ? '' : `/ ${d.beneficiary.toLocaleUpperCase('es')}`]
    .filter((x) => x !== '')
    .join(' ')
    .replace(/\s+/g, ' ')
    .slice(0, 200)
  const nombre = para === 'CLIENTE' ? saludoDe(c.clienteNombreDePila, c.clienteNombre) : ''
  const mail = (...lineas: readonly string[]) => ({
    asunto,
    cuerpo: [nombre === '' ? 'Buen día.' : `Hola, ${nombre}.`, '', ...lineas, '', 'Saludos,', ...cierre].join('\n'),
  })
  const requisito = paso.para === para ? (paso.requisito?.nombre ?? null) : null
  const elegida = companiaElegida(c.quoteOptions)

  if (para === 'CLIENTE') {
    const pliego = 'El pliego o el contrato, completo'
    switch (requisito) {
      case R.datos: {
        const faltan = [
          ...(d.guaranteeType === null ? ['Tipo de garantía: mantenimiento de oferta, cumplimiento de contrato, anticipo u otra'] : []),
          ...(d.amount === null ? ['Suma a garantizar, o el porcentaje que pide el pliego'] : []),
          ...(d.beneficiary === null || d.beneficiaryTaxId === null || d.beneficiaryAddress === null ? ['Beneficiario: nombre completo, CUIT y domicilio'] : []),
          ...(d.subject === null ? ['Nombre completo de la licitación o el contrato, y número de expediente'] : []),
          ...(d.term === null ? ['Plazo de la obra o del contrato'] : []),
          ...(c.dueDate === null ? ['Fecha de apertura, si es una licitación, o para cuándo la necesitás'] : []),
          ...(c.requirements.some((r) => r.name === R.pliego && r.doneAt === null) ? [pliego] : []),
        ]
        return mail(`Para pedir ${tipo} necesitamos:`, '', ...numerada(faltan.length === 0 ? ['[completar: qué falta]'] : faltan), '', 'Apenas lo tengamos les pedimos el costo a las compañías.')
      }
      case R.pliego:
        return mail(`Para pedir ${tipo} nos falta un documento:`, '', ...numerada([pliego]), '', 'Lo usamos para que la póliza salga con las cláusulas que exige el beneficiario.')
      case R.costo: {
        const cotizadas = c.quoteOptions.filter((o) => o.status === 'COTIZADA' || o.status === 'ELEGIDA')
        const costos = elegida !== null ? [`- Costo: ${costo(elegida)} (${elegida.insurerName})`] : cotizadas.map((o) => `- ${o.insurerName}: ${costo(o)}`)
        return mail(
          `Ya tenemos el costo de ${tipo}:`,
          '',
          ...(d.beneficiary === null ? [] : [`- Beneficiario: ${d.beneficiary}`]),
          ...(d.amount === null ? [] : [`- Suma garantizada: ${d.amount}`]),
          ...(d.term === null ? [] : [`- Plazo: ${d.term}`]),
          ...(costos.length === 0 ? ['- Costo: [completar]'] : costos),
          '- Cada cuánto se factura: [completar]',
          '',
          'Si estás de acuerdo, respondeme este mail y pedimos la emisión.',
        )
      }
      case R.aceptacion:
        return mail(
          `¿Pudiste ver el costo de ${tipo}?`,
          '',
          `${c.dueDate === null ? 'Para emitirla' : `La fecha límite es el ${fechaCorta(c.dueDate)}. Para llegar a tiempo`} necesito que me confirmes por este medio.`,
        )
      case R.entrega:
        return mail(
          `Te envío la póliza de ${tipo}${d.beneficiary === null ? '' : ` a favor de ${d.beneficiary}`}, con su factura.`,
          '',
          'Por favor, revisá los datos antes de presentarla. Si el beneficiario pide algún cambio, avisame y lo gestionamos.',
          '',
          'Cuando termine la obligación, mandame el acta de recepción o la nota del beneficiario para pedir la baja: hasta entonces la compañía la sigue facturando.',
        )
      default:
        return mail(
          `Te cuento cómo viene ${tipo}: ${
            c.status === 'ESPERANDO_COMPANIA' ? 'estamos esperando la respuesta de la compañía' : c.status === 'ESPERANDO_CLIENTE' ? 'para avanzar necesitamos lo que te pedimos' : 'la estamos preparando nosotros'
          }.`,
          '',
          'Te aviso apenas tenga novedades.',
        )
    }
  }

  const o = (valor: string | null): string => valor ?? '[completar]'
  const referencia = [
    `- Tomador: ${c.clienteNombre ?? 'sin nombre'}${c.clienteCuit === null ? '' : ` (CUIT ${c.clienteCuit})`}`,
    ...(d.guaranteeType === null ? [] : [`- Garantía: ${d.guaranteeType}`]),
    ...(d.beneficiary === null ? [] : [`- Beneficiario: ${d.beneficiary}`]),
  ]
  const completa = [
    `- Tomador: ${c.clienteNombre ?? 'sin nombre'}${c.clienteCuit === null ? '' : ` (CUIT ${c.clienteCuit})`}`,
    `- Garantía: ${o(d.guaranteeType)}`,
    `- Suma: ${o(d.amount)}`,
    `- Beneficiario: ${o(d.beneficiary)}, CUIT ${o(d.beneficiaryTaxId)}`,
    `- Domicilio del beneficiario: ${o(d.beneficiaryAddress)}`,
    `- Objeto: ${o(d.subject)}`,
    `- Plazo: ${o(d.term)}`,
    ...(c.dueDate === null ? [] : [`- Fecha límite: ${fechaCorta(c.dueDate)}`]),
  ]
  const espera = 'Quedamos a la espera de tu respuesta. Desde ya, gracias.'
  if (paso.aparte === 'CORRECCION')
    return mail(
      'Controlamos la póliza que nos enviaron y necesitamos que la corrijan antes de entregarla:',
      '',
      ...referencia,
      `- Póliza: ${d.policyNumber ?? '[completar: número]'}`,
      '',
      'Qué corregir: [completar: qué dice y qué tiene que decir]',
      '',
      '¿Nos confirmás cuándo la vamos a tener? Desde ya, gracias.',
    )
  if (paso.aparte === 'RECLAMO')
    return mail(
      primeroPendiente(c)?.name === R.recibida ? 'Todavía no recibimos la póliza y la factura de esta caución:' : 'Todavía no recibimos la cotización de esta caución:',
      '',
      ...referencia,
      ...(c.dueDate === null ? [] : [`- Fecha límite: ${fechaCorta(c.dueDate)}`]),
      '',
      '¿Nos confirmás para cuándo la vamos a tener y si te falta algún dato?',
      '',
      espera,
    )
  switch (requisito) {
    case R.pedido:
      return mail('Te pedimos cotización para esta caución:', '', ...completa, '', 'Adjuntamos el pliego o el contrato. ¿Nos pasás el costo y cada cuánto se factura?', '', espera)
    case R.orden:
      return mail(
        'El cliente aceptó el costo. Te pedimos que emitan esta caución:',
        '',
        ...completa,
        `- Costo aceptado: ${elegida === null ? '[completar]' : costo(elegida)}`,
        '',
        'Por favor, respetá las cláusulas que exige el pliego. Agradezco que nos confirmes la recepción y cuándo la vamos a tener.',
      )
    default:
      return mail('¿Tenés novedades de esta caución?', '', ...referencia, '', espera)
  }
}

/** El mail del paso de una baja, con las mismas reglas que el de la caución. */
export const mailDeBaja = (
  c: BajaParaMail,
  paso: PasoDeCaucion,
  para: DestinatarioDeCaucion,
  cierre: readonly string[],
): { readonly asunto: string; readonly cuerpo: string } => {
  const d = c.datos
  const numero = c.numeroDePoliza ?? '[completar: número]'
  const asunto = `BAJA DE CAUCIÓN ${(c.clienteNombre ?? '').toLocaleUpperCase('es')}${c.numeroDePoliza === null ? '' : ` / PÓLIZA ${c.numeroDePoliza}`}`.trim().slice(0, 200)
  const nombre = para === 'CLIENTE' ? saludoDe(c.clienteNombreDePila, c.clienteNombre) : ''
  const mail = (...lineas: readonly string[]) => ({
    asunto,
    cuerpo: [nombre === '' ? 'Buen día.' : `Hola, ${nombre}.`, '', ...lineas, '', 'Saludos,', ...cierre].join('\n'),
  })
  const requisito = paso.para === para ? (paso.requisito?.nombre ?? null) : null
  const poliza = `la caución n.º ${numero}${d.beneficiary === null ? '' : ` a favor de ${d.beneficiary}`}`

  if (para === 'CLIENTE') {
    const nota = [
      'Número de póliza',
      'Que la obligación terminó y que se libera la garantía',
      'Firma, aclaración y sello del beneficiario',
    ]
    switch (requisito) {
      case B.fin:
        return mail(
          `Te escribo por ${poliza}${d.subject === null ? '' : `, por ${d.subject}`}.`,
          '',
          `${d.obligationEndsOn === null ? '¿Ya terminó' : `Teníamos previsto que terminara el ${fechaCorta(d.obligationEndsOn)}. ¿Ya terminó`} la obra o el contrato? Si terminó, mandame el acta de recepción o una nota del beneficiario, por mail o por WhatsApp, y pedimos la baja.`,
          '',
          'Si se prorrogó, contame hasta cuándo. Mientras no se pida la baja, la compañía la sigue facturando.',
        )
      case B.nota:
        return mail(`Para dar de baja ${poliza} necesitamos el acta de recepción o una nota del beneficiario que tenga:`, '', ...numerada(nota), '', 'Podés mandármela por mail o por WhatsApp.')
      case B.entregado:
        return mail(`La compañía dio de baja ${poliza}. Te envío el endoso.`, '', 'Si te llega una factura posterior, avisame y pedimos que la anulen.')
      default:
        return mail(
          `Te cuento cómo viene la baja de ${poliza}: ${
            c.status === 'ESPERANDO_COMPANIA' ? 'estamos esperando el endoso de la compañía' : c.status === 'ESPERANDO_CLIENTE' ? 'para avanzar necesitamos lo que te pedimos' : 'la estamos tramitando nosotros'
          }.`,
          '',
          'Te aviso apenas tenga novedades.',
        )
    }
  }

  const referencia = [
    `- Tomador: ${c.clienteNombre ?? 'sin nombre'}${c.clienteCuit === null ? '' : ` (CUIT ${c.clienteCuit})`}`,
    `- Póliza: ${numero}`,
    ...(d.beneficiary === null ? [] : [`- Beneficiario: ${d.beneficiary}`]),
  ]
  const espera = 'Quedamos a la espera de tu respuesta. Desde ya, gracias.'
  if (paso.aparte === 'RECLAMO')
    return mail('Todavía no recibimos el endoso de baja de esta caución:', '', ...referencia, '', '¿Nos confirmás para cuándo lo vamos a tener y si falta algo? Mientras tanto, te pedimos que no se siga refacturando.', '', espera)
  switch (requisito) {
    case B.pedido:
      return mail(
        'Te pedimos la baja de esta caución, porque terminó la obligación garantizada:',
        '',
        ...referencia,
        '- Fecha de fin de la obligación: [completar: la que figura en la nota]',
        '',
        'Adjuntamos la nota o el acta del beneficiario. ¿Nos enviás el endoso de baja y nos confirmás si queda algún saldo?',
        '',
        espera,
      )
    case B.refacturaciones:
      return mail(
        'Esta caución ya está dada de baja. Te pedimos que anulen lo que se facturó después del fin de la obligación:',
        '',
        ...referencia,
        '- Facturas a anular: [completar]',
        '',
        '¿Nos confirmás la anulación y si queda algún saldo anterior? Desde ya, gracias.',
      )
    default:
      return mail('¿Tenés novedades de la baja de esta caución?', '', ...referencia, '', espera)
  }
}
