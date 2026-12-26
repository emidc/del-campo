import type { Aniversario, Bienvenida, Cumpleanos, EnRiesgo, OpportunityKind, Senal, Tasa } from '@del-campo/api'
import {
  DIAS_DE_BIENVENIDA,
  DIAS_DE_CONVERSION,
  DIAS_DE_SINIESTRO,
  DIAS_ENTRE_OFERTAS,
  NOMBRES_DE_OPORTUNIDAD,
  umbralSemestral,
  latestBatch,
  marketing,
} from '@del-campo/api'
import Link from 'next/link'

import { Cabecera } from '@/app/_componentes/Cabecera'
import { fecha, instante } from '@/lib/formato'
import { consultar, requireAdmitted } from '@/lib/sesion'

import { AccionesDeMomento, Permiso, SeguimientoDeOportunidad, Umbral } from './Acciones'

export const dynamic = 'force-dynamic'

/**
 * Marketing y fidelización (primera versión, 21/12/2026): una lista diaria de acciones
 * puntuales, cada una con su motivo. Nada masivo. Momentos del cliente, oportunidades de
 * cartera, clientes en riesgo y resultados, en pestañas como las de Renovaciones.
 */
const PESTANAS = [
  { id: 'momentos', nombre: 'Momentos' },
  { id: 'oportunidades', nombre: 'Oportunidades' },
  { id: 'riesgo', nombre: 'En riesgo' },
  { id: 'resultados', nombre: 'Resultados' },
] as const

type Pestana = (typeof PESTANAS)[number]['id']

const TIPOS = Object.keys(NOMBRES_DE_OPORTUNIDAD) as OpportunityKind[]

const SENALES: Readonly<Record<Senal, string>> = {
  PERDIDA: 'Póliza perdida',
  AUMENTO: 'Aumento fuerte',
  SINIESTRO: 'Siniestro demorado',
}

const uno = (valor: string | string[] | undefined): string | undefined => (Array.isArray(valor) ? valor[0] : valor)

const porCiento = (de: number, sobre: number): string => (sobre === 0 ? '—' : `${Math.round((de / sobre) * 100).toLocaleString('es-AR')} %`)

const cuandoCumple = (dia: string, hoy: string): string => {
  const dias = Math.round((Date.parse(`${dia}T12:00:00Z`) - Date.parse(`${hoy}T12:00:00Z`)) / 86_400_000)
  if (dias === 0) return 'Hoy'
  if (dias === 1) return 'Mañana'
  if (dias === -1) return 'Ayer'
  return new Date(`${dia}T12:00:00Z`).toLocaleDateString('es-AR', { weekday: 'long', timeZone: 'UTC' }).replace(/^./, (l) => l.toUpperCase())
}

const Contacto = ({ mail, celular }: { readonly mail: boolean; readonly celular: boolean }) =>
  mail && celular ? null : (
    <span className="texto-aviso">
      {' '}
      · sin {!mail && !celular ? 'mail ni celular' : mail ? 'celular' : 'mail'}
    </span>
  )

const diasDesde = (dia: string, hoy: string): number => Math.round((Date.parse(`${hoy}T12:00:00Z`) - Date.parse(`${dia}T12:00:00Z`)) / 86_400_000)

/** El valor grande de un indicador sin datos: un texto gris en lugar de una raya o un cero. */
const SinDatos = () => <span className="indicador__valor meta">Sin datos todavía</span>

