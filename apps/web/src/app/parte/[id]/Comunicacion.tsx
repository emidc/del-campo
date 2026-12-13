// La pestaña Comunicación de la ficha: WhatsApp y correos en una sola línea de tiempo,
// agrupados por día y por canal, del más nuevo al más viejo. Dentro de un bloque los
// mensajes se leen de arriba abajo, como en la conversación. Arriba, los temas de los
// correos: elegir uno deja sólo sus correos, de cualquier fecha.

import type { ComunicacionDeCliente, CorreoEnLaFicha, EntradaDeComunicacion, TemaDeCorreo, TemaElegido } from '@del-campo/api'
import { CORREOS_EN_LA_FICHA, DIAS_DE_COMUNICACION } from '@del-campo/api'
import Link from 'next/link'

import { contacto } from '@/app/comunicacion/etiquetas'
import { Mensaje, claveDeMensaje } from '@/app/comunicacion/Mensaje'
import { fechaLarga, instante } from '@/lib/formato'

import { TemasDeCorreo, type TemaEnLista } from './TemasDeCorreo'

export const CANALES = ['todo', 'whatsapp', 'correo'] as const
export type Canal = (typeof CANALES)[number]

const CORREOS_EN_PANTALLA = CORREOS_EN_LA_FICHA.toLocaleString('es-AR')

/** El tema en la URL de la ficha: `gestion-<id>` o `hilo-<id>`. */
export const temaDeLaUrl = (valor: string | undefined): TemaElegido | null => {
  const partes = /^(gestion|hilo)-([0-9a-f-]{36})$/i.exec(valor ?? '')
  return partes?.[2] === undefined ? null : { tipo: partes[1] === 'gestion' ? 'GESTION' : 'HILO', id: partes[2] }
}

const temaEnLaUrl = (tema: TemaElegido): string => `${tema.tipo === 'GESTION' ? 'gestion' : 'hilo'}-${tema.id}`

const cuantos = (n: number, uno: string, varios: string): string => `${String(n)} ${n === 1 ? uno : varios}`

const detalleDelTema = (t: TemaDeCorreo): string =>
  [
    t.tipo === 'GESTION' ? `Gestión, ${cuantos(t.hilos, 'hilo', 'hilos')}` : null,
    cuantos(t.correos, 'correo', 'correos'),
    `último el ${instante(t.ultimo).slice(0, 10)}`,
  ]
    .filter((x) => x !== null)
    .join(' · ')

const NOMBRE_DEL_CANAL: Readonly<Record<Canal, string>> = { todo: 'Todo', whatsapp: 'WhatsApp', correo: 'Correo' }

const DIA_ARGENTINA = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' })

/** Desde la medianoche de Argentina de hace `dias` días: el día más viejo se ve entero. */
export const desdeDeLaVentana = (dias: number, ahora: Date = new Date()): Date =>
  new Date(`${DIA_ARGENTINA.format(new Date(ahora.getTime() - dias * 24 * 60 * 60 * 1000))}T00:00:00-03:00`)

type Bloque =
  | { readonly canal: 'WHATSAPP'; readonly clave: string; readonly conversacionId: number; readonly entradas: EntradaDeComunicacion[] }
  | { readonly canal: 'CORREO'; readonly clave: string; readonly correos: CorreoEnLaFicha[]; readonly horas: string[] }

interface Dia {
  readonly dia: string
  readonly bloques: Bloque[]
}

