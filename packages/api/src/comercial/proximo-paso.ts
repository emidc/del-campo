// El próximo paso de una oportunidad comercial y los mails de cada etapa. Funciones puras: la
// ficha muestra el paso y `envios/comercial.ts` prepara el mail. El texto sale a nombre de
// quien envía, que lo revisa antes: `[completar: …]` y `[revisar: …]` no dejan enviarlo.

import type { CommercialStage, Opportunity } from '@del-campo/db'
import { ART, COMMERCIAL_REQUIREMENTS as R, commercialStage } from '@del-campo/db'

export type DestinatarioComercial = 'CLIENTE' | 'COMPANIA'

interface Plantilla {
  readonly nombre: string
  readonly para: DestinatarioComercial
  /** Días hasta el próximo contacto que se propone al enviarlo. */
  readonly dias: number
  /** El requisito que cumple. */
  readonly cumple?: string
  /** El mail lo pide pero no alcanza: quien envía decide si ya está hecho. */
  readonly aConfirmar?: boolean
  readonly asunto: string
  readonly cuerpo: string
}

const DOS = '[completar: día y hora] o [completar: otro día y hora]'
const REF = '- Asegurado: {cliente}\n- Cobertura: {cobertura}\n- Inicio de vigencia: [completar: fecha]'

