import type { ClaimStage, ClaimSummary } from '@del-campo/api'
import { CLAIM_STAGES, ETAPAS_DE_SINIESTRO, TIPOS_DE_SINIESTRO, integrantesDelEquipo, latestBatch, siniestros } from '@del-campo/api'
import Link from 'next/link'

import { Cabecera } from '@/app/_componentes/Cabecera'
import { Paginacion } from '@/app/_componentes/Paginacion'
import { IconoCheck, IconoReloj } from '@/app/_componentes/Iconos'
import { Retrato } from '@/app/_componentes/Retrato'
import { fecha } from '@/lib/formato'
import { consultar, requireAdmitted } from '@/lib/sesion'

import type { Espera } from './senales'
import { diasSinNovedades, esperaDe, ordenDeJuicios, ordenDelTablero, plazoDeLaCompania, senalDeTarjeta, urgenciaDe } from './senales'
import { TablaDeSiniestros } from './TablaDeSiniestros'

export const dynamic = 'force-dynamic'

const uno = (valor: string | string[] | undefined): string | undefined => (Array.isArray(valor) ? valor[0] : valor)

const POR_PAGINA = 100

const ESPERAS_DEL_TABLERO: readonly (readonly [Espera, string])[] = [
  ['NOS_TOCA', 'Nos toca'],
  ['COMPANIA', 'Esperando a la compañía'],
  ['CLIENTE', 'Esperando al cliente'],
]

const esEspera = (valor: string | undefined): valor is Espera => ESPERAS_DEL_TABLERO.some(([e]) => e === valor)

const hoyEnMendoza = (): string =>
  new Date().toLocaleDateString('en-CA', {
    timeZone: 'America/Argentina/Mendoza',
  })

/** Las columnas del tablero. Cierre sólo aparece si hay un siniestro reabierto ahí. */
const COLUMNAS: readonly ClaimStage[] = CLAIM_STAGES.filter((e) => e !== 'CIERRE')

