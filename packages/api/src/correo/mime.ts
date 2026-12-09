// De un mensaje de la API de Gmail (`format=full`) a lo que se guarda: encabezados,
// texto, HTML y adjuntos. Funciones puras, probadas en `mime.test.ts`.

import type { GmailMessage, GmailPart } from './gmail.ts'

export interface Direccion {
  readonly address: string
  readonly name: string | null
}

export interface AdjuntoLeido {
  readonly filename: string
  readonly mimeType: string
  readonly size: number
  /** Para pedirlo a Gmail. Nulo si el contenido vino adentro del mensaje. */
  readonly attachmentId: string | null
  readonly data: Buffer | null
}

export interface CorreoLeido {
  readonly gmailId: string
  readonly rfcMessageId: string
  readonly inReplyTo: string | null
  readonly references: string | null
  readonly from: Direccion
  readonly to: readonly string[]
  readonly cc: readonly string[]
  readonly subject: string
  readonly sentAt: Date
  readonly bodyText: string
  readonly bodyHtml: string | null
  readonly adjuntos: readonly AdjuntoLeido[]
}

/** Borradores, spam y papelera no se guardan aunque estén en un hilo marcado. */
const IGNORADAS = new Set(['DRAFT', 'SPAM', 'TRASH'])

export const seGuarda = (mensaje: GmailMessage): boolean => !(mensaje.labelIds ?? []).some((l) => IGNORADAS.has(l))

const encabezado = (parte: GmailPart | undefined, nombre: string): string | null => {
  const buscado = nombre.toLowerCase()
  const valor = parte?.headers?.find((h) => h.name.toLowerCase() === buscado)?.value
  return valor === undefined || valor.trim() === '' ? null : valor.trim()
}

/**
 * `Ana Pérez <ana@x.com>, "Gómez, Luis" <luis@y.com>, otra@z.com` → direcciones en
 * minúscula con su nombre. Respeta comas dentro de comillas y de `<…>`.
 */
export const direcciones = (valor: string | null): Direccion[] => {
  if (valor === null) return []
  const partes: string[] = []
  let actual = ''
  let comillas = false
  let angulos = 0
  for (const c of valor) {
    if (c === '"') comillas = !comillas
    else if (c === '<' && !comillas) angulos += 1
    else if (c === '>' && !comillas) angulos = Math.max(0, angulos - 1)
    if (c === ',' && !comillas && angulos === 0) {
      partes.push(actual)
      actual = ''
    } else actual += c
  }
  partes.push(actual)

  return partes.flatMap((parte): Direccion[] => {
    const limpia = parte.trim()
    if (limpia === '') return []
    const conAngulos = /^(.*)<([^<>]+)>\s*$/.exec(limpia)
    const address = (conAngulos?.[2] ?? limpia).trim().toLowerCase()
    if (!address.includes('@')) return []
    const nombre = (conAngulos?.[1] ?? '').trim().replace(/^"(.*)"$/, '$1').trim()
    return [{ address, name: nombre === '' ? null : nombre }]
  })
}

/** `RE: RV: Fwd: Siniestro 123` → `Siniestro 123`. Sin asunto, «Sin asunto». */
export const titulo = (asunto: string): string => {
  const limpio = asunto.replace(/^(\s*(re|rv|fw|fwd|enc|r|tr|aw)\s*(\[\d+\])?\s*:\s*)+/i, '').trim()
  return limpio === '' ? 'Sin asunto' : limpio
}

const parametro = (tipo: string | null, nombre: string): string | null => {
  if (tipo === null) return null
  const m = new RegExp(`;\\s*${nombre}\\s*=\\s*"?([^";]+)"?`, 'i').exec(tipo)
  return m?.[1]?.trim() ?? null
}

const decodificar = (data: string, charset: string | null): string => {
  const bytes = Buffer.from(data, 'base64url')
  try {
    return new TextDecoder(charset ?? 'utf-8').decode(bytes)
  } catch {
    return new TextDecoder('utf-8').decode(bytes)
  }
}

