// Un mail, como lo pide `users.messages.send` de Gmail: el mensaje RFC 2822 entero en
// base64url. Los encabezados con acentos van en RFC 2047 y el cuerpo en base64, así que nada
// del texto puede cortar un encabezado ni agregar otro. Con la firma de Gmail de quien envía
// va en texto y en HTML, como lo arma Gmail: el texto escrito y, abajo, la firma.

import { randomBytes } from 'node:crypto'

import { textoDeHtml } from './mime.ts'

export interface MailNuevo {
  readonly de: { readonly nombre: string; readonly direccion: string }
  /** Uno o varios destinatarios. */
  readonly para: string | readonly string[]
  readonly asunto: string
  readonly cuerpo: string
  /** La firma de Gmail de quien envía, en HTML, tal como la guarda Gmail. */
  readonly firma?: string | null
  /** Archivos que van adjuntos, como la póliza bajada de Drive. */
  readonly adjuntos?: readonly Adjunto[]
}

export interface Adjunto {
  readonly nombre: string
  readonly tipo: string
  readonly contenido: Buffer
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

const enBase64 = (texto: string): string => enLineas(Buffer.from(texto.replace(/\r\n/g, '\n').replace(/\n/g, '\r\n'), 'utf8').toString('base64'))

const escapar = (texto: string): string =>
  texto.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** El texto escrito en HTML: cada renglón como en el texto y los enlaces, como enlaces. */
export const htmlDeTexto = (texto: string): string =>
  texto
    .split('\n')
    .map((renglon) => escapar(renglon).replace(/https?:\/\/[^\s<>"]+/g, (url) => `<a href="${url}">${url}</a>`))
    .join('<br>\n')

const limiteNuevo = (): string => `limite-${randomBytes(12).toString('hex')}`

/** Sólo el texto: encabezado de tipo y cuerpo. */
const textoSolo = (cuerpo: string): string[] => ['Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', enBase64(cuerpo)]

/** Como lo arma Gmail: el texto y, separada por un renglón, la firma en su propio bloque. */
const textoConFirma = (cuerpo: string, firma: string): string[] => {
  const html = `<div dir="ltr">${htmlDeTexto(cuerpo)}<br>\n<br>\n<div dir="ltr" class="gmail_signature">${firma}</div></div>`
  const texto = `${cuerpo}\n\n${textoDeHtml(firma)}`
  const limite = limiteNuevo()
  const parte = (tipo: string, contenido: string): string[] =>
    [`--${limite}`, `Content-Type: ${tipo}; charset=UTF-8`, 'Content-Transfer-Encoding: base64', '', enBase64(contenido)]
  return [`Content-Type: multipart/alternative; boundary="${limite}"`, '', ...parte('text/plain', texto), ...parte('text/html', html), `--${limite}--`]
}

/** Un nombre de archivo para `Content-Disposition`: tal cual si es ASCII llano, si no en RFC 2231. */
const nombreDeArchivo = (nombre: string): string => {
  const limpio = nombre.replace(/[\r\n"\\]/g, '').trim() || 'adjunto'
  return /^[\x20-\x7e]*$/.test(limpio) ? `filename="${limpio}"` : `filename*=UTF-8''${encodeURIComponent(limpio)}`
}

/** El texto y, después, cada adjunto, en un `multipart/mixed`. */
const conAdjuntos = (cuerpoMime: readonly string[], adjuntos: readonly Adjunto[]): string[] => {
  const limite = limiteNuevo()
  const partes = adjuntos.flatMap((a) => [
    `--${limite}`,
    `Content-Type: ${/^[\w.+-]+\/[\w.+-]+$/.test(a.tipo) ? a.tipo : 'application/octet-stream'}`,
    `Content-Disposition: attachment; ${nombreDeArchivo(a.nombre)}`,
    'Content-Transfer-Encoding: base64',
    '',
    enLineas(a.contenido.toString('base64')),
  ])
  return [`Content-Type: multipart/mixed; boundary="${limite}"`, '', `--${limite}`, ...cuerpoMime, ...partes, `--${limite}--`, '']
}

/** El mensaje en base64url, o un error si algún dato podría alterar los encabezados. */
export const mensajeMime = (mail: MailNuevo): string => {
  const para = typeof mail.para === 'string' ? [mail.para] : mail.para
  if (!esDireccion(mail.de.direccion) || para.length === 0 || !para.every(esDireccion)) throw new Error('dirección inválida')
  if (/[\r\n]/.test(mail.asunto) || /[\r\n]/.test(mail.de.nombre)) throw new Error('el asunto y el nombre van en una línea')
  const cuerpo = mail.cuerpo.replace(/\r\n/g, '\n')
  const nombre = llano(mail.de.nombre, NOMBRE_LLANO) ? mail.de.nombre : codificado(mail.de.nombre)
  const asunto = llano(mail.asunto, ASUNTO_LLANO) ? mail.asunto : codificado(mail.asunto)
  const encabezados = [`From: ${nombre} <${mail.de.direccion}>`, `To: ${para.join(', ')}`, `Subject: ${asunto}`, 'MIME-Version: 1.0']
  const firma = (mail.firma ?? '').trim()
  const cuerpoMime = firma === '' ? textoSolo(cuerpo) : textoConFirma(cuerpo, firma)
  const adjuntos = mail.adjuntos ?? []
  const mensaje =
    adjuntos.length === 0
      ? [...encabezados, ...cuerpoMime, ...(firma === '' ? [] : [''])]
      : [...encabezados, ...conAdjuntos(cuerpoMime, adjuntos)]
  return Buffer.from(mensaje.join('\r\n'), 'utf8').toString('base64url')
}