/** Agrupa las entradas (de la más nueva a la más vieja) en días y, dentro de cada día, en bloques del mismo canal. */
const agrupar = (entradas: readonly EntradaDeComunicacion[]): Dia[] => {
  const dias: Dia[] = []
  for (const e of entradas) {
    const dia = DIA_ARGENTINA.format(e.en)
    let actual = dias.at(-1)
    if (actual?.dia !== dia) {
      actual = { dia, bloques: [] }
      dias.push(actual)
    }
    const ultimo = actual.bloques.at(-1)
    if (e.canal === 'WHATSAPP') {
      if (ultimo?.canal === 'WHATSAPP' && ultimo.conversacionId === e.conversacionId) ultimo.entradas.unshift(e)
      else actual.bloques.push({ canal: 'WHATSAPP', clave: `w-${dia}-${String(actual.bloques.length)}`, conversacionId: e.conversacionId, entradas: [e] })
    } else if (ultimo?.canal === 'CORREO') {
      ultimo.correos.unshift(e.correo)
      ultimo.horas.unshift(instante(e.en).slice(11))
    } else {
      actual.bloques.push({ canal: 'CORREO', clave: `c-${dia}-${String(actual.bloques.length)}`, correos: [e.correo], horas: [instante(e.en).slice(11)] })
    }
  }
  return dias
}

const tituloDelDia = (dia: string, hoy: string): string => {
  const anio = dia.slice(0, 4)
  return `${fechaLarga(dia)}${anio === hoy.slice(0, 4) ? '' : ` de ${anio}`}`
}

const quien = (de: CorreoEnLaFicha['de']): string => (de.nombre === null || de.nombre === '' ? de.direccion : `${de.nombre} <${de.direccion}>`)

function Correo({ correo, hora }: { readonly correo: CorreoEnLaFicha; readonly hora: string }) {
  return (
    <li className="linea-correo">
      {correo.envio === null ? null : <span className="chip chip--envio">{correo.envio}</span>}
      <p className="linea-correo__asunto">{correo.asunto === '' ? '(sin asunto)' : correo.asunto}</p>
      <p className="meta">
        De {quien(correo.de)}
        {correo.para.length === 0 ? null : ` · Para ${correo.para.join(', ')}`} · {hora}
      </p>
      {correo.extracto === '' ? null : <p className="linea-correo__extracto">{correo.extracto}</p>}
      <Link href={`/correos/${correo.hiloId}`}>Ver hilo</Link>
    </li>
  )
}