export default async function SiniestrosPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const principal = await requireAdmitted()
  const p = await searchParams
  const historial = uno(p.historial) === '1'
  const mios = uno(p.mios) === '1'
  const cliente = uno(p.cliente)
  const poliza = uno(p.poliza)
  const responsable = uno(p.responsable)
  const acotada = cliente !== undefined || poliza !== undefined
  const busqueda = (uno(p.q) ?? '').trim().slice(0, 100)
  const anioPedido = Number(uno(p.anio))
  const anio = Number.isInteger(anioPedido) && anioPedido >= 2000 && anioPedido <= 2100 ? anioPedido : undefined
  const paginaPedida = Number(uno(p.pagina))
  const pagina = Number.isInteger(paginaPedida) && paginaPedida > 0 ? paginaPedida : 1
  const enTabla = historial || acotada
  const esperaPedida = uno(p.espera)
  const soloEspera = esEspera(esperaPedida) ? esperaPedida : undefined
  const soloVencidos = uno(p.vencido) === '1'

  const [lote, resultado, integrantes] = await consultar(
    Promise.all([
      latestBatch(principal),
      siniestros(principal, {
        // Con una búsqueda se buscan también los abiertos: la compañía llama con un número en curso.
        scope: acotada || (historial && busqueda !== '') ? 'TODOS' : historial ? 'CERRADOS' : 'ABIERTOS',
        onlyMine: mios && !enTabla,
        ...(cliente === undefined ? {} : { partyId: cliente }),
        ...(poliza === undefined ? {} : { policyId: poliza }),
        ...(responsable === undefined || enTabla ? {} : { assignedUserId: responsable }),
        ...(enTabla
          ? {
              text: busqueda,
              limit: POR_PAGINA,
              offset: (pagina - 1) * POR_PAGINA,
            }
          : busqueda === ''
            ? {}
            : { text: busqueda }),
        ...(enTabla && anio !== undefined ? { year: anio } : {}),
      }),
      integrantesDelEquipo(principal),
    ]),
  )
  const hoy = hoyEnMendoza()
  const porCorreo = new Map(integrantes.map((i) => [i.email, i]))
  const vencido = (s: ClaimSummary): boolean => urgenciaDe(s, hoy) === 'VENCIDO'
  // En el tablero, los contadores cuentan todo lo cargado y los filtros de espera y plazo se
  // aplican después, sobre la misma lista.
  const cargados = resultado.claims
  const lista = enTabla
    ? cargados
    : cargados.filter((s) => (soloEspera === undefined || esperaDe(s.status) === soloEspera) && (!soloVencidos || vencido(s)))

  const enlaceDelTablero = (cambios: { espera?: Espera | undefined; vencido?: boolean; responsable?: string | undefined }): string => {
    const q = new URLSearchParams()
    if (mios) q.set('mios', '1')
    const quien = 'responsable' in cambios ? cambios.responsable : responsable
    if (quien !== undefined) q.set('responsable', quien)
    if (busqueda !== '') q.set('q', busqueda)
    const espera = 'espera' in cambios ? cambios.espera : soloEspera
    if (espera !== undefined) q.set('espera', espera)
    if ('vencido' in cambios ? cambios.vencido : soloVencidos) q.set('vencido', '1')
    const texto = q.toString()
    return texto === '' ? '/siniestros' : `/siniestros?${texto}`
  }

  const pestana = (etiqueta: string, activo: boolean, href: string) => (
    <Link href={href} aria-current={activo ? 'page' : undefined}>
      {etiqueta}
    </Link>
  )

  const enlaceDePagina = (n: number): string => {
    const q = new URLSearchParams()
    if (historial) q.set('historial', '1')
    if (cliente !== undefined) q.set('cliente', cliente)
    if (poliza !== undefined) q.set('poliza', poliza)
    if (busqueda !== '') q.set('q', busqueda)
    if (anio !== undefined) q.set('anio', String(anio))
    if (n > 1) q.set('pagina', String(n))
    return `/siniestros?${q.toString()}`
  }
  const paginas = Math.max(1, Math.ceil(resultado.total / POR_PAGINA))
  const anioActual = Number(hoy.slice(0, 4))

  const tarjeta = (s: ClaimSummary) => {
    const senal = senalDeTarjeta(s, hoy)
    const quieto = s.litigation === null ? diasSinNovedades(s, hoy) : null
    const plazo = plazoDeLaCompania(s, hoy)
    const urgencia = urgenciaDe(s, hoy)
    const espera = esperaDe(s.status)
    const integrante = s.assignedEmail === null ? undefined : porCorreo.get(s.assignedEmail)
    return (
      <li key={s.id} className="tarjeta-siniestro" data-urgencia={urgencia ?? undefined}>
        <div className="tarjeta-siniestro__cabeza">
          <Link href={`/siniestros/${s.id}`} className="tarjeta-siniestro__cliente">
            {s.partyName ?? 'Sin nombre'}
          </Link>
          {integrante === undefined ? (
            s.assignedEmail === null ? (
              <span className="tarjeta-siniestro__sin-responsable" title="Sin responsable">
                <span className="sr">Sin responsable</span>
              </span>
            ) : null
          ) : (
            <span title={`Lo lleva ${integrante.name}`}>
              <Retrato usuario={integrante.userId} nombre={integrante.name} conFoto={integrante.hasPhoto} tamano={26} />
              <span className="sr">Lo lleva {integrante.name}</span>
            </span>
          )}
        </div>
        <p className="tarjeta-siniestro__evento">
          {s.eventType === null ? 'Sin tipo' : TIPOS_DE_SINIESTRO[s.eventType]}
          {s.insurerName === null ? null : ` · ${s.insurerName}`}
        </p>
        <p className={`senal senal--${senal.tipo.toLowerCase()}`}>
          {senal.tipo === 'LISTO' ? <IconoCheck /> : null}
          <span>{senal.texto}</span>
        </p>
        {espera === 'NOS_TOCA' && (plazo === null || plazo.faltan < 0) && quieto === null ? null : (
          <span className="chips">
            {espera === 'NOS_TOCA' ? null : (
              <span className="chip chip--espera">
                <IconoReloj />
                {espera === 'COMPANIA' ? 'Compañía' : 'Cliente'}
              </span>
            )}
            {plazo !== null && plazo.faltan >= 0 ? (
              <span className={urgencia === 'POR_VENCER' ? 'chip chip--plazo chip--por-vencer' : 'chip chip--plazo'}>
                {plazo.faltan === 0 ? 'Vence hoy' : `Vence ${fecha(plazo.vence).slice(0, 5)}`}
              </span>
            ) : null}
            {quieto === null ? null : <span className="chip chip--quieto">{quieto} d quieto</span>}
          </span>
        )}
      </li>
    )
  }

  // Los que están en juicio o mediación salen de la columna de su etapa.
  const enJuicio = ordenDeJuicios(lista.filter((s) => s.litigation !== null))
  const porEtapa = lista.filter((s) => s.litigation === null)
  const columnas = porEtapa.some((s) => s.stage === 'CIERRE') ? [...COLUMNAS, 'CIERRE' as const] : COLUMNAS
  const sinResponsable = cargados.filter((s) => s.assignedEmail === null).length
  const vencidos = cargados.filter(vencido).length
  const porEspera = (e: Espera): number => cargados.filter((s) => esperaDe(s.status) === e).length

  const segmento = (etiqueta: string, cuenta: number, activo: boolean, href: string, alerta = false) => (
    <Link
      key={etiqueta}
      href={href}
      className={[
        'segmento',
        activo ? 'segmento--activo' : null,
        cuenta === 0 && !activo ? 'segmento--cero' : null,
        alerta ? 'segmento--alerta' : null,
      ]
        .filter((c) => c !== null)
        .join(' ')}
      aria-current={activo ? 'true' : undefined}
    >
      {etiqueta} <span className="segmento__cuenta">{cuenta}</span>
    </Link>
  )

  return (
    <main className="envoltorio envoltorio--ancho siniestros">
      <Cabecera lote={lote} email={principal.email} />

      <header className="encabezado">
        <div>
          <p className="antetitulo">Siniestros</p>
          <h1>Siniestros</h1>
          {enTabla ? null : (
            <p className="meta">
              {resultado.total === 1 ? '1 en curso' : `${String(resultado.total)} en curso`}
              {resultado.total > cargados.length ? ` · el tablero muestra los ${String(cargados.length)} más recientes` : null}
            </p>
          )}
        </div>
        <div className="fila">
          <Link className="boton" href="/siniestros/nuevo">
            Denunciar siniestro
          </Link>
        </div>
      </header>

      <nav className="pestanas" aria-label="Filtros de siniestros">
        {pestana('En curso', !mios && !historial && !acotada, '/siniestros')}
        {pestana('Los míos', mios && !historial, '/siniestros?mios=1')}
        {pestana('Historial', historial, '/siniestros?historial=1')}
      </nav>

      {responsable === undefined || responsable === 'SIN_RESPONSABLE' || enTabla ? null : (
        <p className="meta">
          Mostrando los de un integrante. <Link href="/siniestros">Ver todos</Link>
        </p>
      )}

      {enTabla ? (
        <>
          {acotada ? (
            <p className="meta">
              Siniestros {cliente === undefined ? 'de una póliza' : 'de un cliente'}, abiertos y cerrados.{' '}
              <Link href={cliente === undefined ? `/poliza/${poliza ?? ''}` : `/parte/${cliente}?seccion=siniestros`}>
                Volver a la ficha
              </Link>
            </p>
          ) : (
            <form className="buscador" method="get" action="/siniestros" role="search">
              <input type="hidden" name="historial" value="1" />
              <div className="campo" style={{ gridColumn: 'span 2' }}>
                <label htmlFor="q">Buscar</label>
                <input id="q" name="q" type="search" defaultValue={busqueda} placeholder="Cliente, n.º de siniestro o n.º de póliza" />
              </div>
              <div className="campo">
                <label htmlFor="anio">Año del siniestro</label>
                <select id="anio" name="anio" defaultValue={anio === undefined ? '' : String(anio)}>
                  <option value="">Todos</option>
                  {Array.from({ length: anioActual - 2017 }, (_, i) => anioActual - i).map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </div>
              <div className="acciones">
                <button type="submit" className="boton">
                  Buscar
                </button>
              </div>
            </form>
          )}
          {lista.length === 0 ? (
            <p className="estado">
              {busqueda === ''
                ? 'No hay siniestros para mostrar.'
                : `No encontramos «${busqueda}». Probá con el cliente, la póliza o el n.º de siniestro de la compañía.`}
            </p>
          ) : (
            <>
              <p className="meta">
                {resultado.total === 1 ? '1 siniestro' : `${String(resultado.total)} siniestros`}
                {historial && busqueda !== '' ? ', abiertos y cerrados,' : ''} del más reciente al más antiguo.
              </p>
              <TablaDeSiniestros siniestros={lista} />
              <Paginacion
                pagina={pagina}
                paginas={paginas}
                desde={(pagina - 1) * POR_PAGINA + 1}
                hasta={(pagina - 1) * POR_PAGINA + lista.length}
                total={resultado.total}
                enlace={enlaceDePagina}
              />
            </>
          )}
        </>
      ) : (
        <>
          <div className="barra-tablero">
            <div className="barra-siniestro__grupo">
              <nav className="segmentos" aria-label="Quién tiene que mover">
                {segmento('Todos', cargados.length, soloEspera === undefined, enlaceDelTablero({ espera: undefined }))}
                {ESPERAS_DEL_TABLERO.map(([e, etiqueta]) =>
                  segmento(
                    etiqueta,
                    porEspera(e),
                    soloEspera === e,
                    enlaceDelTablero({
                      espera: soloEspera === e ? undefined : e,
                    }),
                  ),
                )}
              </nav>
              <nav className="segmentos" aria-label="Para atender">
                {segmento('Plazo vencido', vencidos, soloVencidos, enlaceDelTablero({ vencido: !soloVencidos }), true)}
                {segmento(
                  'Sin responsable',
                  sinResponsable,
                  responsable === 'SIN_RESPONSABLE',
                  enlaceDelTablero({
                    responsable: responsable === 'SIN_RESPONSABLE' ? undefined : 'SIN_RESPONSABLE',
                  }),
                )}
              </nav>
            </div>
            <form className="buscador-tablero" method="get" action="/siniestros" role="search">
              {mios ? <input type="hidden" name="mios" value="1" /> : null}
              <label className="sr" htmlFor="q-tablero">
                Buscar en curso
              </label>
              <input id="q-tablero" name="q" type="search" defaultValue={busqueda} placeholder="Buscar cliente, siniestro o póliza" />
            </form>
          </div>
          {lista.length === 0 ? (
            <p className="estado">
              {busqueda !== ''
                ? `No hay siniestros en curso con «${busqueda}». Para buscar también los cerrados, usá el Historial.`
                : soloEspera !== undefined || soloVencidos || responsable !== undefined
                  ? 'Ninguno en curso con este filtro.'
                  : mios
                    ? 'No tenés siniestros en curso.'
                    : 'No hay siniestros en curso.'}
            </p>
          ) : (
            <div className="tablero-siniestros" role="region" aria-label="Siniestros en curso por etapa" tabIndex={0}>
              {columnas.map((etapa) => {
                const enEtapa = ordenDelTablero(
                  porEtapa.filter((s) => s.stage === etapa),
                  hoy,
                )
                return (
                  <section key={etapa} className={`tablero-siniestros__columna etapa-${etapa}`} aria-labelledby={`columna-${etapa}`}>
                    <h2 id={`columna-${etapa}`} className="tablero-siniestros__titulo">
                      {ETAPAS_DE_SINIESTRO[etapa]} <span className="tablero-siniestros__cuenta">{enEtapa.length}</span>
                    </h2>
                    {enEtapa.length === 0 ? <p className="meta tablero-siniestros__vacio">Ninguno</p> : <ul>{enEtapa.map(tarjeta)}</ul>}
                  </section>
                )
              })}
              {enJuicio.length === 0 ? null : (
                <section className="tablero-siniestros__columna etapa-JUICIO" aria-labelledby="columna-JUICIO">
                  <h2 id="columna-JUICIO" className="tablero-siniestros__titulo">
                    En juicio <span className="tablero-siniestros__cuenta">{enJuicio.length}</span>
                  </h2>
                  <ul>{enJuicio.map(tarjeta)}</ul>
                </section>
              )}
            </div>
          )}
        </>
      )}
      {enTabla || lista.length === 0 ? null : (
        <p className="meta">
          Cada columna muestra primero los de plazo vencido y después los que llevan más tiempo sin movimiento. La franja de color marca el
          plazo vencido (rojo), por vencer (ámbar) o muchos días quieto (gris). El historial guarda los cerrados.
          «En juicio» aparece sólo si hay alguno, con la fecha más próxima primero.
        </p>
      )}
    </main>
  )
}
