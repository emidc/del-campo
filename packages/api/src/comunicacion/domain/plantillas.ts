// Las plantillas de WhatsApp aprobadas por Meta (12/12/2026; textos en la propuesta
// «Comunicación con clientes»). Con plantilla se le puede escribir al cliente aunque la
// ventana de 24 h esté cerrada. El texto tiene que ser idéntico al aprobado: acá se usa para
// la vista previa y para guardar en el hilo lo que le llegó al cliente. Puro.

export const IDIOMA_DE_PLANTILLAS = 'es_AR'

export const PLANTILLAS = {
  poliza_renovada:
    'Hola {{1}} 👋 ¡Tu póliza de {{2}} con {{3}} ya está renovada! ✅\n\n📄 Póliza n.º {{4}}\n📅 Vigencia: del {{5}} al {{6}}\n\n' +
    'Podés verla y descargarla desde acá:\n{{7}}\n\nCualquier duda, respondé este mensaje y te ayudamos.\n{{8}}, de Del Campo Broker',
  recordatorio_de_pago:
    'Hola {{1}}, 👋\n\nTe escribo para dejarte el detalle de la próxima cuota de tu seguro de {{2}} (Póliza {{3}} - {{4}}):\n\n' +
    '📄 Cuota: {{5}} de {{6}}\n\n🗓️ Vencimiento: {{7}}\n\n💰 Importe: {{8}}\n\n' +
    '📌 Una vez realizado el pago, por favor envíame el comprobante por este mismo medio para que podamos aplicarlo a tu póliza.\n\n' +
    'Quedo a disposición por cualquier consulta. ¡Saludos! 😊',
  // Aprobada por Meta el 21/12/2026.
  recordatorio_de_pago_link:
    'Hola {{1}}, 👋\n\nTe escribo para dejarte el detalle de la próxima cuota de tu seguro de {{2}} (Póliza {{3}} - {{4}}):\n\n' +
    '📄 Cuota: {{5}} de {{6}}\n\n🗓️ Vencimiento: {{7}}\n\n💰 Importe: {{8}}\n\n💳 Link de pago: {{9}}\n\n' +
    '📌 Una vez realizado el pago, por favor envíame el comprobante por este mismo medio para que podamos aplicarlo a tu póliza.\n\n' +
    'Quedo a disposición por cualquier consulta. ¡Saludos! 😊',
  seguimiento:
    'Hola {{1}} 👋 Soy {{2}}, de Del Campo Broker.\n\nTe escribo para continuar con la gestión que solicitaste sobre {{3}}. ' +
    'Para poder seguir por acá, respondé este mensaje cuando puedas.\n\n¡Gracias! 🙌',
  // Vista Marketing (21/12/2026). Hay que enviarlas a Meta: hasta que las aprueben, Meta rechaza
  // el envío y no sale.
  cumpleanos_cliente:
    'Hola {{1}} 🎉 ¡Feliz cumpleaños! Todo el equipo de Del Campo Broker te desea un muy lindo día y un gran año. 🎂\n\n' +
    'Un abrazo,\n{{2}}, de Del Campo · Gestión de riesgos',
  bienvenida_cliente:
    'Hola {{1}} 👋 Te damos la bienvenida a Del Campo Broker. Gracias por confiarnos tu seguro de {{2}} con {{3}} (póliza n.º {{4}}).\n\n' +
    'Te dejamos lo esencial:\n🚨 Si tenés un siniestro, avisanos por este WhatsApp dentro de los 3 días, como pide la Ley de Seguros. ' +
    'Te acompañamos con la denuncia.\n💬 Para consultas o cambios, escribinos por acá cuando quieras.\n\n' +
    'Guardá este número para tenerlo a mano.\n{{5}}, de Del Campo · Gestión de riesgos',
  aniversario_cliente:
    'Hola {{1}} 🎉 Hoy se cumplen {{2}} con Del Campo Broker. ¡Gracias por confiar en nosotros todo este tiempo! 🙌\n\n' +
    'Seguimos a disposición para lo que necesites.\n{{3}}, de Del Campo · Gestión de riesgos',
} as const

export type NombreDePlantilla = keyof typeof PLANTILLAS

/** El tope de Meta para el cuerpo de una plantilla, con las variables puestas. */
export const MAX_CUERPO_DE_PLANTILLA = 1024
/** Tope propio para lo que se escribe en una variable: un saludo, un nombre, un motivo corto. */
export const MAX_VARIABLE = 200

/** El texto en partes: lo fijo, como texto, y cada variable, por su número. */
export type Parte = string | number

export const partesDe = (nombre: NombreDePlantilla): Parte[] =>
  PLANTILLAS[nombre]
    .split(/\{\{(\d+)\}\}/)
    .map((p, i): Parte => (i % 2 === 1 ? Number(p) : p))
    .filter((p) => p !== '')

/** Cuántas variables lleva la plantilla. */
export const variablesDe = (nombre: NombreDePlantilla): number =>
  Math.max(0, ...partesDe(nombre).filter((p) => typeof p === 'number'))

/** Un valor como lo acepta Meta: sin saltos de línea, tabulaciones ni espacios seguidos. */
export const limpiarVariable = (valor: string): string => valor.replace(/\s+/g, ' ').trim()

/** El texto que le llega al cliente, con los valores en el orden de las variables. */
export const textoDePlantilla = (nombre: NombreDePlantilla, valores: readonly string[]): string =>
  partesDe(nombre)
    .map((p) => (typeof p === 'number' ? (valores[p - 1] ?? '') : p))
    .join('')

/** Por qué no se puede enviar la plantilla con esos valores, o `null`. Sin citar los valores. */
export const problemaDePlantilla = (nombre: NombreDePlantilla, valores: readonly string[]): string | null => {
  if (valores.length !== variablesDe(nombre)) return 'la plantilla lleva otra cantidad de variables'
  for (const valor of valores) {
    // Meta rechaza una variable vacía o con saltos de línea.
    if (valor === '' || valor !== limpiarVariable(valor)) return 'hay una variable vacía o con saltos de línea'
    if (valor.includes('\u0000')) return 'hay una variable con caracteres inválidos'
    if (Array.from(valor).length > MAX_VARIABLE) return `una variable supera los ${String(MAX_VARIABLE)} caracteres`
  }
  if (Array.from(textoDePlantilla(nombre, valores)).length > MAX_CUERPO_DE_PLANTILLA)
    return `el mensaje supera los ${String(MAX_CUERPO_DE_PLANTILLA)} caracteres`
  return null
}