const PLANTILLAS = {
  PRIMER_CONTACTO: {
    nombre: 'Primer contacto',
    para: 'CLIENTE',
    dias: 3,
    cumple: R.primerContacto,
    asunto: '{cliente}: tu seguro de {cobertura}',
    cuerpo: `Te escribo de Del Campo Broker, somos un broker de seguros de Mendoza. [completar: cómo llegaste a esta persona].

Me gustaría conocer cómo trabajan en {cliente} y revisar con vos el seguro de {cobertura}: qué tenés hoy, qué te preocupa y si hay algo para ajustar. Si lo que tenés está bien, también te lo voy a decir.

Con una charla de 15 minutos alcanza para empezar, no hace falta que prepares nada.

¿Te queda mejor ${DOS}?`,
  },
  PRIMER_CONTACTO_ART: {
    nombre: 'Primer contacto, ART',
    para: 'CLIENTE',
    dias: 3,
    cumple: R.primerContacto,
    asunto: '{cliente}: revisión de la ART',
    cuerpo: `Te escribo de Del Campo Broker, somos un broker de seguros de Mendoza. [completar: cómo llegaste a esta persona].

Quería proponerte revisar la ART de {cliente}. Miramos la alícuota que pagan hoy y qué se está haciendo en prevención, y vemos si conviene pedir otras alternativas. Si no encontramos nada mejor, te lo digo también.

Para empezar necesito un solo documento: el último formulario F.931 presentado. Suele tenerlo el contador o quien liquida los sueldos.

¿Me lo podés mandar respondiendo este mail, o preferís que se lo pida a otra persona?`,
  },
  PEDIR_DATOS: {
    nombre: 'Pedido de datos',
    para: 'CLIENTE',
    dias: 3,
    asunto: '{cliente}: datos para cotizar',
    cuerpo: `{gracias}

Para pedir la cotización de {cobertura} necesito:

{datos}

Podés responder este mail con lo que tengas a mano y después completamos el resto. Si algún punto lo maneja otra persona, pasame su contacto y se lo pido yo.

¿Podrás enviármelo antes del [completar: fecha]?`,
  },
  RECORDAR_DATOS: {
    nombre: 'Recordatorio de datos',
    para: 'CLIENTE',
    dias: 3,
    asunto: '{cliente}: lo que falta para cotizar',
    cuerpo: `Para pedir la cotización de {cobertura} todavía me falta esto:

{datos}

Si te resulta más fácil, mandame una foto por WhatsApp o pasame el contacto de quien lo tiene y me ocupo yo. Y si algún dato no lo tenés, avisame: consulto con la compañía si podemos avanzar igual.

Apenas esté completo hago el pedido y te cuento para cuándo espero las respuestas.

¿Me lo podés mandar esta semana o preferís que lo retomemos en otra fecha?`,
  },
  PEDIR_COTIZACION: {
    nombre: 'Pedido de cotización',
    para: 'COMPANIA',
    dias: 3,
    cumple: R.pedida,
    asunto: 'COTIZACIÓN {cliente} / {cobertura}',
    cuerpo: `Te pedimos cotización para este riesgo:

- Asegurado: {cliente}
- CUIT: [completar: CUIT]
- Cobertura: {cobertura}
- Actividad: [completar: actividad]
- Inicio de vigencia: [completar: fecha]
- Datos del riesgo: [completar: sumas, nómina o detalle, o «van adjuntos»]
- Siniestros de los últimos años: [completar: detalle o «sin siniestros»]

Por favor, incluí coberturas, exclusiones, franquicias, premio, formas de pago y hasta cuándo vale la cotización. Si no pueden tomarlo, o si ya tienen un pedido de otro productor por este asegurado, avisanos así lo resolvemos ahora.

¿Nos confirmás para qué día la podemos tener? Desde ya, gracias.`,
  },
  RECLAMAR_COTIZACION: {
    nombre: 'Reclamo de cotización',
    para: 'COMPANIA',
    dias: 2,
    asunto: 'COTIZACIÓN {cliente} / {cobertura}: pedido pendiente',
    cuerpo: `El [completar: fecha del pedido] te pedimos esta cotización y todavía no tenemos respuesta:

${REF}

Quedamos en presentarle las opciones al cliente el [completar: fecha] y nos gustaría incluir la de ustedes. Si les falta algún dato, decinos cuál y lo pedimos hoy mismo. Si no es un riesgo que puedan tomar, también nos sirve saberlo.

¿Nos confirmás qué día la vamos a tener? Desde ya, gracias.`,
  },
  PROPUESTA: {
    nombre: 'Envío de la propuesta',
    para: 'CLIENTE',
    dias: 3,
    cumple: R.presentada,
    asunto: '{cliente}: propuesta de {cobertura}',
    cuerpo: `Te adjunto la propuesta de {cobertura} para {cliente}. En resumen:

- Hoy tenés: {actual}
- Te proponemos: {propuesta}
- Qué cambia: [completar: cobertura, franquicia y premio, a favor y en contra]
- Válida hasta: {vale}

Cuando hablamos, lo importante para vos era esto: {busca}. Por eso te recomendamos [completar: opción y motivo].

Prefiero que la veamos juntos, son 15 minutos y te muestro también lo que no cubre. ¿Te llamo el ${DOS}?`,
  },
  SEGUIMIENTO_1: {
    nombre: 'Seguimiento, día 3',
    para: 'CLIENTE',
    dias: 4,
    asunto: '{cliente}: ¿pudiste ver la propuesta?',
    cuerpo: `El {fecha_propuesta} te mandé la propuesta de {cobertura}. Quería saber si la pudiste ver y si quedó algo sin explicar.

Lo que más conviene mirar es [completar: el punto que más cambia respecto de lo que tiene hoy]. Si la decisión la tomás con alguien más, puedo sumarme a esa charla o prepararte un resumen de una página.

Para avanzar, contestame con una de estas dos:

1) La vi y tengo dudas: te llamo.
2) Todavía no la vi: decime qué día te escribo.

¿Cuál va?`,
  },
  SEGUIMIENTO_2: {
    nombre: 'Seguimiento, día 7',
    para: 'CLIENTE',
    dias: 8,
    asunto: '{cliente}: algo más sobre la propuesta de {cobertura}',
    cuerpo: `Me quedé pensando en la propuesta del {fecha_propuesta} y en lo que me habías contado que buscabas: {busca}.

Sobre eso quiero sumarte algo que no estaba en el mail anterior: [completar: respuesta a su duda, otra opción o una aclaración de la compañía].

Si lo que te frena es otra cosa, el precio, la cobertura o el momento, decímelo con confianza. Con eso veo si puedo ajustar la propuesta o si conviene dejarla como está.

¿Qué tendría que cambiar para que te sirva?`,
  },
  SEGUIMIENTO_3: {
    nombre: 'Último seguimiento, día 15',
    para: 'CLIENTE',
    dias: 5,
    asunto: '{cliente}: ¿seguimos o lo dejamos para más adelante?',
    cuerpo: `Te escribí por la propuesta de {cobertura} del {fecha_propuesta} y no quiero insistirte si no es el momento.

Contestame con un número y hago eso:

1) Sigamos: te llamo esta semana.
2) Más adelante: decime en qué mes y te escribo ahí.
3) No por ahora: la cierro y no te escribo más por este tema.

Cualquiera de las tres está bien. Si es la 3 y me contás el motivo, me ayuda a mejorar. Si la retomamos más adelante, voy a actualizar la cotización, porque las condiciones pueden cambiar.

¿Cuál preferís?`,
  },
  ACEPTACION: {
    nombre: 'Aceptación y próximos pasos',
    para: 'CLIENTE',
    dias: 2,
    asunto: '{cliente}: avanzamos con {cobertura}',
    cuerpo: `Gracias por la confianza. Avanzamos con esto: {propuesta}.

Los pasos que siguen:

1) Me confirmás los datos de abajo.
2) Le pido la emisión a la compañía.
3) Reviso que la póliza salga como lo acordamos y te la mando.

Si hoy tenés otra cobertura, no la des de baja hasta que te confirme por escrito desde cuándo rige la nueva.

Para pedir la emisión necesito que me respondas este mail con:

- Inicio de vigencia: [completar: fecha propuesta]
- Forma de pago: [completar: cuotas y medios disponibles]
- Datos de facturación: [completar: razón social y CUIT a confirmar]

¿Está todo bien así o corregimos algo?`,
  },
  PEDIR_EMISION: {
    nombre: 'Pedido de emisión',
    para: 'COMPANIA',
    dias: 2,
    cumple: R.emision,
    aConfirmar: true,
    asunto: 'EMISIÓN {cliente} / {cobertura}',
    cuerpo: `El cliente aceptó la propuesta. Te pedimos la emisión:

${REF}
- Condiciones acordadas: {propuesta}
- Forma de pago: [completar: cuotas y medio]

Antes de emitir, por favor confirmanos que las condiciones son las cotizadas. Necesitamos la póliza y la constancia de cobertura desde la fecha de inicio.

¿Para qué día la podemos tener? Desde ya, gracias.`,
  },
  POSTERIOR: {
    nombre: 'Contacto posterior a la emisión',
    para: 'CLIENTE',
    dias: 3,
    asunto: '{cliente}: ¿quedó todo bien con tu póliza?',
    cuerpo: `Ya pasaron unos días desde que se emitió tu póliza de {cobertura} y quiero asegurarme de que haya quedado bien.

Cuando la contrataste, lo que buscabas era esto: {busca}. Me gustaría repasar con vos si la póliza responde a eso, y si cambió algo en {cliente} que tengamos que actualizar: actividad, sumas, personal o ubicaciones.

Son 10 minutos por teléfono. Si surge algo para corregir, me ocupo yo con la compañía.

¿Te llamo el ${DOS}?`,
  },
} as const satisfies Record<string, Plantilla>