function Cumpleanos({ lista, hoy }: { readonly lista: readonly Cumpleanos[]; readonly hoy: string }) {
  return (
    <section className="tarjeta">
      <h2>Cumpleaños ({lista.length})</h2>
      <p className="meta">De ayer a mañana (el lunes, también el fin de semana). Al saludarlos, salen de la lista. Sin venta.</p>
      {lista.length === 0 ? (
        <p className="estado">No hay cumpleaños para saludar.</p>
      ) : (
        <div className="desborde">
          <table>
            <thead>
              <tr>
                <th>Cuándo</th>
                <th>Cliente</th>
                <th>Responsable</th>
                <th>Saludar</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((c) => (
                <tr key={c.partyId}>
                  <td>
                    {cuandoCumple(c.dia, hoy)} · {fecha(c.dia).slice(0, 5)}
                  </td>
                  <td>
                    <Link href={`/parte/${c.partyId}`}>{c.nombre}</Link> <span className="meta">· {c.edad} años</span>
                    <Contacto mail={c.conMail} celular={c.conCelular} />
                  </td>
                  <td>{c.responsable ?? '—'}</td>
                  <td>
                    <AccionesDeMomento poliza={c.polizaId} momento="CUMPLEANOS" cliente={c.nombre} conMail={c.conMail} conCelular={c.conCelular} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function Aniversarios({ lista, hoy }: { readonly lista: readonly Aniversario[]; readonly hoy: string }) {
  return (
    <section className="tarjeta">
      <h2>Aniversario como cliente ({lista.length})</h2>
      <p className="meta">Cumplen años con Del Campo, desde el inicio de su primera póliza. Con una póliza vigente. Sin venta.</p>
      {lista.length === 0 ? (
        <p className="estado">No hay aniversarios para saludar.</p>
      ) : (
        <div className="desborde">
          <table>
            <thead>
              <tr>
                <th>Cuándo</th>
                <th>Cliente</th>
                <th>Responsable</th>
                <th>Saludar</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((a) => (
                <tr key={a.partyId}>
                  <td>
                    {cuandoCumple(a.dia, hoy)} · {fecha(a.dia).slice(0, 5)}
                  </td>
                  <td>
                    <Link href={`/parte/${a.partyId}`}>{a.nombre}</Link>{' '}
                    <span className="meta">
                      · {a.anios === 1 ? '1 año' : `${String(a.anios)} años`} (desde {fecha(a.desde)})
                    </span>
                    <Contacto mail={a.conMail} celular={a.conCelular} />
                  </td>
                  <td>{a.responsable ?? '—'}</td>
                  <td>
                    <AccionesDeMomento poliza={a.polizaId} momento="ANIVERSARIO" cliente={a.nombre} conMail={a.conMail} conCelular={a.conCelular} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function Bienvenidas({ lista, hoy }: { readonly lista: readonly Bienvenida[]; readonly hoy: string }) {
  return (
    <section className="tarjeta">
      <h2>Bienvenida ({lista.length})</h2>
      <p className="meta">
        Clientes nuevos de los últimos {DIAS_DE_BIENVENIDA} días. Lleva cómo avisar un siniestro y el WhatsApp; el mail pide el permiso para ofertas.
      </p>
      {lista.length === 0 ? (
        <p className="estado">No hay clientes nuevos para dar la bienvenida.</p>
      ) : (
        <div className="desborde">
          <table>
            <thead>
              <tr>
                <th>Cliente desde</th>
                <th>Cliente</th>
                <th>Póliza</th>
                <th>Responsable</th>
                <th>Permiso</th>
                <th>Enviar</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((b) => (
                <tr key={b.partyId}>
                  <td>
                    {fecha(b.desde).slice(0, 5)}
                    <br />
                    <span className="meta">
                      {diasDesde(b.desde, hoy) === 0 ? 'Hoy' : `Hace ${String(diasDesde(b.desde, hoy))} días`} · quedan{' '}
                      {DIAS_DE_BIENVENIDA - diasDesde(b.desde, hoy)}
                    </span>
                  </td>
                  <td>
                    <Link href={`/parte/${b.partyId}`}>{b.nombre}</Link>
                    <Contacto mail={b.conMail} celular={b.conCelular} />
                  </td>
                  <td>
                    <Link href={`/poliza/${b.polizaId}`}>{b.poliza}</Link> · {b.riesgo ?? 'sin riesgo'} · {b.compania}
                  </td>
                  <td>{b.responsable ?? '—'}</td>
                  <td>
                    <Permiso cliente={b.partyId} nombre={b.nombre} permiso={b.permiso} />
                  </td>
                  <td>
                    <AccionesDeMomento poliza={b.polizaId} momento="BIENVENIDA" cliente={b.nombre} conMail={b.conMail} conCelular={b.conCelular} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function ListaEnRiesgo({ lista, umbral }: { readonly lista: readonly EnRiesgo[]; readonly umbral: number }) {
  return (
    <section className="tarjeta">
      <div className="fila fila--entre">
        <h2>En riesgo ({lista.length})</h2>
        <Umbral valor={umbral} />
      </div>
      <p className="meta">Clientes para llamar. Mientras estén acá, no se les ofrece nada.</p>
      <details className="reglas">
        <summary>Qué entra</summary>
        Pólizas anuladas o vencidas sin renovar en los últimos 60 días, sin otra del mismo ramo; renovaciones con un aumento de prima de {umbral} % o más si la vigencia era anual, o de {umbralSemestral(umbral)} % o más si era semestral o más corta;
        siniestros abiertos hace más de {DIAS_DE_SINIESTRO} días. La cuota impaga sigue en Pagos.
      </details>
      {lista.length === 0 ? (
        <p className="estado">No hay clientes en riesgo.</p>
      ) : (
        <div className="desborde">
          <table>
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Señal</th>
                <th>Cliente</th>
                <th>Detalle</th>
                <th>Responsable</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((r, i) => (
                <tr key={`${r.partyId}-${r.senal}-${String(i)}`}>
                  <td>{fecha(r.fecha)}</td>
                  <td>
                    <span className="chip chip--alerta">{SENALES[r.senal]}</span>
                  </td>
                  <td>
                    <Link href={`/parte/${r.partyId}`}>{r.nombre}</Link>
                    {r.telefono === null ? null : (
                      <>
                        <br />
                        <a className="meta" href={`tel:${r.telefono.replace(/[^\d+]/g, '')}`}>
                          {r.telefono}
                        </a>
                      </>
                    )}
                  </td>
                  <td>
                    <Link href={r.href}>{r.detalle}</Link>
                  </td>
                  <td>{r.responsable ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function TablaDeTasas({ titulo, filas, de, sobre }: { readonly titulo: string; readonly filas: readonly Tasa[]; readonly de: string; readonly sobre: string }) {
  return (
    <div className="desborde">
      <table>
        <thead>
          <tr>
            <th>{titulo}</th>
            <th>{sobre}</th>
            <th>{de}</th>
            <th>%</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((f) => (
            <tr key={f.nombre}>
              <td>{f.nombre}</td>
              <td>{f.sobre}</td>
              <td>{f.de}</td>
              <td>{porCiento(f.de, f.sobre)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default async function MarketingPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const principal = await requireAdmitted()
  const params = await searchParams
  const pedida = uno(params.pestana)
  const pestana: Pestana = PESTANAS.some((p) => p.id === pedida) ? (pedida as Pestana) : 'momentos'
  const pedido = uno(params.tipo)
  const tipo: OpportunityKind = TIPOS.includes(pedido as OpportunityKind) ? (pedido as OpportunityKind) : 'RIESGO_SIN_TRANSFERIR'

  const [lote, datos] = await consultar(Promise.all([latestBatch(principal), marketing(principal)]))
  const r = datos.resultados
  const cuentas: Readonly<Record<Pestana, number | null>> = {
    momentos: datos.cumpleanos.length + datos.aniversarios.length + datos.bienvenidas.length,
    oportunidades: datos.oportunidades.filter((o) => o.estado === 'NUEVA').length,
    riesgo: datos.enRiesgo.length,
    resultados: null,
  }
  const delTipo = datos.oportunidades.filter((o) => o.tipo === tipo)

  return (
    <main className="envoltorio">
      <Cabecera lote={lote} email={principal.email} />

      <p className="antetitulo">Marketing</p>
      <h1>Marketing y fidelización</h1>
      <p className="meta">Acciones puntuales para hoy, cada una con su motivo. Broker OS propone; una persona decide y envía.</p>

      <nav className="segmentos" aria-label="Pestañas de Marketing">
        {PESTANAS.map((p) => {
          const activa = p.id === pestana
          const cuenta = cuentas[p.id]
          return (
            <Link
              key={p.id}
              href={`/marketing?pestana=${p.id}`}
              className={activa ? 'segmento segmento--activo' : 'segmento'}
              aria-current={activa ? 'true' : undefined}
            >
              <span>{p.nombre}</span>
              {cuenta === null ? null : <span className="segmento__cuenta">{cuenta}</span>}
            </Link>
          )
        })}
      </nav>

      {pestana === 'momentos' ? (
        <>
          <Cumpleanos lista={datos.cumpleanos} hoy={datos.hoy} />
          <Aniversarios lista={datos.aniversarios} hoy={datos.hoy} />
          <Bienvenidas lista={datos.bienvenidas} hoy={datos.hoy} />
        </>
      ) : null}

      {pestana === 'oportunidades' ? (
        <section className="tarjeta">
          <nav className="segmentos" aria-label="Tipo de oportunidad">
            {TIPOS.map((t) => {
              const activa = t === tipo
              const lista = datos.oportunidades.filter((o) => o.tipo === t)
              const nuevas = lista.filter((o) => o.estado === 'NUEVA').length
              return (
                <Link
                  key={t}
                  href={`/marketing?pestana=oportunidades&tipo=${t}`}
                  className={activa ? 'segmento segmento--activo' : 'segmento'}
                  aria-current={activa ? 'true' : undefined}
                >
                  <span>{NOMBRES_DE_OPORTUNIDAD[t]}</span>
                  <span className="segmento__cuenta">{lista.length}</span>
                  {nuevas === lista.length ? null : (
                    <span className="segmento__detalle">
                      {nuevas} {nuevas === 1 ? 'nueva' : 'nuevas'}
                    </span>
                  )}
                </Link>
              )
            })}
          </nav>
          <p className="meta">
            {tipo === 'RIESGO_SIN_TRANSFERIR'
              ? 'Riesgos de la ficha propuestos para transferir hace más de 30 días y todavía sin póliza.'
              : tipo === 'EMPRESA_SIN_RC'
                ? 'Empresas sin RC general (la RC automotor de una flota no cuenta).'
                : 'Personas con Automotor y sin Hogar, Combinado familiar ni Incendio vivienda.'}{' '}
            Ofrecelo en la próxima conversación, mejor cerca del vencimiento.
          </p>
          <details className="reglas">
            <summary>Reglas de contacto</summary>
            Una oferta por cliente cada {DIAS_ENTRE_OFERTAS} días, por mail; por WhatsApp, sólo con permiso. Los clientes en riesgo o con un siniestro abierto no
            aparecen. Lo descartado no vuelve por 12 meses.
          </details>
          {delTipo.length === 0 ? (
            <p className="estado">No hay oportunidades de este tipo.</p>
          ) : (
            <div className="desborde">
              <table>
                <thead>
                  <tr>
                    <th>Próximo vencimiento</th>
                    <th>Cliente</th>
                    <th>Motivo</th>
                    <th>Responsable</th>
                    <th>Permiso</th>
                    <th>Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {delTipo.map((o) => (
                    <tr key={`${o.partyId}-${o.itemId ?? ''}`}>
                      <td>
                        {o.vencimiento === null ? (
                          '—'
                        ) : (
                          <>
                            {fecha(o.vencimiento.fecha)}
                            <br />
                            <span className="meta">
                              {o.vencimiento.poliza}
                              {o.vencimiento.riesgo === null ? '' : ` · ${o.vencimiento.riesgo}`}
                            </span>
                          </>
                        )}
                      </td>
                      <td>
                        <Link href={o.tipo === 'RIESGO_SIN_TRANSFERIR' ? `/parte/${o.partyId}?seccion=riesgos` : `/parte/${o.partyId}`}>{o.nombre}</Link>
                      </td>
                      <td>{o.motivo}</td>
                      <td>{o.responsable ?? '—'}</td>
                      <td>
                        <Permiso cliente={o.partyId} nombre={o.nombre} permiso={o.permiso} />
                      </td>
                      <td>
                        <SeguimientoDeOportunidad
                          cliente={o.partyId}
                          nombre={o.nombre}
                          tipo={o.tipo}
                          item={o.itemId}
                          estado={o.estado}
                          polizas={o.polizas}
                          esperarHasta={o.esperarHasta}
                        />
                        {o.actualizada === null ? null : (
                          <span className="meta">
                            <br />
                            {o.actualizada.por ?? ''} · {instante(o.actualizada.en)}
                          </span>
                        )}
                        {o.esperarHasta === null || o.estado !== 'NUEVA' ? null : (
                          <span className="meta">
                            <br />
                            Esperar hasta el {fecha(o.esperarHasta)}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {pestana === 'riesgo' ? <ListaEnRiesgo lista={datos.enRiesgo} umbral={datos.umbral} /> : null}

      {pestana === 'resultados' ? (
        <>
          <div className="indicadores">
            <div className="indicador">
              {r.retencion.sobre === 0 ? <SinDatos /> : <span className="indicador__valor">{porCiento(r.retencion.de, r.retencion.sobre)}</span>}
              <span className="indicador__titulo">Retención de clientes</span>
              <span className="indicador__definicion">
                De los {r.retencion.sobre} clientes con póliza vigente hace 12 meses, {r.retencion.de} siguen teniendo una.
              </span>
            </div>
            <div className="indicador">
              {r.clientesActivos === 0 ? (
                <SinDatos />
              ) : (
                <span className="indicador__valor">{(r.polizasActivas / r.clientesActivos).toLocaleString('es-AR', { maximumFractionDigits: 2 })}</span>
              )}
              <span className="indicador__titulo">Pólizas por cliente</span>
              <span className="indicador__definicion">
                {r.polizasActivas} pólizas vigentes sobre {r.clientesActivos} clientes activos. {porCiento(r.conUnaSola, r.clientesActivos)} tiene una sola.
              </span>
            </div>
            <div className="indicador">
              {r.clientesActivos === 0 ? <SinDatos /> : <span className="indicador__valor">{porCiento(r.alcance.aceptan, r.clientesActivos)}</span>}
              <span className="indicador__titulo">Aceptan ofertas</span>
              <span className="indicador__definicion">
                De los clientes activos: {porCiento(r.alcance.respondieron, r.clientesActivos)} respondió si acepta ofertas,{' '}
                {porCiento(r.alcance.conCelular, r.clientesActivos)} tiene celular y {porCiento(r.alcance.conMail, r.clientesActivos)} mail.
              </span>
            </div>
          </div>

          <section className="tarjeta">
            <h2>Renovación</h2>
            <p className="meta">Pólizas que vencieron en los últimos 12 meses (sin las anuladas) y cuántas tienen su renovación en Broker OS.</p>
            {r.renovacionPorRamo.length === 0 ? (
              <p className="estado">No hay pólizas vencidas en los últimos 12 meses.</p>
            ) : (
              <div className="dos-columnas">
                <TablaDeTasas titulo="Ramo" filas={r.renovacionPorRamo} sobre="Vencidas" de="Renovadas" />
                <TablaDeTasas titulo="Compañía" filas={r.renovacionPorCompania} sobre="Vencidas" de="Renovadas" />
              </div>
            )}
          </section>

          <section className="tarjeta">
            <h2>Conversión de oportunidades</h2>
            <p className="meta">
              Ganadas sobre ganadas más descartadas, en los últimos {DIAS_DE_CONVERSION} días.{' '}
              {r.datosDesde === null
                ? 'Todavía no hay oportunidades con seguimiento.'
                : Date.now() - r.datosDesde.getTime() < DIAS_DE_CONVERSION * 86_400_000
                  ? `Hay datos desde el ${instante(r.datosDesde).slice(0, 10)}: el número dice algo con ${String(DIAS_DE_CONVERSION)} días de datos.`
                  : null}
            </p>
            {r.conversion.some((c) => c.sobre > 0) ? <TablaDeTasas titulo="Tipo" filas={r.conversion} sobre="Cerradas" de="Ganadas" /> : null}
          </section>
          <p className="meta">Todavía no se miden aperturas de mail, NPS ni rentabilidad por cliente.</p>
        </>
      ) : null}
    </main>
  )
}
