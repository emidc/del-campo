// Los textos que Broker OS precarga para escribirle al cliente (propuesta «Comunicación con
// clientes», 10/12/2026). Funciones puras: la persona revisa y puede cambiar el texto antes
// de enviarlo. El aviso de renovación no lleva el premio (Emiliano).

/** Las formas societarias, que en una razón social quedan en mayúsculas. */
const SIGLAS = new Set(['SA', 'S.A.', 'SAS', 'S.A.S.', 'SRL', 'S.R.L.', 'SH', 'S.H.', 'SAU', 'S.A.U.', 'SC', 'S.C.', 'SCA', 'SE', 'UTE', 'SGR'])
/** Las palabras que en un nombre van en minúscula, salvo al principio. */
const CONECTORES = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'y', 'e', 'en'])

const capitalizar = (palabra: string): string =>
  palabra.length === 0 ? palabra : palabra.charAt(0).toLocaleUpperCase('es') + palabra.slice(1).toLocaleLowerCase('es')

/**
 * Cómo empieza el saludo. Una persona, por su nombre de pila; una empresa, por su nombre,
 * sin mayúsculas sostenidas («GRUPO COMUNICARTE SRL» → «Grupo Comunicarte SRL»).
 */
export const saludoDe = (nombreDePila: string | null, nombre: string | null): string => {
  const pila = (nombreDePila ?? '').trim().split(/\s+/)[0] ?? ''
  if (pila !== '') return capitalizar(pila)
  const entero = (nombre ?? '').trim().replace(/\s+/g, ' ')
  if (entero === '') return ''
  if (entero !== entero.toLocaleUpperCase('es')) return entero
  return entero
    .split(' ')
    .map((p, i) => {
      if (i === 0) return capitalizar(p)
      if (SIGLAS.has(p)) return p
      const minuscula = p.toLocaleLowerCase('es')
      return CONECTORES.has(minuscula) ? minuscula : capitalizar(p)
    })
    .join(' ')
}

/** `2026-12-01` → `01/12/2026`. */
export const fechaCorta = (iso: string): string => {
  const [anio = '', mes = '', dia = ''] = iso.slice(0, 10).split('-')
  return `${dia}/${mes}/${anio}`
}

/** `2026-11-25` → `25-11`, como el equipo escribe el vencimiento por WhatsApp. */
export const diaYMes = (iso: string): string => {
  const [, mes = '', dia = ''] = iso.slice(0, 10).split('-')
  return `${dia}-${mes}`
}

/** Lo que va después de «Saludos,»: el nombre y Del Campo Broker, o nada si sigue la firma de Gmail. */
export const cierre = (firma: string | null): string[] => (firma === null ? [] : [...(firma === '' ? [] : [firma]), 'Del Campo Broker'])

export interface DatosDePolizaRenovada {
  readonly saludo: string
  readonly riesgo: string | null
  readonly compania: string
  readonly numero: string
  readonly inicio: string
  readonly fin: string
  readonly formaDePago: string | null
  readonly enlace: string
  /** Nombre y apellido de quien envía, vacío si no cargó su nombre; `null` si abajo va su firma de Gmail. */
  readonly firma: string | null
}

/** Cómo el mail de renovación da la póliza: con el enlace de Drive, como sale por defecto. */
export const parrafoDelEnlace = (enlace: string): string => `Podés ver y descargar la póliza desde este enlace:\n${enlace}`

/** El mismo párrafo cuando la póliza va adjunta: lo pone el modal al tocar «Adjuntar la póliza». */
export const PARRAFO_DEL_ADJUNTO = 'Te enviamos la póliza adjunta a este correo.'

export const mailDePolizaRenovada = (d: DatosDePolizaRenovada): { readonly asunto: string; readonly cuerpo: string } => {
  const riesgo = (d.riesgo ?? '').trim()
  const pago = (d.formaDePago ?? '').trim()
  return {
    asunto: `Tu póliza renovada: ${d.compania} n.º ${d.numero}`,
    cuerpo: [
      d.saludo === '' ? 'Hola:' : `Hola, ${d.saludo}:`,
      '',
      `¿Cómo estás? Te cuento que ya renovamos tu póliza${riesgo === '' ? '' : ` de ${riesgo.toLocaleLowerCase('es')}`} con ${d.compania}. Estos son los datos de la póliza nueva:`,
      '',
      `• Póliza n.º: ${d.numero}`,
      `• Vigencia: del ${fechaCorta(d.inicio)} al ${fechaCorta(d.fin)}`,
      ...(pago === '' ? [] : [`• Forma de pago: ${pago}`]),
      '',
      parrafoDelEnlace(d.enlace),
      '',
      'Te recomendamos tenerla a mano. Cualquier duda o cambio que necesites, respondé este correo.',
      '',
      'Saludos,',
      ...cierre(d.firma),
    ].join('\n'),
  }
}

const IMPORTE = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Un importe guardado («60022») como se escribe al cliente: `$ 60.022,00`, o `US$` en dólares. `null` sin importe. */
export const importeEnTexto = (valor: string | null, moneda: string | null): string | null => {
  const n = valor === null || valor.trim() === '' ? Number.NaN : Number(valor)
  if (!Number.isFinite(n)) return null
  const signo = moneda === 'USD' ? 'US$' : moneda === null || moneda === '' || moneda === 'ARS' ? '$' : moneda
  return `${signo} ${IMPORTE.format(n)}`
}