const ENTIDADES: Readonly<Record<string, string>> = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', uuml: 'ü',
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ', Uuml: 'Ü',
  iquest: '¿', iexcl: '¡', ordm: 'º', ordf: 'ª', deg: '°', laquo: '«', raquo: '»', euro: '€',
}

const entidades = (texto: string): string =>
  texto.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entera, nombre: string) => {
    if (nombre.startsWith('#x') || nombre.startsWith('#X')) return String.fromCodePoint(parseInt(nombre.slice(2), 16))
    if (nombre.startsWith('#')) return String.fromCodePoint(parseInt(nombre.slice(1), 10))
    return ENTIDADES[nombre] ?? entera
  })

/** Texto legible a partir de HTML, para cuando el correo no trae parte de texto. */
export const textoDeHtml = (html: string): string =>
  entidades(
    html
      .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|tr|li|h[1-6])>/gi, '\n')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

const partes = (parte: GmailPart | undefined): GmailPart[] =>
  parte === undefined ? [] : [parte, ...(parte.parts ?? []).flatMap((p) => partes(p))]

/**
 * Un adjunto es una parte con nombre de archivo. Las imágenes incrustadas en el cuerpo
 * (con Content-ID y `inline`, como los logos de las firmas) no cuentan.
 */
const esAdjunto = (parte: GmailPart): boolean => {
  if ((parte.filename ?? '') === '') return false
  const disposicion = (encabezado(parte, 'content-disposition') ?? '').toLowerCase()
  const incrustada = encabezado(parte, 'content-id') !== null && !disposicion.startsWith('attachment')
  return !(incrustada && (parte.mimeType ?? '').startsWith('image/'))
}

export const leerCorreo = (mensaje: GmailMessage): CorreoLeido => {
  const raiz = mensaje.payload
  const todas = partes(raiz)

  const cuerpo = (tipo: string): string | null => {
    const parte = todas.find((p) => p.mimeType === tipo && (p.filename ?? '') === '' && p.body?.data !== undefined)
    if (parte?.body?.data === undefined) return null
    return decodificar(parte.body.data, parametro(encabezado(parte, 'content-type'), 'charset'))
  }

  const html = cuerpo('text/html')
  const texto = cuerpo('text/plain') ?? (html === null ? '' : textoDeHtml(html))
  const fecha = encabezado(raiz, 'date')
  const porFecha = fecha === null ? Number.NaN : Date.parse(fecha)
  const interna = Number(mensaje.internalDate ?? Number.NaN)
  const from = direcciones(encabezado(raiz, 'from'))[0] ?? { address: 'desconocido', name: null }

  return {
    gmailId: mensaje.id,
    rfcMessageId: encabezado(raiz, 'message-id') ?? `<gmail-${mensaje.id}@sin-message-id>`,
    inReplyTo: encabezado(raiz, 'in-reply-to'),
    references: encabezado(raiz, 'references'),
    from,
    to: direcciones(encabezado(raiz, 'to')).map((d) => d.address),
    cc: direcciones(encabezado(raiz, 'cc')).map((d) => d.address),
    subject: encabezado(raiz, 'subject') ?? '',
    // La fecha que dice el correo; si no se entiende, la de Gmail.
    sentAt: new Date(Number.isNaN(porFecha) ? (Number.isNaN(interna) ? 0 : interna) : porFecha),
    bodyText: texto,
    bodyHtml: html,
    adjuntos: todas.filter(esAdjunto).map((p) => ({
      filename: p.filename ?? 'adjunto',
      mimeType: p.mimeType ?? 'application/octet-stream',
      size: p.body?.size ?? 0,
      attachmentId: p.body?.attachmentId ?? null,
      data: p.body?.attachmentId === undefined && p.body?.data !== undefined ? Buffer.from(p.body.data, 'base64url') : null,
    })),
  }
}
