// Correos y una casilla de Gmail de mentira para las pruebas del correo (T-0073). Ningún
// dato es real: direcciones `.test` y textos inventados.

import type { ArchivoDeDrive, Drive } from './drive.ts'
import type { AliasDeGmail, Gmail, GmailHistoryRecord, GmailMessage, GmailPart, GmailThread } from './gmail.ts'
import { ErrorDeGoogle, HistorialVencido } from './gmail.ts'

const b64 = (texto: string | Buffer): string => Buffer.from(texto).toString('base64url')

export interface CorreoDePrueba {
  readonly id: string
  readonly threadId: string
  readonly messageId: string
  readonly from: string
  readonly to?: string
  readonly cc?: string
  readonly subject?: string
  readonly date?: string
  readonly texto?: string
  readonly html?: string
  readonly labelIds?: readonly string[]
  readonly adjuntos?: readonly { readonly nombre: string; readonly tipo: string; readonly contenido: string; readonly id: string }[]
  readonly inReplyTo?: string
}

export const mensaje = (c: CorreoDePrueba): GmailMessage => {
  const encabezados = [
    { name: 'From', value: c.from },
    { name: 'To', value: c.to ?? 'Equipo <gestion@delcampobroker.com>' },
    ...(c.cc === undefined ? [] : [{ name: 'Cc', value: c.cc }]),
    { name: 'Subject', value: c.subject ?? 'Consulta sintética' },
    { name: 'Date', value: c.date ?? 'Mon, 7 Dec 2026 10:00:00 -0300' },
    { name: 'Message-ID', value: c.messageId },
    ...(c.inReplyTo === undefined ? [] : [{ name: 'In-Reply-To', value: c.inReplyTo }]),
  ]
  const cuerpo: GmailPart[] = [
    { mimeType: 'text/plain', filename: '', headers: [{ name: 'Content-Type', value: 'text/plain; charset=UTF-8' }], body: { data: b64(c.texto ?? 'Texto sintético.'), size: 10 } },
    ...(c.html === undefined ? [] : [{ mimeType: 'text/html', filename: '', body: { data: b64(c.html), size: c.html.length } }]),
  ]
  const adjuntos: GmailPart[] = (c.adjuntos ?? []).map((a) => ({
    mimeType: a.tipo,
    filename: a.nombre,
    headers: [{ name: 'Content-Disposition', value: `attachment; filename="${a.nombre}"` }],
    body: { attachmentId: a.id, size: a.contenido.length },
  }))
  return {
    id: c.id,
    threadId: c.threadId,
    labelIds: c.labelIds ?? ['INBOX'],
    internalDate: String(Date.parse(c.date ?? 'Mon, 7 Dec 2026 10:00:00 -0300')),
    snippet: (c.texto ?? 'Texto sintético.').slice(0, 100),
    payload: {
      mimeType: 'multipart/mixed',
      headers: encabezados,
      parts: [{ mimeType: 'multipart/alternative', parts: cuerpo }, ...adjuntos],
    },
  }
}

/** Una casilla en memoria: hilos, etiquetas e historial. */
export class GmailDePrueba implements Gmail {
  readonly hilos = new Map<string, CorreoDePrueba[]>()
  historialActual: GmailHistoryRecord[] = []
  historyId = '1000'
  vencido = false
  readonly labels: { id: string; name: string }[] = []
  /** Las búsquedas que pidió `buscarHilos`, en orden. */
  readonly consultas: string[] = []

  readonly email: string

  constructor(email: string) {
    this.email = email
  }

  agregar(...correos: CorreoDePrueba[]): void {
    for (const c of correos) {
      this.hilos.set(c.threadId, [...(this.hilos.get(c.threadId) ?? []), c])
    }
  }

  perfil(): Promise<{ emailAddress: string; historyId: string }> {
    return Promise.resolve({ emailAddress: this.email, historyId: this.historyId })
  }
  etiquetas(): Promise<readonly { id: string; name: string }[]> {
    return Promise.resolve(this.labels)
  }
  crearEtiqueta(nombre: string): Promise<{ id: string }> {
    const etiqueta = { id: `Label_${String(this.labels.length + 1)}`, name: nombre }
    this.labels.push(etiqueta)
    return Promise.resolve({ id: etiqueta.id })
  }
  historial(): Promise<{ history: GmailHistoryRecord[]; historyId: string }> {
    if (this.vencido) return Promise.reject(new HistorialVencido())
    return Promise.resolve({ history: this.historialActual, historyId: this.historyId })
  }
  hilosConEtiqueta(etiqueta: string): Promise<readonly string[]> {
    return Promise.resolve([...this.hilos].filter(([, cs]) => cs.some((c) => (c.labelIds ?? []).includes(etiqueta))).map(([id]) => id))
  }
  hilo(id: string): Promise<GmailThread> {
    return Promise.resolve({ id, messages: (this.hilos.get(id) ?? []).map(mensaje) })
  }