export interface DatosDeRecordatorioDePago {
  readonly saludo: string
  readonly riesgo: string | null
  readonly compania: string
  readonly numero: string
  readonly cuota: number
  readonly total: number
  readonly vencimiento: string
  /** Ya escrito, con su moneda; `null` si la cuota no tiene importe. */
  readonly importe: string | null
  /** La cuota ya venció: no es «la próxima». */
  readonly vencida: boolean
  /** Nombre y apellido de quien envía, vacío si no cargó su nombre; `null` si abajo va su firma de Gmail. */
  readonly firma: string | null
}

/** El recordatorio de una cuota, con el texto que usa el equipo por WhatsApp. */
export const mailDeRecordatorioDePago = (d: DatosDeRecordatorioDePago): { readonly asunto: string; readonly cuerpo: string } => {
  const riesgo = (d.riesgo ?? '').trim()
  return {
    asunto: `Recordatorio de pago: cuota ${String(d.cuota)} de tu póliza n.º ${d.numero}`,
    cuerpo: [
      d.saludo === '' ? 'Hola:' : `Hola, ${d.saludo}:`,
      '',
      `Te escribo para dejarte el detalle de la ${d.vencida ? 'cuota pendiente' : 'próxima cuota'} de tu seguro${riesgo === '' ? '' : ` de ${riesgo}`} (póliza ${d.numero} - ${d.compania}):`,
      '',
      `• Cuota: ${String(d.cuota)} de ${String(d.total)}`,
      `• Vencimiento: ${fechaCorta(d.vencimiento)}`,
      ...(d.importe === null ? [] : [`• Importe: ${d.importe}`]),
      '',
      'Una vez realizado el pago, por favor respondé este correo con el comprobante para que podamos aplicarlo a tu póliza.',
      '',
      'Quedo a disposición por cualquier consulta.',
      '',
      'Saludos,',
      ...cierre(d.firma),
    ].join('\n'),
  }
}

/** El WhatsApp de Del Campo, como se escribe al cliente. */
export const WHATSAPP_DE_DEL_CAMPO = '+54 9 261 244-3475'

/** El saludo de cumpleaños (vista Marketing, 21/12/2026). Sin venta. */
export const mailDeCumpleanos = (d: { readonly saludo: string; readonly firma: string | null }): { readonly asunto: string; readonly cuerpo: string } => ({
  asunto: d.saludo === '' ? '¡Feliz cumpleaños!' : `¡Feliz cumpleaños, ${d.saludo}!`,
  cuerpo: [
    d.saludo === '' ? 'Hola:' : `Hola, ${d.saludo}:`,
    '',
    '¡Feliz cumpleaños! Todo el equipo de Del Campo Broker te desea un muy lindo día y un gran año.',
    '',
    'Un abrazo,',
    ...cierre(d.firma),
  ].join('\n'),
})

/** «1 año», «5 años». */
export const textoDeAnios = (anios: number): string => (anios === 1 ? '1 año' : `${String(anios)} años`)

/** El aniversario como cliente de Del Campo: un agradecimiento, sin venta. */
export const mailDeAniversario = (d: { readonly saludo: string; readonly anios: number; readonly firma: string | null }): { readonly asunto: string; readonly cuerpo: string } => ({
  asunto: `¡${textoDeAnios(d.anios)} con Del Campo Broker!`,
  cuerpo: [
    d.saludo === '' ? 'Hola:' : `Hola, ${d.saludo}:`,
    '',
    `Por estos días se cumplen ${textoDeAnios(d.anios)} desde que nos confiaste tu primer seguro. ¡Gracias por elegirnos todo este tiempo!`,
    '',
    'Seguimos a disposición para lo que necesites: respondé este correo o escribinos por WhatsApp al ' + WHATSAPP_DE_DEL_CAMPO + '.',
    '',
    'Un abrazo,',
    ...cierre(d.firma),
  ].join('\n'),
})

export interface DatosDeBienvenida {
  readonly saludo: string
  readonly riesgo: string | null
  readonly compania: string
  readonly numero: string
  /** Nombre y apellido de quien envía, vacío si no cargó su nombre; `null` si abajo va su firma de Gmail. */
  readonly firma: string | null
}

/**
 * La bienvenida de un cliente nuevo, con un instructivo breve: cómo avisar un siniestro y a
 * quién escribir. Pide el permiso para contarle de otras coberturas. Sin venta.
 */
export const mailDeBienvenida = (d: DatosDeBienvenida): { readonly asunto: string; readonly cuerpo: string } => {
  const riesgo = (d.riesgo ?? '').trim()
  return {
    asunto: 'Te damos la bienvenida a Del Campo Broker',
    cuerpo: [
      d.saludo === '' ? 'Hola:' : `Hola, ${d.saludo}:`,
      '',
      `Gracias por confiar en nosotros. Tu póliza${riesgo === '' ? '' : ` de ${riesgo.toLocaleLowerCase('es')}`} con ${d.compania} (n.º ${d.numero}) ya está emitida. Te dejamos lo esencial:`,
      '',
      `• Si tenés un siniestro, avisanos dentro de los 3 días, como pide la Ley de Seguros: respondé este correo o escribinos por WhatsApp al ${WHATSAPP_DE_DEL_CAMPO}. Te acompañamos con la denuncia.`,
      `• Para cualquier consulta o cambio, escribinos a este mismo correo o por WhatsApp al ${WHATSAPP_DE_DEL_CAMPO}.`,
      '• Cada tanto podemos contarte de coberturas que te convengan. Si te interesa, respondé este correo con un «sí».',
      '',
      'Saludos,',
      ...cierre(d.firma),
    ].join('\n'),
  }
}
