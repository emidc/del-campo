import { BUSQUEDA_DE_CORREO_MAXIMA, CORREOS_RECIENTES, latestBatch, misCorreosRecientes } from '@del-campo/api'
import Link from 'next/link'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import { Cabecera } from '@/app/_componentes/Cabecera'
import { instante } from '@/lib/formato'
import { consultar, requireAdmitted } from '@/lib/sesion'

import { guardarReciente } from './acciones'

export const dynamic = 'force-dynamic'

const AVISOS: Readonly<Record<string, string>> = {
  quitado: 'Ese hilo se había quitado de Broker OS y no se vuelve a guardar.',
  vacio: 'Ese hilo no tiene correos para guardar: sólo borradores.',
  error: 'No se pudo guardar. Probá de nuevo en un momento.',
  reconectar: 'Google cortó el permiso de tu Gmail. Reconectalo desde Comunicación.',
  'sin-conectar': 'Tu Gmail no está conectado.',
  'sin-configurar': 'El correo todavía no está configurado en este entorno.',
}

const uno = (valor: string | string[] | undefined): string => (typeof valor === 'string' ? valor : '')

/**
 * T-0073 — «Mis correos recientes»: los últimos hilos del Gmail de quien mira, leídos en el
 * momento, con los de clientes conocidos destacados. Nada se guarda hasta tocar «Guardar»,
 * y la lista sólo la ve su dueño.
 */
export default async function MisCorreosRecientesPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const principal = await requireAdmitted()
  const parametros = await searchParams
  const busqueda = uno(parametros.q).trim().slice(0, BUSQUEDA_DE_CORREO_MAXIMA)
  const aviso = AVISOS[uno(parametros.aviso)]
  const [lote, recientes] = await Promise.all([consultar(latestBatch(principal)), misCorreosRecientes(principal, busqueda)])

  return (
    <main className="envoltorio">
      <Cabecera lote={lote} email={principal.email} />
      <nav className="migas" aria-label="Migas de pan">
        <Link href="/comunicacion">Comunicación</Link>
        <span aria-hidden="true">›</span>
        <span>Mis correos recientes</span>
      </nav>
      <header className="encabezado">
        <div>
          <p className="antetitulo">Correo</p>
          <h1>Mis correos recientes</h1>
          <p className="meta">
            {recientes.estado === 'OK' ? `Tu Gmail (${recientes.email}), leído ahora. ` : ''}
            Sólo los ves vos y Broker OS no guarda nada hasta que tocás «Guardar». Lo guardado queda con la etiqueta «Broker OS» en tu
            Gmail, lo ve todo el equipo en la ficha del cliente y las respuestas que lleguen después se suman solas.
          </p>
        </div>
      </header>

      {aviso === undefined ? null : <p className="estado estado--aviso">{aviso}</p>}

      {recientes.estado === 'OK' && !recientes.puedeEtiquetar ? (
        <div className="fila">
          <p className="estado estado--aviso">
            Reconectá tu Gmail una vez para que lo que guardes quede también con la etiqueta en Gmail. Hasta entonces se guarda igual.
          </p>
          <a className="boton boton--chico" href="/api/correo/google/conectar">
            Reconectar mi Gmail
          </a>
        </div>
      ) : null}

      {recientes.estado === 'OK' ? (
        <section className="tarjeta" aria-label="Tus correos">
          <form className="fila" method="get" action="/correos/recientes" role="search">
            <label className="sr" htmlFor="buscar-correos">
              Buscar en tu Gmail
            </label>
            <input
              id="buscar-correos"
              name="q"
              type="search"
              defaultValue={busqueda}
              maxLength={BUSQUEDA_DE_CORREO_MAXIMA}
              placeholder="Buscar en tu Gmail, como en Gmail: nombre, asunto, from:…"
            />
            <button type="submit" className="boton boton--secundario boton--chico">
              Buscar
            </button>
            {busqueda === '' ? null : (
              <Link className="boton boton--secundario boton--chico" href="/correos/recientes">
                Ver los últimos
              </Link>
            )}
          </form>
          {recientes.correos.length === 0 ? (
            <p className="estado">{busqueda === '' ? 'No hay correos recientes.' : 'Ningún correo coincide con la búsqueda.'}</p>
          ) : (
            <div className="desborde">
              <table>
                <thead>
                  <tr>
                    <th>Asunto</th>
                    <th>De</th>
                    <th>Cliente</th>
                    <th>Último</th>
                    <th>
                      <span className="sr">Guardar</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {recientes.correos.map((c) => (
                    <tr key={c.gmailThreadId} className={c.cliente === null ? undefined : 'reciente--cliente'}>
                      <td>
                        <strong>{c.asunto}</strong>
                        {c.correos > 1 ? <span className="meta"> ({c.correos})</span> : null}
                        <span className="meta reciente__fragmento">{c.fragmento}</span>
                      </td>
                      <td>{c.de.nombre ?? c.de.direccion}</td>
                      <td>
                        {c.cliente === null ? (
                          <span className="meta">—</span>
                        ) : (
                          <Link className="chip" href={`/parte/${c.cliente.id}`}>
                            {c.cliente.nombre}
                          </Link>
                        )}
                      </td>
                      <td>{instante(c.fecha)}</td>
                      <td>
                        {c.guardado !== null ? (
                          <Link href={`/correos/${c.guardado}`}>Guardado</Link>
                        ) : c.quitado ? (
                          <span className="meta">Quitado de Broker OS</span>
                        ) : (
                          <form action={guardarReciente}>
                            <input type="hidden" name="hilo" value={c.gmailThreadId} />
                            <input type="hidden" name="q" value={busqueda} />
                            <BotonEnviar className="boton--chico">Guardar</BotonEnviar>
                          </form>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="meta">
            {busqueda === ''
              ? `Los últimos ${String(CORREOS_RECIENTES)} hilos, sin promociones ni redes sociales. Para algo más viejo, buscalo.`
              : `Hasta ${String(CORREOS_RECIENTES)} hilos, los más recientes primero.`}
          </p>
        </section>
      ) : recientes.estado === 'ERROR' ? (
        <p className="estado estado--aviso">No se pudo leer tu Gmail. Probá de nuevo en un rato.</p>
      ) : recientes.estado === 'SIN_CONFIGURAR' ? (
        <p className="estado">El correo todavía no está configurado en este entorno.</p>
      ) : (
        <section className="tarjeta">
          <div className="fila">
            <p className="meta">
              {recientes.estado === 'RECONECTAR'
                ? 'Google cortó el permiso de tu Gmail, por ejemplo al cambiar la contraseña.'
                : 'Para ver tus correos acá, conectá tu Gmail.'}
            </p>
            <a className="boton boton--chico" href="/api/correo/google/conectar">
              {recientes.estado === 'RECONECTAR' ? 'Reconectar mi Gmail' : 'Conectar mi Gmail'}
            </a>
          </div>
        </section>
      )}
    </main>
  )
}