  /**
   * Los hilos del más reciente al más viejo. La búsqueda de Gmail no se imita: se anota y,
   * si trae una palabra entre comillas, deja sólo los hilos cuyo asunto la contiene.
   */
  buscarHilos(consulta: string, limite: number): Promise<readonly string[]> {
    this.consultas.push(consulta)
    const palabra = /"([^"]+)"/.exec(consulta)?.[1]?.toLowerCase()
    const fecha = (c: CorreoDePrueba): number => Date.parse(c.date ?? 'Mon, 7 Dec 2026 10:00:00 -0300')
    const ultimo = (cs: readonly CorreoDePrueba[]): number => Math.max(...cs.map(fecha))
    return Promise.resolve(
      [...this.hilos]
        .filter(([, cs]) => palabra === undefined || cs.some((c) => (c.subject ?? '').toLowerCase().includes(palabra)))
        .sort(([, a], [, b]) => ultimo(b) - ultimo(a))
        .slice(0, limite)
        .map(([id]) => id),
    )
  }
  resumenDeHilo(id: string): Promise<GmailThread> {
    return this.hilo(id)
  }
  /** Los pedidos de `etiquetarHilo`, en orden. Pone y saca la etiqueta en los correos del hilo. */
  readonly etiquetados: { readonly hilo: string; readonly poner: readonly string[]; readonly sacar: readonly string[] }[] = []
  etiquetarHilo(id: string, poner: readonly string[], sacar: readonly string[]): Promise<void> {
    this.etiquetados.push({ hilo: id, poner, sacar })
    this.hilos.set(
      id,
      (this.hilos.get(id) ?? []).map((c) => ({
        ...c,
        labelIds: [...new Set([...(c.labelIds ?? ['INBOX']).filter((l) => !sacar.includes(l)), ...poner])],
      })),
    )
    return Promise.resolve()
  }

  /** Los mails que se enviaron, ya leídos: para, asunto, el texto y, si lo llevan, el HTML. */
  readonly enviados: {
    readonly para: string
    readonly asunto: string
    readonly cuerpo: string
    readonly html?: string
    readonly adjuntos?: readonly { readonly nombre: string; readonly tipo: string; readonly contenido: string }[]
  }[] = []
  /** El encabezado `From` de cada mail enviado, en el mismo orden. */
  readonly remitentes: string[] = []
  /** Si se pone, `enviar` falla con este error. */
  falloAlEnviar: Error | null = null
  enviar(raw: string): Promise<{ id: string; threadId: string }> {
    if (this.falloAlEnviar !== null) return Promise.reject(this.falloAlEnviar)
    const texto = Buffer.from(raw, 'base64url').toString('utf8')
    const [encabezados = '', ...resto] = texto.split('\r\n\r\n')
    const cuerpo = resto.join('\r\n\r\n')
    // Un encabezado puede seguir en el renglón siguiente (empieza con espacio); las palabras
    // codificadas seguidas se juntan sin el espacio que las separa (RFC 2047).
    const desplegados = encabezados.replace(/\r\n /g, ' ')
    const encabezado = (nombre: string): string =>
      (new RegExp(`^${nombre}: (.*)$`, 'm').exec(desplegados)?.[1] ?? '')
        .replace(/\?= =\?/g, '?==?')
        .replace(/=\?UTF-8\?B\?([^?]*)\?=/g, (_, b64: string) => Buffer.from(b64, 'base64').toString('utf8'))
    const n = String(this.enviados.length + 1)
    const decodificar = (base64: string): string => Buffer.from(base64.replace(/\r\n/g, ''), 'base64').toString('utf8')
    // Con firma llega en dos partes, texto y HTML; sin firma, el texto solo.
    const limite = /boundary="([^"]+)"/.exec(encabezados)?.[1]
    const partes = limite === undefined ? [] : cuerpo.split(`--${limite}`).slice(1, -1)
    const parte = (tipo: string): string | undefined => {
      const encontrada = partes.find((p) => p.includes(`Content-Type: ${tipo};`))
      return encontrada === undefined ? undefined : decodificar(encontrada.split('\r\n\r\n').slice(1).join(''))
    }
    const html = parte('text/html')
    // Con adjuntos, cada uno es una parte con `Content-Disposition: attachment`.
    const adjuntos = partes
      .filter((p) => p.includes('Content-Disposition: attachment'))
      .map((p) => ({
        nombre: decodeURIComponent(/filename\*?=(?:UTF-8'')?"?([^"\r\n]+)"?/.exec(p)?.[1] ?? ''),
        tipo: /Content-Type: ([^\r\n;]+)/.exec(p)?.[1] ?? '',
        contenido: decodificar(p.split('\r\n\r\n').slice(1).join('')),
      }))
    const enviado = {
      para: encabezado('To').trim(),
      asunto: encabezado('Subject').trim(),
      cuerpo: limite === undefined ? decodificar(cuerpo) : (parte('text/plain') ?? ''),
      ...(html === undefined ? {} : { html }),
      ...(adjuntos.length === 0 ? {} : { adjuntos }),
    }
    this.enviados.push(enviado)
    this.remitentes.push(encabezado('From').trim())
    this.agregar({
      id: `enviado-${n}`,
      threadId: `hilo-enviado-${n}`,
      messageId: `<enviado-${n}@delcamposeguros.com>`,
      from: this.email,
      to: enviado.para,
      subject: enviado.asunto,
      texto: enviado.cuerpo,
      labelIds: ['SENT'],
    })
    return Promise.resolve({ id: `enviado-${n}`, threadId: `hilo-enviado-${n}` })
  }

  /** La firma de Gmail de la casilla; vacía, como la de quien no cargó una. */
  firmaDeGmail = ''
  /** Los alias además de la dirección propia, que va primera y es la predeterminada salvo que otro lo sea. */
  otrosAlias: AliasDeGmail[] = []
  /** Si se pone, `alias` falla con este error. */
  falloAlLeerAlias: Error | null = null
  alias(): Promise<readonly AliasDeGmail[]> {
    if (this.falloAlLeerAlias !== null) return Promise.reject(this.falloAlLeerAlias)
    const propia = { direccion: this.email, nombre: '', predeterminado: !this.otrosAlias.some((a) => a.predeterminado), firma: this.firmaDeGmail }
    return Promise.resolve([propia, ...this.otrosAlias])
  }

  /** Registra en el historial que se puso la etiqueta a un hilo. */
  marcar(threadId: string, etiqueta: string): void {
    this.historialActual.push({ id: String(this.historialActual.length + 1), labelsAdded: [{ message: { id: `${threadId}-m`, threadId }, labelIds: [etiqueta] }] })
  }

  /** Registra en el historial que llegó un correo a un hilo. */
  llego(threadId: string, messageId: string): void {
    this.historialActual.push({ id: String(this.historialActual.length + 1), messagesAdded: [{ message: { id: messageId, threadId } }] })
  }
}

