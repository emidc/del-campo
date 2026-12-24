// El próximo paso de un siniestro y el mail que lo mueve, para que el responsable lo revise,
// lo corrija y lo envíe desde la ficha (pedido de Emiliano, 24/12/2026). Funciones puras: el
// paso sale del primer requisito pendiente de la etapa actual y del plazo de la compañía.
// Los textos siguen los mails reales de Pilar y Manuel, leídos en las notas de siniestros de
// Zoho (dic. 2024 a dic. 2026).

import type { ClaimDetail, ClaimStage } from '@del-campo/db'
import { CLAIM_EVENT_TYPE_LABELS, CLAIM_STAGE_LABELS, DOCUMENTATION_DELIVERED_REQUIREMENT, INSURER_RESPONSE_REQUIREMENT } from '@del-campo/db'

import { DIAS_PARA_PRONUNCIARSE, esperaPronunciamiento, plazoSugerido } from '../agenda/agendar.ts'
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

export type CumpleAlEnviar = 'SI' | 'A_CONFIRMAR' | 'NO'

/** Los mails que no salen de un requisito: la ficha los ofrece aparte, cuando la compañía ya respondió. */
export const MAILS_APARTE = ['REVISION', 'RECONSIDERACION'] as const
export type MailAparte = (typeof MAILS_APARTE)[number]

export const esMailAparte = (valor: unknown): valor is MailAparte => typeof valor === 'string' && (MAILS_APARTE as readonly string[]).includes(valor)

/** `RECLAMO_RESPUESTA`: venció el art. 56. `RECLAMO_PAGO`: venció el art. 49. `REQUISITO`: todo lo demás. */
export type Tema = 'REQUISITO' | 'RECLAMO_RESPUESTA' | 'RECLAMO_PAGO' | MailAparte

/** Qué hay que hacer y a quién escribirle. */
export interface ProximoPaso {
  /** Lo que hay que hacer, en una frase: «Presentar la denuncia a la compañía». */
  readonly que: string
  readonly para: DestinatarioDeSiniestro
  /** El requisito pendiente que lo motiva; `null` si no hay ninguno. */
  readonly requisito: { readonly id: string; readonly nombre: string } | null
  /**
   * Si el modal ofrece marcar el requisito al enviar. `SI`: el mail es el requisito («Pedido de
   * documentación enviado») y va tildado. `A_CONFIRMAR`: el mail solo no lo prueba (la denuncia se
   * carga en la web; la entrega completa arranca los 30 días de la compañía) y va sin tildar.
   */
  readonly cumpleAlEnviar: CumpleAlEnviar
  /** Se resuelve adentro de Del Campo: la ficha lo muestra sin ofrecer un mail. */
  readonly interno: boolean
  readonly tema: Tema
}

type Siniestro = Pick<
  ClaimDetail,
  | 'stage'
  | 'status'
  | 'documentationCompleteAt'
  | 'insurerResponded'
  | 'litigation'
  | 'claimNumber'
  | 'policyNumber'
  | 'insurerName'
  | 'partyName'
  | 'partyFirstName'
  | 'eventType'
  | 'risk'
  | 'occurredOn'
  | 'location'
  | 'narrative'
  | 'case'
>

/** Lo que se sabe de cada paso de fábrica (los requisitos de `0053_siniestros.sql`). */
interface Plantilla {
  readonly que: string
  readonly para: DestinatarioDeSiniestro | 'LIQUIDADOR_O_GESTOR'
  readonly cumpleAlEnviar: CumpleAlEnviar
  readonly interno?: boolean
}