export type PlantillaComercial = keyof typeof PLANTILLAS
export const PLANTILLAS_COMERCIALES = Object.keys(PLANTILLAS) as readonly PlantillaComercial[]
export const plantillaComercial = (p: PlantillaComercial): Plantilla => PLANTILLAS[p]
export const esPlantillaComercial = (valor: unknown): valor is PlantillaComercial =>
  typeof valor === 'string' && (PLANTILLAS_COMERCIALES as readonly string[]).includes(valor)

const WHATSAPP = {
  SEGUIMIENTO_3:
    'Hola{coma}. Te escribí por la propuesta de {cobertura} del {fecha_propuesta} y no quiero insistirte de más. ¿Qué preferís? 1) Te llamo esta semana. 2) Lo vemos más adelante, decime en qué mes. 3) Lo cerramos. Cualquiera está bien.',
  ACEPTACION:
    '¡Gracias por la confianza{coma}! Te mandé un mail con los datos que necesito para pedir la emisión de {cobertura}. ¿Me los confirmás hoy? Si tenés otra cobertura, no la des de baja hasta que te confirme la nueva.',
} as const
export type WhatsappComercial = keyof typeof WHATSAPP

/** Desde cuántos contactos sin respuesta hay que decidir si se sigue. */
export const SIN_RESPUESTA_MAXIMO = 3
/** A los cuántos días de la propuesta se vuelve a escribir. */
export const DIAS_DE_SEGUIMIENTO = [3, 7, 15] as const

