// Un mail de texto, como lo pide `users.messages.send` de Gmail: el mensaje RFC 2822 entero en
// base64url. Los encabezados con acentos van en RFC 2047 y el cuerpo en base64, así que nada
// del texto puede cortar un encabezado ni agregar otro.

export interface MailNuevo {
  readonly de: { readonly nombre: string; readonly direccion: string }
  readonly para: string
  readonly asunto: string
  readonly cuerpo: string
}

/** Un nombre que va tal cual en `From`: sin acentos ni los signos que separan direcciones. */
const NOMBRE_LLANO = /^[A-Za-z0-9 !#$%&'*+/=?^_`{|}~-]*$/
/** Un asunto que va tal cual: ASCII imprimible que no parece una palabra codificada. */
const ASUNTO_LLANO = /^[\x20-\x7e]*$/
const DIRECCION = /^[^\s@<>",;()[\]\\:]+@[^\s@<>",;()[\]\\:]+\.[^\s@<>",;()[\]\\:]+$/

/** Si es una sola dirección de mail que se puede poner en `To`. */
export const esDireccion = (texto: string): boolean => DIRECCION.test(texto)

/** Bytes de texto por palabra codificada: en base64 quedan 60 caracteres, más 12 del marco (RFC 2047 pide hasta 75). */
const BYTES_POR_PALABRA = 45

/**
 * `Póliza` → `=?UTF-8?B?UMOzbGl6YQ==?=`, partido en palabras de hasta 75 caracteres y sin
 * cortar una letra, una por renglón del encabezado.
 */
const codificado = (texto: string): string => {
  const palabras: string[] = []
  let actual = ''
  for (const letra of texto) {
    if (Buffer.byteLength(actual + letra, 'utf8') > BYTES_POR_PALABRA) {
      palabras.push(actual)
      actual = ''
    }
    actual += letra
  }
  palabras.push(actual)
  return palabras.map((p) => `=?UTF-8?B?${Buffer.from(p, 'utf8').toString('base64')}?=`).join('\r\n ')
}

const llano = (texto: string, forma: RegExp): boolean => forma.test(texto) && !texto.includes('=?') && texto.length <= 70

const enLineas = (base64: string): string => base64.replace(/.{1,76}/g, '$&\r\n')

/** El mensaje en base64url, o un error si algún dato podría alterar los encabezados. */
export const mensajeMime = (mail: MailNuevo): string => {
  if (!esDireccion(mail.de.direccion) || !esDireccion(mail.para)) throw new Error('dirección inválida')
  if (/[\r\n]/.test(mail.asunto) || /[\r\n]/.test(mail.de.nombre)) throw new Error('el asunto y el nombre van en una línea')
  const cuerpo = mail.cuerpo.replace(/\r\n/g, '\n').replace(/\n/g, '\r\n')
  const nombre = llano(mail.de.nombre, NOMBRE_LLANO) ? mail.de.nombre : codificado(mail.de.nombre)
  const asunto = llano(mail.asunto, ASUNTO_LLANO) ? mail.asunto : codificado(mail.asunto)
  const mensaje = [
    `From: ${nombre} <${mail.de.direccion}>`,
    `To: ${mail.para}`,
    `Subject: ${asunto}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    enLineas(Buffer.from(cuerpo, 'utf8').toString('base64')),
  ].join('\r\n')
  return Buffer.from(mensaje, 'utf8').toString('base64url')
}
