// El próximo paso de una renovación y el mail que lo mueve, para que el responsable lo revise,
// lo corrija y lo envíe desde la gestión, como en Siniestros (pedido de Emiliano, 25/12/2026).
// Funciones puras: el paso es el primer requisito pendiente (0069_renovacion_etapas.sql).

import type { ServiceCaseRequirement, ServiceCaseStatus } from '@del-campo/db'
import { RENEWAL_CHECK_REQUIREMENT, RENEWAL_ORDER_REQUIREMENT, RENEWAL_STAGES } from '@del-campo/db'

import { fechaCorta, saludoDe } from '../envios/plantillas.ts'

export const DESTINATARIOS_DE_RENOVACION = ['CLIENTE', 'COMPANIA'] as const
export type DestinatarioDeRenovacion = (typeof DESTINATARIOS_DE_RENOVACION)[number]

export const NOMBRES_DE_DESTINATARIO_DE_RENOVACION: Readonly<Record<DestinatarioDeRenovacion, string>> = {
  CLIENTE: 'Cliente',
  COMPANIA: 'Compañía',
}

export const esDestinatarioDeRenovacion = (valor: unknown): valor is DestinatarioDeRenovacion =>
  typeof valor === 'string' && (DESTINATARIOS_DE_RENOVACION as readonly string[]).includes(valor)

/** Los mails que no salen de un requisito: reclamar las condiciones que no llegan y pedir una prórroga. */
export const MAILS_APARTE_DE_RENOVACION = ['RECLAMO', 'PRORROGA'] as const
export type MailAparteDeRenovacion = (typeof MAILS_APARTE_DE_RENOVACION)[number]

export const esMailAparteDeRenovacion = (valor: unknown): valor is MailAparteDeRenovacion =>
  typeof valor === 'string' && (MAILS_APARTE_DE_RENOVACION as readonly string[]).includes(valor)

export const NOMBRES_DE_MAIL_APARTE_DE_RENOVACION: Readonly<Record<MailAparteDeRenovacion, string>> = {
  RECLAMO: 'Reclamar las condiciones a la compañía',
  PRORROGA: 'Pedir una prórroga o un certificado provisorio',
}

/** Faltando estos días sin la orden cargada, hay que cubrir al cliente. */
export const DIAS_DE_URGENCIA = 7

export interface PasoDeRenovacion {
  /** Lo que hay que hacer, en una frase. */
  readonly que: string
  /** A quién se le escribe; `null` si se resuelve adentro de Del Campo, sin mail. */
  readonly para: DestinatarioDeRenovacion | null
  readonly requisito: { readonly id: string; readonly nombre: string } | null
  /** `SI`: el mail es el requisito y va tildado. `A_CONFIRMAR`: el mail solo no lo prueba y va sin tildar. */
  readonly cumpleAlEnviar: 'SI' | 'A_CONFIRMAR' | 'NO'
  readonly aparte: MailAparteDeRenovacion | null
}

/** Lo que el paso y el mail necesitan de la gestión y de su póliza. */
export interface RenovacionParaMail {
  readonly status: ServiceCaseStatus
  /** «Vence» de la gestión, `AAAA-MM-DD`: al crearla desde Renovaciones es el fin de vigencia. */
  readonly dueDate: string | null
  readonly requirements: readonly ServiceCaseRequirement[]
  readonly clienteNombre: string | null
  readonly clienteNombreDePila: string | null
  /** `null` si la gestión no tiene póliza. */
  readonly poliza: {
    readonly numero: string
    readonly compania: string
    readonly ramo: string | null
    /** `AAAA-MM-DD`. */
    readonly finDeVigencia: string
  } | null
}

type Plantilla = Pick<PasoDeRenovacion, 'que' | 'para' | 'cumpleAlEnviar'>
const interno = (que: string): Plantilla => ({ que, para: null, cumpleAlEnviar: 'NO' })
const mailA = (para: DestinatarioDeRenovacion, que: string, cumpleAlEnviar: Plantilla['cumpleAlEnviar'] = 'NO'): Plantilla => ({ que, para, cumpleAlEnviar })

const AVISADO = 'Cliente avisado del vencimiento'
const MEJORAS = 'Mejoras de la última inspección con fotos y protocolos'
/** Lo que se le pide a la compañía vigente, en el circuito completo y en el corto. */
const CONDICIONES: readonly string[] = ['Condiciones de la compañía vigente recibidas', 'Condiciones de renovación recibidas de la compañía']
const ALTERNATIVAS = 'Alternativas del mercado recibidas o declinadas'
const PRESENTADA = 'Propuesta presentada al cliente'
const CUOTAS = 'Plan de cuotas elegido'