const SEGUIMIENTOS: readonly { readonly que: string; readonly plantilla: PlantillaComercial }[] = [
  { que: 'Preguntarle si la vio y qué dudas tiene', plantilla: 'SEGUIMIENTO_1' },
  { que: 'Resolver lo que lo frena, con algo nuevo', plantilla: 'SEGUIMIENTO_2' },
  { que: 'Preguntarle si seguimos, más adelante o lo cerramos', plantilla: 'SEGUIMIENTO_3' },
]

export interface PasoComercial {
  readonly que: string
  /** El mail del paso; `null` si es una llamada o algo interno. */
  readonly plantilla: PlantillaComercial | null
  readonly whatsapp: WhatsappComercial | null
  readonly detalle: string | null
  /** Le gana a lo acordado en el último contacto. */
  readonly urgente: 'COTIZACION_VENCIDA' | 'SIN_RESPUESTA' | null
}

export const diaMes = (iso: string): string => `${String(Number(iso.slice(8, 10)))}/${String(Number(iso.slice(5, 7)))}`

export const cotizacionVencida = (o: Opportunity, hoy: string): boolean =>
  o.closedOn === null && commercialStage(o) === 'PROPUESTA' && o.proposalValidUntil !== null && o.proposalValidUntil < hoy

export const sinRespuesta = (o: Opportunity): boolean => commercialStage(o) === 'PROPUESTA' && o.unanswered >= SIN_RESPUESTA_MAXIMO