const PASOS: Readonly<Record<string, Plantilla>> = {
  'Contacto del asegurado verificado': { que: 'Pedirle al asegurado los datos para la denuncia', para: 'ASEGURADO', cumpleAlEnviar: 'NO' },
  'Cobertura financiera verificada': { que: 'Verificar que la póliza esté al día', para: 'GESTOR', cumpleAlEnviar: 'NO', interno: true },
  'Denuncia presentada a la compañía': { que: 'Cargar la denuncia en la web de la compañía y escribirle al gestor', para: 'GESTOR', cumpleAlEnviar: 'A_CONFIRMAR' },
  'Pedido de documentación enviado al asegurado': { que: 'Pedirle la documentación al asegurado', para: 'ASEGURADO', cumpleAlEnviar: 'SI' },
  'Fotos o constancias del daño': { que: 'Pedirle al asegurado las fotos del daño', para: 'ASEGURADO', cumpleAlEnviar: 'NO' },
  'Presupuesto o detalle de daños': { que: 'Pedirle al asegurado el presupuesto', para: 'ASEGURADO', cumpleAlEnviar: 'NO' },
  [DOCUMENTATION_DELIVERED_REQUIREMENT]: { que: 'Entregar la documentación completa', para: 'LIQUIDADOR_O_GESTOR', cumpleAlEnviar: 'A_CONFIRMAR' },
  'Inspección o peritaje realizado': { que: 'Coordinar la inspección', para: 'LIQUIDADOR_O_GESTOR', cumpleAlEnviar: 'NO' },
  [INSURER_RESPONSE_REQUIREMENT]: { que: 'Pedir la liquidación', para: 'LIQUIDADOR_O_GESTOR', cumpleAlEnviar: 'NO' },
  'Liquidación aceptada por el asegurado': { que: 'Pasarle la liquidación al asegurado para que la acepte', para: 'ASEGURADO', cumpleAlEnviar: 'NO' },
  'Indemnización transferida por la compañía': { que: 'Pedir la fecha de pago', para: 'GESTOR', cumpleAlEnviar: 'NO' },
  'Asegurado recibió la indemnización': { que: 'Confirmar con el asegurado que cobró', para: 'ASEGURADO', cumpleAlEnviar: 'NO' },
}

const pendientes = (s: Siniestro, etapa: ClaimStage) => s.case.requirements.filter((r) => r.stage === etapa && r.doneAt === null)

/** Si venció el plazo de la compañía: documentación entregada hace más de 30 días y sin liquidación ni rechazo. */
export const plazoVencido = (s: Pick<Siniestro, 'stage' | 'status' | 'documentationCompleteAt' | 'insurerResponded'>, hoy: string): boolean =>
  s.status !== 'CERRADA' &&
  esperaPronunciamiento(s.stage) &&
  s.documentationCompleteAt !== null &&
  !s.insurerResponded &&
  plazoSugerido(s.documentationCompleteAt, hoy) < hoy

const ACEPTADA = 'Liquidación aceptada por el asegurado'
const TRANSFERIDA = 'Indemnización transferida por la compañía'
const DIAS_PARA_PAGAR = 15

/** El día, en hora argentina, en que se cumplió un requisito; `null` si falta o no aplica. */
const cumplidoEl = (s: Pick<Siniestro, 'case'>, nombre: string): string | null => {
  const r = s.case.requirements.find((x) => x.name === nombre && x.doneAt !== null && !x.notApplicable)
  return r?.doneAt == null ? null : new Date(r.doneAt).toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' })
}

