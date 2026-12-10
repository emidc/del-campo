// Correos y una casilla de Gmail de mentira para las pruebas del correo (T-0073). Ningún
// dato es real: direcciones `.test` y textos inventados.

import type { Almacen } from './almacen.ts'
import type { Gmail, GmailHistoryRecord, GmailMessage, GmailPart, GmailThread } from './gmail.ts'
import { HistorialVencido } from './gmail.ts'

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
    payload: {
      mimeType: 'multipart/mixed',
      headers: encabezados,
      parts: [{ mimeType: 'multipart/alternative', parts: cuerpo }, ...adjuntos],
    },
  }
}

/** Una casilla en memoria: hilos, etiquetas, historial y adjuntos. */
export class GmailDePrueba implements Gmail {
  readonly hilos = new Map<string, CorreoDePrueba[]>()
  readonly contenidos = new Map<string, string>()
  historialActual: GmailHistoryRecord[] = []
  historyId = '1000'
  vencido = false
  readonly labels: { id: string; name: string }[] = []
  readonly pedidosDeAdjuntos: string[] = []

  readonly email: string

  constructor(email: string) {
    this.email = email
  }

  agregar(...correos: CorreoDePrueba[]): void {
    for (const c of correos) {
      this.hilos.set(c.threadId, [...(this.hilos.get(c.threadId) ?? []), c])
      for (const a of c.adjuntos ?? []) this.contenidos.set(a.id, a.contenido)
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
  adjunto(_mensaje: string, adjunto: string): Promise<Buffer> {
    this.pedidosDeAdjuntos.push(adjunto)
    return Promise.resolve(Buffer.from(this.contenidos.get(adjunto) ?? ''))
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

export class AlmacenDePrueba implements Almacen {
  readonly guardados = new Map<string, Buffer>()
  guardar(clave: string, datos: Buffer): Promise<void> {
    this.guardados.set(clave, datos)
    return Promise.resolve()
  }
  enlace(clave: string, nombre: string, segundos: number): Promise<string> {
    return Promise.resolve(`https://almacen.test/${clave}?vence=${String(segundos)}&download=${encodeURIComponent(nombre)}`)
  }
}

/** La URL de un pedido a `fetch`, sea texto, `URL` o `Request`. */
export const destinoDe = (url: string | URL | Request): string =>
  typeof url === 'string' ? url : url instanceof URL ? url.href : url.url

/** El cuerpo de texto de un pedido a `fetch`, o vacío. */
export const cuerpoDe = (init: RequestInit | undefined): string => (typeof init?.body === 'string' ? init.body : '')
