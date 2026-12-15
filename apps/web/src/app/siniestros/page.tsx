import type { ClaimStage, ClaimSummary } from '@del-campo/api'
import { CLAIM_STAGES, ETAPAS_DE_SINIESTRO, TIPOS_DE_SINIESTRO, integrantesDelEquipo, latestBatch, siniestros } from '@del-campo/api'
import Link from 'next/link'

import { Cabecera } from '@/app/_componentes/Cabecera'
import { Paginacion } from '@/app/_componentes/Paginacion'
import { Retrato } from '@/app/_componentes/Retrato'
import { fecha } from '@/lib/formato'
import { consultar, requireAdmitted } from '@/lib/sesion'

import { diasSinNovedades, esperaDe, ordenDelTablero, plazoDeLaCompania, senalDeTarjeta } from './senales'
import { TablaDeSiniestros } from './TablaDeSiniestros'

export const dynamic = 'force-dynamic'

const uno = (valor: string | string[] | undefined): string | undefined => (Array.isArray(valor) ? valor[0] : valor)

const POR_PAGINA = 100

const hoyEnMendoza = (): string => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Mendoza' })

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
        ...(enTabla ? { text: busqueda, limit: POR_PAGINA, offset: (pagina - 1) * POR_PAGINA } : {}),
        ...(enTabla && anio !== undefined ? { year: anio } : {}),
      }),
      integrantesDelEquipo(principal),
    ]),
  )
  const hoy = hoyEnMendoza()
  const porCorreo = new Map(integrantes.map((i) => [i.email, i]))
  const lista = resultado.claims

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
    const quieto = diasSinNovedades(s, hoy)
    const plazo = plazoDeLaCompania(s, hoy)
    const espera = esperaDe(s.status)
    const integrante = s.assignedEmail === null ? undefined : porCorreo.get(s.assignedEmail)
    return (
      <li key={s.id} className={senal.tipo === 'PLAZO_VENCIDO' ? 'tarjeta-siniestro tarjeta-siniestro--vencido' : 'tarjeta-siniestro'}>
        <Link href={`/siniestros/${s.id}`} className="tarjeta-siniestro__cliente">
          {s.partyName ?? 'Sin nombre'}
        </Link>
        <p className="tarjeta-siniestro__evento">
          {s.eventType === null ? 'Sin tipo' : TIPOS_DE_SINIESTRO[s.eventType]}
          {s.insurerName === null ? null : ` · ${s.insurerName}`}
        </p>
        <p className={`senal senal--${senal.tipo.toLowerCase()}`}>{senal.texto}</p>
        <div className="tarjeta-siniestro__pie">
          <span className="chips">
            {espera === 'COMPANIA' ? <span className="chip">Esperando a la compañía</span> : null}
            {espera === 'CLIENTE' ? <span className="chip">Esperando al cliente</span> : null}
            {plazo !== null && plazo.faltan >= 0 ? <span className="chip">Compañía hasta el {fecha(plazo.vence)}</span> : null}
            {quieto === null ? null : <span className="chip">Sin novedades hace {quieto} d</span>}
            {s.imported ? <span className="chip">De Zoho</span> : null}
          </span>
          {integrante === undefined ? (
            s.assignedEmail === null ? (
              <span className="meta">Sin responsable</span>
            ) : null
          ) : (
            <span title={integrante.name}>
              <Retrato usuario={integrante.userId} nombre={integrante.name} conFoto={integrante.hasPhoto} tamano={26} />
            </span>
          )}
        </div>
      </li>
    )
  }

  const columnas = lista.some((s) => s.stage === 'CIERRE') ? [...COLUMNAS, 'CIERRE' as const] : COLUMNAS
  const sinResponsable = lista.filter((s) => s.assignedEmail === null).length

  return (
    <main className="envoltorio envoltorio--ancho">
      <Cabecera lote={lote} email={principal.email} />

      <header className="encabezado">
        <div>
          <p className="antetitulo">Siniestros</p>
          <h1>Siniestros</h1>
          {enTabla ? null : (
            <p className="meta">
              {resultado.total === 1 ? '1 en curso' : `${String(resultado.total)} en curso`}
              {sinResponsable > 0 && !mios ? ` · ${String(sinResponsable)} sin responsable` : null}
              {resultado.total > lista.length ? ` · el tablero muestra los ${String(lista.length)} más recientes` : null}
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
        {pestana('En curso', !mios && !historial && !acotada && responsable === undefined, '/siniestros')}
        {pestana('Los míos', mios && !historial, '/siniestros?mios=1')}
        {pestana('Historial', historial, '/siniestros?historial=1')}
      </nav>

      {responsable === undefined || enTabla ? null : (
        <p className="meta">
          Mostrando los de {responsable === 'SIN_RESPONSABLE' ? 'nadie' : 'un integrante'}. <Link href="/siniestros">Ver todos</Link>
        </p>
      )}

      {enTabla ? (
        <>
          {acotada ? (
            <p className="meta">
              Siniestros {cliente === undefined ? 'de una póliza' : 'de un cliente'}, abiertos y cerrados.{' '}
              <Link href={cliente === undefined ? `/poliza/${poliza ?? ''}` : `/parte/${cliente}?seccion=siniestros`}>Volver a la ficha</Link>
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
      ) : lista.length === 0 ? (
        <p className="estado">{mios ? 'No tenés siniestros en curso.' : 'No hay siniestros en curso.'}</p>
      ) : (
        <div className="tablero-siniestros" role="region" aria-label="Siniestros en curso por etapa">
          {columnas.map((etapa) => {
            const enEtapa = ordenDelTablero(
              lista.filter((s) => s.stage === etapa),
              hoy,
            )
            return (
              <section key={etapa} className="tablero-siniestros__columna" aria-labelledby={`columna-${etapa}`}>
                <h2 id={`columna-${etapa}`} className="tablero-siniestros__titulo">
                  {ETAPAS_DE_SINIESTRO[etapa]} <span className="meta">{enEtapa.length}</span>
                </h2>
                {enEtapa.length === 0 ? <p className="meta tablero-siniestros__vacio">Ninguno</p> : <ul>{enEtapa.map(tarjeta)}</ul>}
              </section>
            )
          })}
        </div>
      )}
      {enTabla || lista.length === 0 ? null : (
        <p className="meta">
          Cada columna muestra primero los que tienen vencido el plazo de la compañía y después los que llevan más tiempo sin
          movimiento. El historial guarda los cerrados, también los que vinieron de Zoho.
        </p>
      )}
      {sinResponsable === 0 || enTabla ? null : (
        <p className="meta">
          <Link href="/siniestros?responsable=SIN_RESPONSABLE">Ver los {sinResponsable} sin responsable</Link>. Para tomar uno,
          abrilo y usá «Tomarlo yo».
        </p>
      )}
    </main>
  )
}