/** Qué se le pide al cliente por cada requisito de datos del Relevamiento. */
const DATOS: Readonly<Record<string, readonly string[]>> = {
  'Sumas y ubicaciones actualizadas': [
    'Sumas aseguradas actualizadas de edificios, maquinaria, mercadería y contenido',
    'Ubicaciones que se sumaron o se dieron de baja',
  ],
  [MEJORAS]: ['Estado de las mejoras que pidió la última inspección, con fotos y protocolos'],
  'MAE, MRV y cláusulas de seguridad actualizados': [
    'Movimiento anual estimado (MAE)',
    'Monto máximo por viaje (MRV)',
    'Medidas de seguridad o custodia que usan hoy',
  ],
  'Facturación y empleados actualizados, con el formulario firmado': [
    'Facturación del último ejercicio',
    'Cantidad de empleados',
    'El formulario adjunto, completo y firmado',
  ],
  'Nómina o cantidad de personas actualizada': ['Nómina actualizada de las personas a asegurar, con DNI y fecha de nacimiento'],
  'Listado de máquinas o equipos actualizado': ['Listado de máquinas o equipos, con marca, modelo, año y valor'],
  'Listado de vehículos actualizado': ['Altas y bajas de vehículos, con patente y uso'],
  'Datos del riesgo actualizados': ['Cambios en la actividad, los bienes o los montos desde la última renovación'],
}

const PASOS: Readonly<Record<string, Plantilla>> = {
  [AVISADO]: mailA('CLIENTE', 'Avisarle al cliente que vence la póliza', 'SI'),
  'Alcance definido: sólo la compañía vigente o también el mercado': interno('Definir si se renueva sólo con la compañía vigente o también se sale al mercado'),
  'Póliza vigente revisada: cobertura, suma, premio y siniestros': interno('Revisar la póliza vigente'),
  ...Object.fromEntries(Object.keys(DATOS).map((n) => [n, mailA('CLIENTE', 'Pedirle al cliente los datos actualizados')])),
  ...Object.fromEntries(CONDICIONES.map((n) => [n, mailA('COMPANIA', 'Pedirle las condiciones de renovación a la compañía')])),
  [ALTERNATIVAS]: mailA('COMPANIA', 'Pedir cotización a otras compañías'),
  'Opciones comparadas con la póliza vigente': interno('Comparar las opciones con la póliza vigente'),
  'Exposición y sumas evaluadas': interno('Evaluar la exposición y las sumas'),
  'Recomendación escrita con su motivo': interno('Escribir la recomendación y su motivo'),
  'Estrategia elegida: mantener, cambiar de compañía, ajustar cobertura o conversar antes': interno('Elegir la estrategia'),
  [PRESENTADA]: mailA('CLIENTE', 'Presentarle la propuesta al cliente', 'SI'),
  'Respuesta del cliente por escrito': mailA('CLIENTE', 'Pedirle una respuesta al cliente'),
  // El circuito corto no tiene un requisito de presentación: este mail presenta y pide la respuesta.
  'Respuesta del cliente': mailA('CLIENTE', 'Presentarle la renovación al cliente y pedirle una respuesta'),
  [CUOTAS]: mailA('CLIENTE', 'Acordar el plan de cuotas'),
  [RENEWAL_ORDER_REQUIREMENT]: mailA('COMPANIA', 'Pedirle la emisión a la compañía', 'A_CONFIRMAR'),
  [RENEWAL_CHECK_REQUIREMENT]: interno('Controlar la póliza nueva contra lo acordado'),
  // Ese mail ya existe y lleva la póliza: se envía desde la fila de Renovaciones.
  'Póliza nueva enviada al cliente': interno('Enviarle la póliza nueva al cliente, con el botón de mail de Renovaciones'),
}

const pendientes = (r: Pick<RenovacionParaMail, 'requirements'>): ServiceCaseRequirement[] =>
  RENEWAL_STAGES.flatMap((etapa) => r.requirements.filter((q) => q.stage === etapa && q.doneAt === null))

/** El primer requisito pendiente y qué hacer con él; `null` si está cerrada, sin etapas o con todo cumplido. */
export const proximoPasoDeRenovacion = (r: Pick<RenovacionParaMail, 'status' | 'requirements'>): PasoDeRenovacion | null => {
  const [primero] = pendientes(r)
  if (r.status === 'CERRADA' || primero === undefined) return null
  return { ...(PASOS[primero.name] ?? interno(primero.name)), requisito: { id: primero.id, nombre: primero.name }, aparte: null }
}

const diasEntre = (desde: string, hasta: string): number => Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000)

