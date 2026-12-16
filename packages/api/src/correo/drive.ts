// Lo poco que Broker OS hace en Google Drive (D-0092): bajar el archivo de la póliza para
// adjuntarlo al mail de renovación y compartirlo con el destinatario o con cualquiera que
// tenga el enlace. Con el permiso de
// quien envía, así Drive decide el acceso como cuando abre el enlace. Contra `fetch`
// inyectable, para probarlo sin red.

import { ErrorDeGoogle, PermisoRevocado, type Fetch } from './gmail.ts'

const API = 'https://www.googleapis.com/drive/v3/files'

/**
 * Lo más grande que se adjunta: Gmail acepta mails de hasta 25 MB y el adjunto crece un
 * tercio al codificarlo en base64.
 */
export const ADJUNTO_MAXIMO = 18 * 1024 * 1024

export interface ArchivoDeDrive {
  readonly nombre: string
  readonly tipo: string
  /** En bytes; `null` para los documentos de Google, que no tienen archivo propio. */
  readonly tamano: number | null
  /** Si la cuenta puede compartirlo con otra persona. */
  readonly puedeCompartir: boolean
}

export interface Drive {
  /** Nombre, tipo, tamaño y si se puede compartir. Lanza `ErrorDeGoogle` con 404 si la cuenta no lo ve. */
  archivo(id: string): Promise<ArchivoDeDrive>
  /** El contenido del archivo, tal cual está en Drive. */
  contenido(id: string): Promise<Buffer>
  /** Le da acceso de lectura a `email`, sin el aviso de Drive: el enlace va en el mail. */
  compartir(id: string, email: string): Promise<void>
  /** Le da acceso de lectura a cualquiera que tenga el enlace, sin que tenga que iniciar sesión. */
  compartirConEnlace(id: string): Promise<void>
}

/**
 * El id del archivo de un enlace de Drive: `/file/d/<id>/…`, `open?id=<id>` o un documento
 * de Google (`/document/d/`, `/spreadsheets/d/`, `/presentation/d/`). Una carpeta: `null`.
 */
export const idDeArchivo = (enlace: string): string | null => {
  let url: URL
  try {
    url = new URL(enlace.trim())
  } catch {
    return null
  }
  const id =
    url.hostname === 'drive.google.com'
      ? (/^\/file(?:\/u\/\d+)?\/d\/([\w-]+)/.exec(url.pathname)?.[1] ?? (url.pathname === '/open' ? url.searchParams.get('id') : null))
      : url.hostname === 'docs.google.com'
        ? (/^\/(?:document|spreadsheets|presentation)(?:\/u\/\d+)?\/d\/([\w-]+)/.exec(url.pathname)?.[1] ?? null)
        : null
  return id !== null && /^[\w-]+$/.test(id) ? id : null
}

/** Un tipo de Google (documento, planilla, carpeta…): no tiene archivo que adjuntar. */
export const esDeGoogle = (tipo: string): boolean => tipo.startsWith('application/vnd.google-apps.')

export const driveCon = (accessToken: string, fetcher: Fetch = fetch): Drive => {
  const pedir = async (operacion: string, ruta: string, consulta: Record<string, string>, init?: RequestInit): Promise<Response> => {
    const q = new URLSearchParams({ ...consulta, supportsAllDrives: 'true' })
    const respuesta = await fetcher(`${API}/${ruta}?${q.toString()}`, {
      ...init,
      headers: { authorization: `Bearer ${accessToken}`, ...(init?.body === undefined ? {} : { 'content-type': 'application/json' }) },
    })
    if (respuesta.status === 401) throw new PermisoRevocado()
    if (!respuesta.ok) throw new ErrorDeGoogle(operacion, respuesta.status)
    return respuesta
  }

  return {
    archivo: async (id) => {
      const r = (await (await pedir('archivo de Drive', encodeURIComponent(id), { fields: 'name,mimeType,size,capabilities/canShare' })).json()) as {
        name?: string
        mimeType?: string
        size?: string
        capabilities?: { canShare?: boolean }
      }
      return {
        nombre: r.name ?? 'poliza.pdf',
        tipo: r.mimeType ?? 'application/octet-stream',
        tamano: r.size === undefined ? null : Number(r.size),
        puedeCompartir: r.capabilities?.canShare === true,
      }
    },
    contenido: async (id) => Buffer.from(await (await pedir('contenido de Drive', encodeURIComponent(id), { alt: 'media' })).arrayBuffer()),
    compartir: async (id, email) => {
      await pedir(
        'compartir en Drive',
        `${encodeURIComponent(id)}/permissions`,
        { sendNotificationEmail: 'false', fields: 'id' },
        { method: 'POST', body: JSON.stringify({ type: 'user', role: 'reader', emailAddress: email }) },
      )
    },
    compartirConEnlace: async (id) => {
      await pedir(
        'compartir en Drive con el enlace',
        `${encodeURIComponent(id)}/permissions`,
        { fields: 'id' },
        { method: 'POST', body: JSON.stringify({ type: 'anyone', role: 'reader' }) },
      )
    },
  }
}
