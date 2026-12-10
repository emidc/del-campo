// La etiqueta «Broker OS» en Gmail, cuando el cambio sale de Broker OS (D-0091): al guardar
// desde «Mis correos recientes» se pone (`recientes.ts`) y al quitar un hilo se saca acá, en
// cada casilla que lo había marcado. Lo mejor posible: si Gmail falla, el hilo igual queda
// quitado de Broker OS y la sincronización no lo vuelve a copiar.

import { descifrar } from './cifrado.ts'
import { puedeEtiquetar } from './config.ts'
import { PermisoRevocado } from './gmail.ts'
import { pedirReconexion, type Dependencias } from './sincronizar.ts'

/** Saca la etiqueta del hilo `hiloId` en las casillas que lo marcaron. Devuelve en cuántas. */
export const sacarEtiquetasCon = async (deps: Dependencias, hiloId: string): Promise<number> => {
  const fuentes = await deps.sql<{ casilla: string; gmail: string; token: Uint8Array | null; etiqueta: string; scopes: string[] }[]>`
    select m.id as casilla, s.gmail_thread_id as gmail, m.refresh_token as token, m.label_id as etiqueta, m.scopes
    from communication.email_thread_source s
    join communication.mailbox m on m.id = s.mailbox_id
    where s.email_thread_id = ${hiloId} and m.status = 'ACTIVE'
    order by m.id`
  let sacadas = 0
  for (const f of fuentes) {
    if (f.token === null || !puedeEtiquetar(f.scopes)) continue
    try {
      const gmail = deps.gmail(await deps.tokenDeAcceso(descifrar(f.token, deps.clave)))
      await gmail.etiquetarHilo(f.gmail, [], [f.etiqueta])
      sacadas += 1
    } catch (error) {
      if (error instanceof PermisoRevocado) await pedirReconexion(deps.sql, f.casilla)
      // Sólo el tipo y el mensaje propio: nunca contenido de correos.
      else console.error(`[correo] no se sacó la etiqueta: ${error instanceof Error ? `${error.name}: ${error.message}` : 'error'}`)
    }
  }
  return sacadas
}