/** Los mails que se ofrecen además del próximo paso: el reclamo, mientras faltan las condiciones; la prórroga, cerca del vencimiento sin la orden. */
export const mailsAparteDeRenovacion = (r: Pick<RenovacionParaMail, 'status' | 'requirements' | 'dueDate'>, hoy: string): MailAparteDeRenovacion[] => {
  if (r.status === 'CERRADA') return []
  const [primero] = pendientes(r)
  const sinOrden = r.requirements.some((q) => q.name === RENEWAL_ORDER_REQUIREMENT && q.doneAt === null)
  return [
    ...(primero !== undefined && CONDICIONES.includes(primero.name) ? (['RECLAMO'] as const) : []),
    ...(sinOrden && r.dueDate !== null && diasEntre(hoy, r.dueDate) <= DIAS_DE_URGENCIA ? (['PRORROGA'] as const) : []),
  ]
}

export const pasoAparteDeRenovacion = (r: RenovacionParaMail, aparte: MailAparteDeRenovacion, hoy: string): PasoDeRenovacion | null =>
  mailsAparteDeRenovacion(r, hoy).includes(aparte)
    ? { que: NOMBRES_DE_MAIL_APARTE_DE_RENOVACION[aparte], para: 'COMPANIA', requisito: null, cumpleAlEnviar: 'NO', aparte }
    : null

const numerada = (lista: readonly string[]): string[] => lista.map((l, i) => `${String(i + 1)}) ${l}`)

/**
 * El mail del paso para el destinatario elegido. Si no es el del paso, va cómo viene la
 * renovación (al cliente) o un pedido de novedades (a la compañía). Lo que sólo sabe quien
 * envía queda entre corchetes, y el modal no deja enviarlo sin completar.
 */
