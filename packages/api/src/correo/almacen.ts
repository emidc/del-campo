// Los adjuntos de los correos guardados viven en un bucket privado de Supabase Storage, en
// el mismo proyecto que la base. La ruta es el sha256 del contenido: el mismo archivo
// adjuntado diez veces ocupa una vez. Se usa la API REST de Storage con `fetch`, sin
// dependencias nuevas. El bucket se crea solo la primera vez.

import type { StorageConfig } from './config.ts'
import type { Fetch } from './gmail.ts'

export interface Almacen {
  guardar(clave: string, datos: Buffer, tipo: string): Promise<void>
}

export class ErrorDeAlmacen extends Error {
  constructor(operacion: string, status: number) {
    super(`Storage respondió ${String(status)} a ${operacion}`)
    this.name = 'ErrorDeAlmacen'
  }
}

/** Las claves nuevas de Supabase (`sb_secret_…`) van sólo en `apikey`; las viejas, también como Bearer. */
const encabezados = (key: string): Record<string, string> =>
  key.startsWith('sb_') ? { apikey: key } : { apikey: key, authorization: `Bearer ${key}` }

export const almacenSupabase = (config: StorageConfig, fetcher: Fetch = fetch): Almacen => {
  const subir = (clave: string, datos: Buffer, tipo: string): Promise<Response> =>
    fetcher(`${config.url}/storage/v1/object/${config.bucket}/${clave}`, {
      method: 'POST',
      headers: { ...encabezados(config.key), 'content-type': tipo, 'x-upsert': 'true' },
      body: new Uint8Array(datos),
    })

  return {
    guardar: async (clave, datos, tipo) => {
      let respuesta = await subir(clave, datos, tipo)
      if (respuesta.status === 404 || (respuesta.status === 400 && (await respuesta.clone().text()).includes('Bucket not found'))) {
        const creado = await fetcher(`${config.url}/storage/v1/bucket`, {
          method: 'POST',
          headers: { ...encabezados(config.key), 'content-type': 'application/json' },
          body: JSON.stringify({ id: config.bucket, name: config.bucket, public: false }),
        })
        if (!creado.ok && creado.status !== 409) throw new ErrorDeAlmacen('crear el bucket', creado.status)
        respuesta = await subir(clave, datos, tipo)
      }
      if (!respuesta.ok) throw new ErrorDeAlmacen('guardar un adjunto', respuesta.status)
    },
  }
}