export function Comunicacion({
  parte,
  comunicacion,
  canal,
  dias,
  diasMaximos,
  mail,
  quitado,
  temas,
  tema,
}: {
  readonly parte: string
  readonly comunicacion: ComunicacionDeCliente
  /** Los temas de los correos del cliente, el más reciente primero. */
  readonly temas: readonly TemaDeCorreo[]
  /** El tema elegido: sólo sus correos, de cualquier fecha. */
  readonly tema: TemaElegido | null
  readonly canal: Canal
  /** Cuántos días se están mostrando. */
  readonly dias: number
  /** Hasta cuántos días se puede pedir. */
  readonly diasMaximos: number
  /** El mail del cliente para «Enviar mail», si tiene. */
  readonly mail: string | null
  readonly quitado: boolean
}) {
  const hoy = DIA_ARGENTINA.format(new Date())
  const enlace = (cambios: { readonly canal?: Canal; readonly dias?: number }): string => {
    const c = cambios.canal ?? canal
    const d = cambios.dias ?? dias
    const extra = [c === 'todo' ? null : `canal=${c}`, d === DIAS_DE_COMUNICACION ? null : `dias=${String(d)}`].filter((x) => x !== null)
    return `/parte/${parte}?seccion=comunicacion${extra.map((x) => `&${x}`).join('')}`
  }
  const visibles = comunicacion.entradas.filter(
    (e) => canal === 'todo' || tema !== null || (canal === 'whatsapp' ? e.canal === 'WHATSAPP' : e.canal === 'CORREO'),
  )
  const porDia = agrupar(visibles)
  const elegido = tema === null ? null : (temas.find((t) => t.tipo === tema.tipo && t.id === tema.id) ?? null)
  const lista: TemaEnLista[] = temas.map((t) => ({
    clave: temaEnLaUrl(t),
    titulo: t.titulo,
    detalle: detalleDelTema(t),
    href: `/parte/${parte}?seccion=comunicacion&tema=${temaEnLaUrl(t)}`,
  }))
  const conversacion = (id: number) => comunicacion.conversaciones.find((c) => c.id === id)
  const ultima = comunicacion.conversaciones.at(0)

  return (
    <section className="tarjeta">
      <div className="encabezado-tarjeta">
        <h2>Comunicación</h2>
        <div className="fila">
          {ultima === undefined ? null : (
            <Link className="boton boton--secundario" href={`/comunicacion/${String(ultima.id)}`}>
              Escribir por WhatsApp
            </Link>
          )}
          {mail === null ? null : (
            <a
              className="boton boton--secundario"
              href={`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(mail)}`}
              target="_blank"
              rel="noreferrer"
            >
              Enviar mail ↗
            </a>
          )}
        </div>
      </div>
      {quitado ? (
        <p className="estado" role="status">
          El hilo se quitó de Broker OS.
        </p>
      ) : null}
      {lista.length === 0 ? null : <TemasDeCorreo temas={lista} />}
      {tema === null ? (
        <nav className="segmentos" aria-label="Canal">
          {CANALES.map((c) => (
            <Link key={c} href={enlace({ canal: c })} className={c === canal ? 'segmento segmento--activo' : 'segmento'} aria-current={c === canal ? 'true' : undefined}>
              <span>{NOMBRE_DEL_CANAL[c]}</span>
            </Link>
          ))}
        </nav>
      ) : (
        <p className="tema-elegido" role="status">
          <strong>Tema: {elegido?.titulo ?? 'ya no está en esta ficha'}</strong>
          {elegido === null ? null : <span className="meta">{detalleDelTema(elegido)}</span>}
          <Link href={`/parte/${parte}?seccion=comunicacion`}>Ver toda la comunicación</Link>
        </p>
      )}

      {porDia.length === 0 ? (
        <p className="meta">
          {tema !== null
            ? 'Este tema no tiene correos guardados en la ficha.'
            : canal === 'correo'
            ? 'No hay correos guardados en este período. Para guardar uno, marcalo en Gmail con la etiqueta «Broker OS» o guardalo desde «Mis correos recientes».'
            : canal === 'whatsapp'
              ? 'No hay mensajes de WhatsApp en este período con los teléfonos cargados de este cliente.'
              : 'No hay mensajes ni correos en este período.'}
        </p>
      ) : (
        porDia.map((d) => (
          <div key={d.dia} className="dia-de-comunicacion">
            <h3>{d.dia === hoy ? 'Hoy' : tituloDelDia(d.dia, hoy)}</h3>
            {d.bloques.map((b) => {
              if (b.canal === 'CORREO') {
                return (
                  <div key={b.clave} className="bloque-de-comunicacion">
                    <p className="bloque-de-comunicacion__canal">Correo</p>
                    <ul className="lista-correos">
                      {b.correos.map((c, n) => (
                        <Correo key={c.id} correo={c} hora={b.horas[n] ?? ''} />
                      ))}
                    </ul>
                  </div>
                )
              }
              const c = conversacion(b.conversacionId)
              return (
                <div key={b.clave} className="bloque-de-comunicacion">
                  <p className="bloque-de-comunicacion__canal">
                    WhatsApp{c === undefined ? null : ` · ${contacto(c.contacto)}`} ·{' '}
                    <Link href={`/comunicacion/${String(b.conversacionId)}`}>Ver conversación</Link>
                  </p>
                  <div className="hilo">
                    {b.entradas.map((e, n) => (e.canal === 'WHATSAPP' ? <Mensaje key={claveDeMensaje(e.item, n)} item={e.item} /> : null))}
                  </div>
                </div>
              )
            })}
          </div>
        ))
      )}

      {tema !== null ? null : comunicacion.recortado ? (
        <p className="meta">Se muestran los últimos {CORREOS_EN_PANTALLA} correos; los anteriores están en cada hilo.</p>
      ) : comunicacion.anteriores && dias < diasMaximos ? (
        <p>
          <Link href={enlace({ dias: Math.min(dias + DIAS_DE_COMUNICACION, diasMaximos) })}>Ver anteriores</Link>
        </p>
      ) : null}
    </section>
  )
}
