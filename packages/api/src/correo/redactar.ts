// Un mail de texto, como lo pide `users.messages.send` de Gmail: el mensaje RFC 2822 entero en
// base64url. Los encabezados con acentos van en RFC 2047 y el cuerpo en base64, así que nada
// del texto puede cortar un encabezado ni agregar otro.

export interface MailNuevo {
  readonly de: { readonly nombre: string; readonly direccion: string }
  readonly para: string
  readonly asunto: string
  readonly cuerpo: string
}

const ASCII_IMPRIMIBLE = /^[\x20-\x7e]*$/
const DIRECCION = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/

/** `Póliza` → `=?UTF-8?B?UMOzbGl6YQ==?=`; lo que es ASCII sin comillas queda igual. */
const palabra = (texto: string): string =>
  ASCII_IMPRIMIBLE.test(texto) && !/["\\]/.test(texto) ? texto : `=?UTF-8?B?${Buffer.from(texto, 'utf8').toString('base64')}?=`

const enLineas = (base64: string): string => base64.replace(/.{1,76}/g, '$&\r\n')

/** El mensaje en base64url, o un error si algún dato podría alterar los encabezados. */
export const mensajeMime = (mail: MailNuevo): string => {
  if (!DIRECCION.test(mail.de.direccion) || !DIRECCION.test(mail.para)) throw new Error('dirección inválida')
  if (/[\r\n]/.test(mail.asunto) || /[\r\n]/.test(mail.de.nombre)) throw new Error('el asunto y el nombre van en una línea')
  const cuerpo = mail.cuerpo.replace(/\r\n/g, '\n').replace(/\n/g, '\r\n')
  const mensaje = [
    `From: ${palabra(mail.de.nombre)} <${mail.de.direccion}>`,
    `To: ${mail.para}`,
    `Subject: ${palabra(mail.asunto)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    enLineas(Buffer.from(cuerpo, 'utf8').toString('base64')),
  ].join('\r\n')
  return Buffer.from(mensaje, 'utf8').toString('base64url')
}