/** La URL de un pedido a `fetch`, sea texto, `URL` o `Request`. */
export const destinoDe = (url: string | URL | Request): string =>
  typeof url === 'string' ? url : url instanceof URL ? url.href : url.url

/** El cuerpo de texto de un pedido a `fetch`, o vacío. */
export const cuerpoDe = (init: RequestInit | undefined): string => (typeof init?.body === 'string' ? init.body : '')

/** Un Drive en memoria: los archivos que la cuenta ve y con quién se compartieron. */
export class DriveDePrueba implements Drive {
  readonly archivos = new Map<string, ArchivoDeDrive & { readonly contenido: string }>()
  readonly compartidos: { readonly id: string; readonly email: string }[] = []
  /** Los archivos que se compartieron con cualquiera que tenga el enlace. */
  readonly conEnlace: string[] = []
  /** Si se pone, `compartir` falla con este error, como con un mail que no es cuenta de Google. */
  falloAlCompartir: Error | null = null

  archivo(id: string): Promise<ArchivoDeDrive> {
    const archivo = this.archivos.get(id)
    if (archivo === undefined) return Promise.reject(new ErrorDeGoogle('archivo de Drive', 404))
    const { contenido: _, ...datos } = archivo
    return Promise.resolve(datos)
  }

  contenido(id: string): Promise<Buffer> {
    const archivo = this.archivos.get(id)
    return archivo === undefined ? Promise.reject(new ErrorDeGoogle('contenido de Drive', 404)) : Promise.resolve(Buffer.from(archivo.contenido))
  }

  compartir(id: string, email: string): Promise<void> {
    if (this.falloAlCompartir !== null) return Promise.reject(this.falloAlCompartir)
    this.compartidos.push({ id, email })
    return Promise.resolve()
  }

  compartirConEnlace(id: string): Promise<void> {
    if (this.falloAlCompartir !== null) return Promise.reject(this.falloAlCompartir)
    this.conEnlace.push(id)
    return Promise.resolve()
  }
}