/** El paso que se sugiere: primero lo urgente; después, el del primer requisito pendiente. */
export const pasoSugerido = (o: Opportunity, hoy: string): PasoComercial => {
  const paso = (que: string, resto: Partial<PasoComercial> = {}): PasoComercial => ({
    que,
    plantilla: null,
    whatsapp: null,
    detalle: null,
    urgente: null,
    ...resto,
  })
  if (cotizacionVencida(o, hoy)) return paso(`Actualizar la cotización: venció el ${diaMes(o.proposalValidUntil ?? hoy)}`, { urgente: 'COTIZACION_VENCIDA' })
  // El último mensaje tiene sus días: recién cuando llega la fecha hay que decidir.
  if (sinRespuesta(o) && o.nextContactOn <= hoy) return paso('Decidir: pausar o cerrar', { urgente: 'SIN_RESPUESTA' })
  const etapa = commercialStage(o)
  const pendiente = o.requirements.find((r) => r.stage === etapa && !r.done)?.name
  const art = o.coverage === ART
  switch (etapa) {
    case 'CONTACTO':
      return pendiente === R.primerContacto
        ? paso(art ? 'Presentarte y pedir el F.931' : 'Presentarte y proponer una charla', { plantilla: art ? 'PRIMER_CONTACTO_ART' : 'PRIMER_CONTACTO' })
        : paso('Llamar para saber qué tiene, quién decide y qué busca', { detalle: 'Llamada' })
    case 'DATOS':
      return pendiente === R.visita
        ? paso('Coordinar la visita con quien decide', { detalle: 'WhatsApp o llamada' })
        : o.dataRequested
          ? paso('Recordarle los datos que faltan', { plantilla: 'RECORDAR_DATOS' })
          : paso('Pedirle los datos para cotizar', { plantilla: 'PEDIR_DATOS' })
    case 'COTIZACION':
      return pendiente === R.pedida
        ? paso('Pedir la cotización a las compañías', { plantilla: 'PEDIR_COTIZACION' })
        : pendiente === R.respuestas
          ? paso('Reclamar las cotizaciones que faltan', { plantilla: 'RECLAMAR_COTIZACION' })
          : paso('Armar la comparativa', { detalle: 'Se resuelve en Del Campo' })
    case 'PROPUESTA': {
      if (pendiente === R.presentada) return paso('Presentar la propuesta a quien decide', { plantilla: 'PROPUESTA' })
      const sigue = SEGUIMIENTOS[o.unanswered]
      return sigue === undefined
        ? paso('Esperar su respuesta al último mensaje', { detalle: 'Si no contesta, ese día decidís si pausar o cerrar' })
        : paso(sigue.que, { plantilla: sigue.plantilla, whatsapp: sigue.plantilla === 'SEGUIMIENTO_3' ? 'SEGUIMIENTO_3' : null })
    }
    case 'CIERRE':
      if (pendiente === R.emision)
        return o.acceptanceSent
          ? paso('Pedirle la emisión a la compañía', { plantilla: 'PEDIR_EMISION', whatsapp: 'ACEPTACION' })
          : paso('Confirmarle los próximos pasos al cliente', { plantilla: 'ACEPTACION' })
      return pendiente === R.cargada
        ? paso('Controlar la póliza y cargarla en Broker OS', { detalle: 'Se resuelve en Del Campo' })
        : paso('Confirmar que quedó bien asegurado', { plantilla: 'POSTERIOR' })
  }
}

/** Lo que se muestra como próximo paso: lo acordado en el último contacto, salvo algo urgente. */
export const proximoPasoComercial = (o: Opportunity, hoy: string): string => {
  const sugerido = pasoSugerido(o, hoy)
  return sugerido.urgente === null ? (o.nextStep ?? sugerido.que) : sugerido.que
}

export const sumarDias = (iso: string, dias: number): string => new Date(Date.parse(iso) + dias * 86_400_000).toISOString().slice(0, 10)

/** El próximo contacto que se propone al enviar un mail; el seguimiento cuenta desde la propuesta. */
export const proximoContactoTras = (o: Opportunity, p: PlantillaComercial, hoy: string): string => {
  const desde = p === 'SEGUIMIENTO_1' ? DIAS_DE_SEGUIMIENTO[1] : p === 'SEGUIMIENTO_2' ? DIAS_DE_SEGUIMIENTO[2] : null
  const fecha = desde === null || o.proposalSentOn === null ? null : sumarDias(o.proposalSentOn, desde)
  return fecha !== null && fecha > hoy ? fecha : sumarDias(hoy, PLANTILLAS[p].dias)
}

/** Sesenta días antes de que venza su póliza actual, si todavía no pasaron: cuándo volver a ofrecerle. */
export const antesDelVencimiento = (o: Opportunity, hoy: string): string | null => {
  const fecha = o.currentPolicyEndsOn === null ? null : sumarDias(o.currentPolicyEndsOn, -60)
  return fecha !== null && fecha > hoy ? fecha : null
}

const TAREAS: Readonly<Record<CommercialStage, (art: boolean) => readonly string[]>> = {
  CONTACTO: () => ['Revisar si ya tiene algo con nosotros', 'Preparar la primera charla'],
  DATOS: (art) => [...(art ? [] : ['Preparar la visita']), 'Revisar las pólizas que tiene hoy'],
  COTIZACION: () => ['Completar el formulario de la compañía', 'Armar la comparativa'],
  PROPUESTA: (art) => [art ? 'Pedir el listado de prestadores de la zona' : 'Consultar a la compañía por un ajuste', 'Preparar un resumen de una página'],
  CIERRE: () => ['Controlar la póliza contra lo acordado', 'Mandarle los certificados al cliente'],
}