const masDias = (fecha: string, dias: number): string => {
  const d = new Date(`${fecha}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + dias)
  return d.toISOString().slice(0, 10)
}

/**
 * Hasta cuándo tiene la compañía para pagar (art. 49, Ley 17.418): 15 días desde que el
 * asegurado aceptó la liquidación, y nunca antes de que termine el plazo del art. 56.
 * `null` fuera de Pago, si ya transfirió o si no se sabe cuándo se aceptó.
 */
export const limiteDePago = (s: Pick<Siniestro, 'stage' | 'status' | 'case'>): string | null => {
  const aceptada = cumplidoEl(s, ACEPTADA)
  if (s.status === 'CERRADA' || s.stage !== 'PAGO' || aceptada === null) return null
  if (!s.case.requirements.some((r) => r.name === TRANSFERIDA && r.doneAt === null)) return null
  const pago = masDias(aceptada, DIAS_PARA_PAGAR)
  const entregada = cumplidoEl(s, DOCUMENTATION_DELIVERED_REQUIREMENT)
  const pronunciamiento = entregada === null ? pago : masDias(entregada, DIAS_PARA_PRONUNCIARSE)
  return pago > pronunciamiento ? pago : pronunciamiento
}

/**
 * Los mails que se ofrecen además del próximo paso, con la compañía ya pronunciada y sin que el
 * asegurado haya aceptado: revisar la liquidación o reconsiderar el rechazo. En juicio, ninguno.
 */
export const mailsAparte = (s: Pick<Siniestro, 'stage' | 'status' | 'litigation' | 'case'>): MailAparte[] => {
  if (s.status === 'CERRADA' || s.litigation !== null || (s.stage !== 'LIQUIDACION' && s.stage !== 'PAGO')) return []
  if (cumplidoEl(s, INSURER_RESPONSE_REQUIREMENT) === null || cumplidoEl(s, ACEPTADA) !== null) return []
  // En Pago, sin aceptación, la compañía rechazó: ya no hay liquidación que revisar.
  return s.stage === 'LIQUIDACION' ? ['REVISION', 'RECONSIDERACION'] : ['RECONSIDERACION']
}

export const NOMBRES_DE_MAIL_APARTE: Readonly<Record<MailAparte, string>> = {
  REVISION: 'Pedir que revisen la liquidación',
  RECONSIDERACION: 'Pedir que reconsideren el rechazo',
}

/** El paso de un mail aparte; `null` si no corresponde ahora. El rechazo se discute con la compañía, no con el liquidador. */
export const pasoAparte = (s: Pick<Siniestro, 'stage' | 'status' | 'litigation' | 'case'>, tema: MailAparte, liquidador: boolean): ProximoPaso | null =>
  mailsAparte(s).includes(tema)
    ? {
        que: NOMBRES_DE_MAIL_APARTE[tema],
        para: tema === 'REVISION' && liquidador ? 'LIQUIDADOR' : 'GESTOR',
        requisito: null,
        cumpleAlEnviar: 'NO',
        interno: false,
        tema,
      }
    : null

/**
 * El próximo paso: con el plazo de la compañía vencido (para responder o para pagar), reclamarle; si no, el primer requisito
 * pendiente de la etapa actual; sin pendientes, contarle al asegurado cómo va. `liquidador`
 * dice si hay un liquidador entre los interlocutores: los pasos de la compañía van a él.
 * Un siniestro cerrado o en juicio no tiene próximo paso: en juicio, lo mueve el estudio.
 */
export const proximoPaso = (s: Siniestro, hoy: string, liquidador: boolean): ProximoPaso | null => {
  if (s.status === 'CERRADA' || s.litigation !== null) return null
  const aLaCompania: DestinatarioDeSiniestro = liquidador ? 'LIQUIDADOR' : 'GESTOR'
  const vencido = plazoVencido(s, hoy)
  const [primero] = pendientes(s, s.stage)
  if (vencido) {
    const respuesta = s.case.requirements.find((r) => r.name === INSURER_RESPONSE_REQUIREMENT && r.doneAt === null)
    return {
      que: 'Reclamar la respuesta de la compañía: venció su plazo',
      para: aLaCompania,
      requisito: respuesta === undefined ? null : { id: respuesta.id, nombre: respuesta.name },
      cumpleAlEnviar: 'NO',
      interno: false,
      tema: 'RECLAMO_RESPUESTA',
    }
  }
  const limite = limiteDePago(s)
  if (limite !== null && limite < hoy) {
    const transferida = s.case.requirements.find((r) => r.name === TRANSFERIDA && r.doneAt === null)
    return {
      que: 'Reclamar el pago: venció el plazo de la compañía',
      para: 'GESTOR',
      requisito: transferida === undefined ? null : { id: transferida.id, nombre: transferida.name },
      cumpleAlEnviar: 'NO',
      interno: false,
      tema: 'RECLAMO_PAGO',
    }
  }
  if (primero === undefined)
    return { que: 'Contarle al asegurado cómo va el siniestro', para: 'ASEGURADO', requisito: null, cumpleAlEnviar: 'NO', interno: false, tema: 'REQUISITO' }
  const plantilla = PASOS[primero.name]
  return {
    que: plantilla?.que ?? `Pedirle al asegurado: ${primero.name}`,
    para: plantilla === undefined ? 'ASEGURADO' : plantilla.para === 'LIQUIDADOR_O_GESTOR' ? aLaCompania : plantilla.para,
    requisito: { id: primero.id, nombre: primero.name },
    cumpleAlEnviar: plantilla?.cumpleAlEnviar ?? 'NO',
    interno: plantilla?.interno ?? false,
    tema: 'REQUISITO',
  }
}

/** Lo que el mail necesita además del siniestro. */
export interface DatosDelMail {
  /** El nombre del interlocutor al que se le escribe (gestor o liquidador); `null` si no se sabe. */
  readonly nombre: string | null
  /** Lo que va después de «Saludos,»: el nombre de quien envía y Del Campo Broker, o nada si abajo va su firma de Gmail. */
  readonly cierre: readonly string[]
}

const pila = (nombre: string | null): string => (nombre ?? '').trim().split(/\s+/)[0] ?? ''

/** «choque», «robo»; vacío si no tiene tipo. */
const tipo = (s: Siniestro): string =>
  s.eventType === null || s.eventType === 'OTROS' ? '' : CLAIM_EVENT_TYPE_LABELS[s.eventType].toLocaleLowerCase('es')

const esDeAuto = (s: Siniestro): boolean => /auto|flota|moto|cami[oó]n/i.test(s.risk ?? '')

/** «SINIESTRO 4-355 ANA PÉREZ (choque) / PÓLIZA LA SEGUNDA 123», el mismo para todos, como los escribe Pilar. */
const asuntoDe = (s: Siniestro): string => {
  const siniestro = ['SINIESTRO', s.claimNumber, (s.partyName ?? '').toLocaleUpperCase('es'), tipo(s) === '' ? null : `(${tipo(s)})`]
  const poliza = ['PÓLIZA', (s.insurerName ?? '').toLocaleUpperCase('es'), s.policyNumber]
  const unir = (partes: readonly (string | null)[]): string => partes.filter((p) => p !== null && p !== '').join(' ')
  return (s.policyNumber === null ? unir(siniestro) : `${unir(siniestro)} / ${unir(poliza)}`).replace(/\s+/g, ' ').slice(0, 200)
}

/** Los datos para ubicar el siniestro, uno por línea. */
const referencia = (s: Siniestro): string[] =>
  [
    `- Asegurado: ${s.partyName ?? 'sin nombre'}`,
    s.policyNumber === null ? null : `- Póliza: ${s.policyNumber}`,
    s.claimNumber === null ? null : `- Siniestro n.º: ${s.claimNumber}`,
    s.occurredOn === null ? null : `- Fecha del hecho: ${fechaCorta(s.occurredOn)}`,
    s.location === null ? null : `- Lugar: ${s.location}`,
  ].filter((l) => l !== null)

const numerada = (lista: readonly string[]): string[] => lista.map((l, i) => `${String(i + 1)}) ${l}`)

/** Lo que hace falta para cargar la denuncia, según el tipo de siniestro. */
const datosParaDenunciar = (s: Siniestro): string[] => {
  const comunes = ['Día y hora en que ocurrió', 'Lugar, con dirección detallada y código postal']
  const contacto = 'Nombre, celular y correo de la persona de contacto'
  if (s.eventType === 'CRISTALES')
    return numerada([
      ...comunes,
      'Cómo ocurrió y qué cristal se rompió (si es una ventanilla, de qué lado)',
      ...(esDeAuto(s) ? ['Foto del cristal dañado, donde se vea la patente', 'Foto del carnet de conducir'] : ['Foto del cristal dañado']),
      'Dónde querés hacer el cambio',
      contacto,
    ])
  if (esDeAuto(s) && s.eventType !== 'ROBO')
    return [
      ...numerada([
        ...comunes,
        'Relato de cómo ocurrió',
        'Patente, y descripción y fotos de los daños de tu vehículo',
        'Foto del carnet de conducir y celular de quien manejaba',
      ]),
      '',
      'Si participó otro vehículo:',
      ...numerada([
        'Compañía de seguro y n.º de póliza',
        'Marca, modelo y patente',
        'Descripción y foto de los daños',
        'Foto del carnet de conducir y del DNI, y celular del conductor',
      ]),
    ]
  return numerada([
    ...comunes,
    'Relato breve de lo que ocurrió',
    ...(s.eventType === 'ROBO' ? ['Denuncia policial o de fiscalía, con la misma dirección exacta que nos pasás a nosotros', 'Detalle de lo robado'] : ['Fotos donde se vea el daño']),
    `${contacto}, para coordinar la inspección`,
  ])
}

const PEDIDO = 'Pedido de documentación enviado al asegurado'

/** Lo que falta de Documentación. En el primer pedido de un robo en un local o vivienda, la lista que piden los liquidadores. */
const loQueFalta = (s: Siniestro, primerPedido: boolean): string[] => {
  const cbu = 'Constancia de CBU de una cuenta en pesos a nombre del titular de la póliza, descargada del Home Banking'
  if (primerPedido && s.eventType === 'ROBO' && !esDeAuto(s))
    return numerada([
      'Presupuestos de reparación de los daños, con materiales y mano de obra por separado',
      'Presupuestos de reposición de lo robado',
      'Facturas de compra de lo robado',
      'Fotos del lugar por donde entraron y de los daños',
      'Fotos del lugar donde estaban los bienes',
      'Detalle firmado de los bienes, con el monto de cada uno y el total',
      cbu,
    ])
  const docs = pendientes(s, 'DOCUMENTACION')
    .map((r) => r.name)
    .filter((n) => n !== DOCUMENTATION_DELIVERED_REQUIREMENT && n !== PEDIDO)
  return numerada([...docs, ...(primerPedido && !esDeAuto(s) ? [cbu] : [])])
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
  const nombre = para === 'ASEGURADO' ? saludoDe(s.partyFirstName, s.partyName) : pila(d.nombre)
  const mail = (...lineas: readonly string[]) => ({
    asunto: asuntoDe(s),
    cuerpo: [nombre === '' ? 'Buen día.' : `Hola, ${nombre}.`, '', ...lineas, '', 'Saludos,', ...d.cierre].join('\n'),
  })
  const alAsegurado = para === 'ASEGURADO'
  const propio = (paso.para === 'ASEGURADO') === alAsegurado
  const requisito = propio ? (paso.requisito?.nombre ?? null) : null
  const elSiniestro = `${alAsegurado ? 'tu' : 'el'} siniestro${s.claimNumber === null ? '' : ` n.º ${s.claimNumber}`}`

  if (alAsegurado) {
    const compania = s.insurerName ?? 'la compañía'
    switch (requisito) {
      case 'Contacto del asegurado verificado':
        return mail(
          `Para hacer la denuncia en ${compania}, necesito que me envíes lo siguiente:`,
          '',
          ...datosParaDenunciar(s),
          '',
          'Podés contestar acá mismo, punto por punto. Cualquier consulta, no dudes en llamarme.',
        )
      case PEDIDO:
      case 'Fotos o constancias del daño':
      case 'Presupuesto o detalle de daños':
        return mail(
          requisito === PEDIDO ? `Para avanzar con ${elSiniestro}, ${compania} necesita:` : `Para poder avanzar con ${elSiniestro}, nos está faltando:`,
          '',
          ...loQueFalta(s, requisito === PEDIDO),
          '',
          'Si no tenés alguno, avisame y vemos con la compañía qué alternativa acepta. Quedo a la espera de tu respuesta.',
        )
      case 'Liquidación aceptada por el asegurado':
        return mail(
          `${compania} nos envió la liquidación de ${elSiniestro} y te la adjunto. Revisala y, si estás de acuerdo, respondeme con:`,
          '',
          ...numerada([
            'Tu aceptación de la liquidación',
            'El correo donde querés recibir el código (token) para firmar, si la compañía lo pide',
            'Constancia de CBU de una cuenta en pesos a nombre del titular, descargada del Home Banking',
          ]),
          '',
          'Si algo no te cierra, lo vemos juntos antes de responderle a la compañía.',
        )
      case 'Asegurado recibió la indemnización':
        return mail(
          `${compania} nos informó que ya hizo la transferencia por ${elSiniestro}.`,
          '',
          '¿Me confirmás si se acreditó? Así damos por cerrada la gestión.',
        )
      case null: {
        const espera =
          s.status === 'ESPERANDO_COMPANIA'
            ? `Estamos a la espera de la respuesta de ${compania}.`
            : s.status === 'ESPERANDO_CLIENTE'
              ? 'Para avanzar necesitamos lo que te pedimos.'
              : 'Lo estamos gestionando nosotros.'
        return mail(
          `Te cuento cómo va ${elSiniestro}: está en la etapa de ${CLAIM_STAGE_LABELS[s.stage]}. ${espera}`,
          '',
          'Te tendré al tanto de las novedades. Si alguien de la compañía se comunica con vos, te pido que me avises.',
        )
      }
      default:
        return mail(`Para poder avanzar con ${elSiniestro}, nos está faltando: ${requisito}.`, '', 'Quedo a la espera de tu respuesta.')
    }
  }

  const datos = referencia(s)
  if (paso.tema === 'RECLAMO_RESPUESTA' && s.documentationCompleteAt !== null)
    return mail(
      `Te escribo por este siniestro. La documentación completa se entregó el ${fechaCorta(s.documentationCompleteAt)}:`,
      '',
      ...datos,
      '',
      'Ya pasaron los 30 días que tiene la compañía para pronunciarse (art. 56, Ley 17.418) y no tenemos respuesta. Te pido que nos informes el estado y la fecha en que vamos a tener la resolución.',
      '',
      'Quedamos a la espera de tu respuesta. Desde ya, gracias.',
    )
  const aceptada = cumplidoEl(s, ACEPTADA)
  if (paso.tema === 'RECLAMO_PAGO' && aceptada !== null)
    return mail(
      `El asegurado aceptó la liquidación de este siniestro el ${fechaCorta(aceptada)}:`,
      '',
      ...datos,
      '',
      'El plazo para pagar es de 15 días desde la aceptación (art. 49, Ley 17.418). Ya venció y no tenemos noticias del pago. Te pido que nos informes la fecha en que se va a hacer la transferencia.',
      '',
      'Quedamos a la espera de tu respuesta. Desde ya, gracias.',
    )
  if (paso.tema === 'REVISION')
    return mail(
      'Revisamos la liquidación de este siniestro:',
      '',
      ...datos,
      '',
      'Antes de que el asegurado la acepte, te pedimos que revisen estos puntos:',
      '',
      ...numerada([
        '[completar: la quita o reducción aplicada y por qué no corresponde]',
        '[completar: el bien o concepto que quedó afuera y por qué corresponde incluirlo]',
        '[completar: la depreciación aplicada y qué valor corresponde]',
      ]),
      '',
      'Te pedimos también que nos informes la antigüedad que consideraron, el método de valuación y los antecedentes de mercado que usaron.',
      '',
      'Queremos resolverlo rápido, con una liquidación que contemple las condiciones de la póliza. Quedamos a la espera de tu respuesta. Desde ya, gracias.',
    )
  if (paso.tema === 'RECONSIDERACION')
    return mail(
      'Te escribo por el rechazo de este siniestro, que nos comunicaron el [completar: fecha]:',
      '',
      ...datos,
      '',
      'Pedimos que revisen la decisión, por estos motivos:',
      '',
      ...numerada([
        '[completar: qué dice la denuncia o la documentación que contradice el rechazo]',
        '[completar: qué dice la póliza sobre este caso]',
      ]),
      '',
      'Por eso, te pedimos que:',
      '',
      ...numerada([
        'Reconsideren el rechazo y vuelvan a evaluar el siniestro.',
        'Nos indiquen en qué texto de la póliza se funda el rechazo y cómo se aplica a este caso.',
        'Nos envíen los antecedentes que usaron: informe del liquidador, inspecciones y constancias.',
      ]),
      '',
      'Este pedido no implica renunciar a los derechos y acciones del asegurado bajo la póliza y la ley. Quedamos a la espera de una respuesta fundada.',
    )
  switch (requisito) {
    case 'Denuncia presentada a la compañía':
      return mail(
        'Te adjunto la denuncia que realizamos por este siniestro:',
        '',
        ...datos,
        ...(s.narrative === null ? [] : ['', `Qué pasó: ${s.narrative}`]),
        '',
        'Quedamos a la espera de que nos indiques los pasos a seguir. Desde ya, gracias.',
      )
    case DOCUMENTATION_DELIVERED_REQUIREMENT:
      return mail(
        'Te adjunto la documentación completa de este siniestro:',
        '',
        ...datos,
        '',
        'Agradezco que me confirmes la recepción y si falta algo. Desde ya, gracias por tu gestión.',
      )
    case 'Inspección o peritaje realizado':
      return mail(
        '¿Nos confirmás si hay que coordinar una inspección por este siniestro y para cuándo sería?',
        '',
        ...datos,
        '',
        'Quedamos a la espera de tu respuesta. Desde ya, gracias.',
      )
    case INSURER_RESPONSE_REQUIREMENT:
      return mail('¿Pudieron avanzar con la liquidación de este siniestro?', '', ...datos, '', 'Quedamos a la espera de tu respuesta. Desde ya, gracias.')
    case 'Indemnización transferida por la compañía':
      return mail(
        'El asegurado aceptó la liquidación de este siniestro:',
        '',
        ...datos,
        '',
        'Agradezco si pudieras darme la fecha de pago, para avisarle al asegurado. Desde ya, gracias.',
      )
    default:
      return mail('¿Tenés novedades de este siniestro?', '', ...datos, '', 'Quedamos a la espera de tu respuesta. Desde ya, gracias.')
  }
}