export const mailDeRenovacion = (
  r: RenovacionParaMail,
  paso: PasoDeRenovacion,
  para: DestinatarioDeRenovacion,
  cierre: readonly string[],
  hoy: string,
): { readonly asunto: string; readonly cuerpo: string } => {
  const p = r.poliza
  const vencida = p !== null && p.finDeVigencia < hoy
  const seguro = p?.ramo == null ? 'tu póliza' : `tu póliza de ${p.ramo.toLocaleLowerCase('es')}`
  const tuPoliza = p === null ? seguro : `${seguro} con ${p.compania} (n.º ${p.numero})`
  const vence = p === null ? '' : `, que ${vencida ? 'venció' : 'vence'} el ${fechaCorta(p.finDeVigencia)}`
  const asunto = ['RENOVACIÓN', (r.clienteNombre ?? '').toLocaleUpperCase('es'), p === null ? '' : `/ PÓLIZA ${p.compania.toLocaleUpperCase('es')} ${p.numero}`]
    .filter((x) => x !== '')
    .join(' ')
    .replace(/\s+/g, ' ')
    .slice(0, 200)
  const nombre = para === 'CLIENTE' ? saludoDe(r.clienteNombreDePila, r.clienteNombre) : ''
  const conAsunto = (titulo: string, ...lineas: readonly string[]) => ({
    asunto: titulo,
    cuerpo: [nombre === '' ? 'Buen día.' : `Hola, ${nombre}.`, '', ...lineas, '', 'Saludos,', ...cierre].join('\n'),
  })
  const mail = (...lineas: readonly string[]) => conAsunto(asunto, ...lineas)
  const requisito = paso.para === para ? (paso.requisito?.nombre ?? null) : null

  if (para === 'CLIENTE') {
    if (requisito !== null && DATOS[requisito] !== undefined) {
      const datos = pendientes(r).flatMap((q) => DATOS[q.name] ?? [])
      return mail(
        `Para renovar ${tuPoliza}${vence}, necesitamos estos datos actualizados:`,
        '',
        ...numerada(datos),
        '',
        'Con esto le pedimos las condiciones a la compañía. Si algo no cambió, contestame «sin cambios» en ese punto. Cualquier consulta, llamame.',
      )
    }
    switch (requisito) {
      case AVISADO:
        return mail(
          `Te escribo por ${tuPoliza}${vence}. Ya empezamos a trabajar en la renovación.`,
          '',
          'Para prepararla bien, contame:',
          '',
          ...numerada(['Si hubo cambios desde la última renovación que tengamos que considerar', 'Si querés que ajustemos algo de la cobertura']),
          '',
          'Apenas tengamos las condiciones te las paso para que las veamos.',
        )
      case PRESENTADA:
      case 'Respuesta del cliente':
        return mail(
          `Ya tenemos la propuesta para renovar ${tuPoliza}${vence}.`,
          '',
          ...numerada([
            '[completar: opción que recomendamos, con compañía, suma asegurada y premio]',
            '[completar: qué cambia respecto de la póliza vigente: coberturas, franquicias, premio]',
            '[completar: otras opciones, si las hay]',
          ]),
          '',
          'Nuestra recomendación: [completar: cuál y por qué].',
          '',
          'Si estás de acuerdo, respondeme este mail con la opción que elegís y en cuántas cuotas querés pagarla, así pedimos la emisión.',
        )
      case 'Respuesta del cliente por escrito':
        return mail(
          `¿Pudiste ver la propuesta para renovar ${tuPoliza}${vence}?`,
          '',
          'Para que no quedes sin cobertura necesito tu respuesta por escrito: con contestar este mail alcanza. Si tenés dudas, lo vemos por teléfono.',
        )
      case CUOTAS:
        return mail(
          `Para pedir la emisión de la renovación de ${tuPoliza}, me falta definir la forma de pago:`,
          '',
          ...numerada(['En cuántas cuotas querés pagarla', 'Con qué medio: débito automático, tarjeta, transferencia o cupón']),
        )
      default:
        return mail(
          `Te cuento cómo viene la renovación de ${tuPoliza}${vence}: ${
            r.status === 'ESPERANDO_COMPANIA' ? 'estamos esperando la respuesta de la compañía' : r.status === 'ESPERANDO_CLIENTE' ? 'para avanzar necesitamos lo que te pedimos' : 'la estamos preparando nosotros'
          }.`,
          '',
          'Te aviso apenas tenga novedades.',
        )
    }
  }

  const referencia = [
    `- Asegurado: ${r.clienteNombre ?? 'sin nombre'}`,
    ...(p === null ? [] : [`- Póliza: ${p.numero}`, ...(p.ramo === null ? [] : [`- Ramo: ${p.ramo}`]), `- Fin de vigencia: ${fechaCorta(p.finDeVigencia)}`]),
  ]
  const espera = 'Quedamos a la espera de tu respuesta. Desde ya, gracias.'
  if (paso.aparte === 'RECLAMO')
    return mail(
      'Todavía no recibimos las condiciones de renovación de esta póliza:',
      '',
      ...referencia,
      '',
      'Necesitamos presentárselas al cliente con tiempo antes del vencimiento. ¿Nos confirmás para cuándo las vamos a tener y si te falta algún dato?',
      '',
      espera,
    )
  if (paso.aparte === 'PRORROGA')
    return mail(
      `Esta póliza ${vencida ? 'venció' : 'está por vencer'} y la renovación todavía no está cerrada:`,
      '',
      ...referencia,
      '',
      'Para que el asegurado no quede sin cobertura, te pedimos una prórroga de la vigencia o un certificado de cobertura provisorio hasta que se emita la renovación. ¿Nos confirmás por escrito desde y hasta cuándo queda cubierto?',
      '',
      espera,
    )
  switch (requisito) {
    case 'Condiciones de la compañía vigente recibidas':
    case 'Condiciones de renovación recibidas de la compañía':
      return mail(
        'Te pedimos las condiciones de renovación de esta póliza:',
        '',
        ...referencia,
        '',
        'Por favor, incluí suma asegurada, coberturas, franquicias, premio y planes de pago, y contanos si cambia algo respecto de la vigente.',
        '',
        espera,
      )
    case ALTERNATIVAS:
      // Va a otra compañía: no lleva el número de póliza ni el nombre de la compañía actual.
      return conAsunto(
        `COTIZACIÓN ${(r.clienteNombre ?? '').toLocaleUpperCase('es')}${p?.ramo == null ? '' : ` / ${p.ramo.toLocaleUpperCase('es')}`}`.trim().slice(0, 200),
        'Te pedimos cotización para este riesgo:',
        '',
        `- Asegurado: ${r.clienteNombre ?? 'sin nombre'}`,
        ...(p === null ? [] : [...(p.ramo === null ? [] : [`- Ramo: ${p.ramo}`]), `- Inicio de vigencia: ${fechaCorta(p.finDeVigencia)}`]),
        '- Sumas y coberturas: [completar]',
        '- Siniestros de los últimos años: [completar]',
        '',
        'Si no es un riesgo que puedan tomar, avisanos así seguimos con otras opciones.',
        '',
        espera,
      )
    case RENEWAL_ORDER_REQUIREMENT:
      return mail(
        'El cliente aceptó la renovación. Te pedimos que emitan la póliza:',
        '',
        ...referencia,
        '- Condiciones aceptadas: [completar: opción, suma asegurada y premio]',
        '- Forma de pago: [completar: cuotas y medio]',
        '',
        'Agradezco que nos confirmes la recepción y cuándo la vamos a tener. Desde ya, gracias.',
      )
    default:
      return mail('¿Tenés novedades de esta renovación?', '', ...referencia, '', espera)
  }
}