/** Tareas que suelen hacer falta en la etapa. */
export const tareasSugeridas = (o: Opportunity): readonly string[] => TAREAS[commercialStage(o)](o.coverage === ART)

/** A quién saludar: quien decide, si es un nombre; si no, la persona. «La dueña» no es un nombre. */
export const nombreParaSaludar = (o: Opportunity): string | null => {
  const decide = o.requirements.find((r) => r.name === R.decide)?.answer ?? null
  if (decide === null) return o.firstName
  return /^\p{Lu}/u.test(decide) && !/^(el|la|los|las|su|un|una)\s/i.test(decide) ? (decide.split(/[ ,]/)[0] ?? null) : null
}

const llenar = (o: Opportunity, texto: string): string => {
  const dato = (nombre: string): string | null => o.requirements.find((r) => r.name === nombre)?.answer ?? null
  const nombre = nombreParaSaludar(o)
  const actual = dato(R.actual)
  const busca = dato(R.busca)
  const datos = o.requirements.filter((r) => r.stage === 'DATOS' && !r.done && r.name !== R.visita).map((r) => `- ${r.name}`)
  const visitado = o.requirements.some((r) => r.name === R.visita && r.done && !r.notApplicable)
  const valores: Readonly<Record<string, string>> = {
    cliente: o.partyName,
    coma: nombre === null ? '' : `, ${nombre}`,
    cobertura: o.coverage === ART ? ART : o.coverage === 'Otra' ? '[completar: cobertura]' : o.coverage.toLocaleLowerCase('es'),
    // Es una nota interna: se revisa antes de que la lea el cliente.
    busca: busca === null ? '[completar: qué busca]' : `[revisar: ${busca}]`,
    propuesta: o.proposal ?? '[completar: compañía, suma y premio]',
    fecha_propuesta: o.proposalSentOn === null ? '[completar: fecha]' : diaMes(o.proposalSentOn),
    actual: actual === null ? '[completar: qué tiene hoy]' : `${actual}${o.currentPolicyEndsOn === null ? '' : `, vence el ${diaMes(o.currentPolicyEndsOn)}`}`,
    vale: o.proposalValidUntil === null ? '[completar: fecha de vencimiento de la cotización]' : diaMes(o.proposalValidUntil),
    datos: datos.length === 0 ? '- [completar: qué falta]' : datos.join('\n'),
    gracias: visitado
      ? 'Gracias por la reunión. Nos sirvió conocer la operación más allá de las pólizas, sobre todo [completar: algo concreto que viste o que te contaron].'
      : 'Gracias por tu respuesta.',
  }
  return texto.replace(/\{(\w+)\}/g, (todo, clave: string) => valores[clave] ?? todo)
}

export const mailComercial = (o: Opportunity, p: PlantillaComercial, cierre: readonly string[]): { readonly asunto: string; readonly cuerpo: string } => {
  const plantilla = PLANTILLAS[p]
  const saludo = plantilla.para === 'CLIENTE' ? 'Hola{coma}.' : 'Buen día.'
  return {
    // Un asunto tiene una línea y un tope; el nombre del cliente puede ser largo.
    asunto: llenar(o, plantilla.asunto).replace(/\s+/g, ' ').slice(0, 200),
    cuerpo: [llenar(o, `${saludo}\n\n${plantilla.cuerpo}`), '', 'Saludos,', ...cierre].join('\n'),
  }
}

export const whatsappComercial = (o: Opportunity, w: WhatsappComercial): string => llenar(o, WHATSAPP[w])

/** Los mensajes tienen partes para completar o revisar: con una sin tocar, no salen. */
export const SIN_COMPLETAR = /\[(completar|revisar):/
