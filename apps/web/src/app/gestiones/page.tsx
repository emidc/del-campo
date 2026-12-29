import type { ServiceCaseSummary } from '@del-campo/api'
import { esUuid, gestiones, integrantesDelEquipo, latestBatch, todayInMendoza } from '@del-campo/api'
import Link from 'next/link'

import { Cabecera } from '@/app/_componentes/Cabecera'
import { Desplegable, type OpcionDesplegable } from '@/app/_componentes/Desplegable'
import { etiquetasDeIntegrantes } from '@/app/_componentes/Retrato'
import { consultar, requireAdmitted } from '@/lib/sesion'

import type { Espera } from '../siniestros/senales'
import { esperaDe } from '../siniestros/senales'
import { FilaDeGestion } from './FilaDeGestion'
import { DIAS_POR_VENCER, DIAS_QUIETA, coincide, ordenDeGestiones, vencimientoDe } from './senales'

export const dynamic = 'force-dynamic'

const uno = (valor: string | string[] | undefined): string | undefined => (Array.isArray(valor) ? valor[0] : valor)

/** Los segmentos de quién tiene que mover, con las palabras de Siniestros. */
const ESPERAS_DE_LA_LISTA: readonly (readonly [Espera, string])[] = [
  ['NOS_TOCA', 'Nos toca'],
  ['COMPANIA', 'Esperando a la compañía'],
  ['CLIENTE', 'Esperando al cliente'],
]

const esEspera = (valor: string | undefined): valor is Espera => ESPERAS_DE_LA_LISTA.some(([e]) => e === valor)

/** La lista trae hasta 500; si llega al tope, se avisa. */
const TOPE = 500

export default async function GestionesPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const principal = await requireAdmitted()
  const p = await searchParams
  const parte = uno(p.parte)
  const poliza = uno(p.poliza)
  // Desde la ficha de un cliente o de una póliza se ven también las cerradas: es su historia.
  const acotada = parte !== undefined || poliza !== undefined
  const historial = !acotada && uno(p.historial) === '1'
  const mias = !acotada && !historial && uno(p.mias) === '1'
  const enCurso = !acotada && !historial
  const pedido = uno(p.responsable)
  const responsable = enCurso && !mias && (pedido === 'SIN_RESPONSABLE' || (pedido !== undefined && esUuid(pedido))) ? pedido : undefined
  const busqueda = (uno(p.q) ?? '').trim().slice(0, 100)
  const esperaPedida = uno(p.espera)
  const soloEspera = enCurso && esEspera(esperaPedida) ? esperaPedida : undefined
  const soloVencidas = enCurso && uno(p.vencidas) === '1'

  const [lote, lista, integrantes] = await consultar(
    Promise.all([
      latestBatch(principal),
      gestiones(principal, {
        excludeClaims: true,
        excludeCommercial: true,
        onlyMine: mias,
        ...(historial ? { onlyClosed: true } : {}),
        ...(acotada ? { includeClosed: true } : {}),
        ...(parte === undefined ? {} : { partyId: parte }),
        ...(poliza === undefined ? {} : { policyId: poliza }),
        ...(responsable === undefined ? {} : { assignedUserId: responsable }),
      }),
      integrantesDelEquipo(principal),
    ]),
  )
  // El día en Argentina: después de las 21 h, en UTC ya es mañana.
  const hoy = todayInMendoza()
  // La lista trae el correo del responsable; la foto y el nombre salen del perfil de Equipo.
  const porCorreo = new Map(integrantes.map((i) => [i.email, i]))
  const etiquetas = etiquetasDeIntegrantes(integrantes)

  // Los contadores cuentan lo buscado; los segmentos filtran después, sobre la misma lista.
  const encontradas = lista.filter((g) => coincide(g, busqueda))
  // Las cauciones vigentes no se mueven hasta cerca de la baja: van aparte.
  const cargados = enCurso ? encontradas.filter((g) => !g.inForce) : encontradas
  const vigentes = enCurso && soloEspera === undefined && !soloVencidas ? encontradas.filter((g) => g.inForce) : []
  const vencida = (g: ServiceCaseSummary): boolean => vencimientoDe(g, hoy)?.tipo === 'VENCIDA'
  const visibles = enCurso
    ? ordenDeGestiones(
        cargados.filter((g) => (soloEspera === undefined || esperaDe(g.status) === soloEspera) && (!soloVencidas || vencida(g))),
      )
    : cargados
  const abiertasAcotadas = acotada ? ordenDeGestiones(cargados.filter((g) => g.status !== 'CERRADA')) : []
  const cerradasAcotadas = acotada ? cargados.filter((g) => g.status === 'CERRADA') : []

  const enlace = (cambios: { espera?: Espera | undefined; vencidas?: boolean; responsable?: string | undefined }): string => {
    const q = new URLSearchParams()
    if (mias) q.set('mias', '1')
    const quien = 'responsable' in cambios ? cambios.responsable : responsable
    if (quien !== undefined) q.set('responsable', quien)
    if (busqueda !== '') q.set('q', busqueda)
    const espera = 'espera' in cambios ? cambios.espera : soloEspera
    if (espera !== undefined) q.set('espera', espera)
    if ('vencidas' in cambios ? cambios.vencidas : soloVencidas) q.set('vencidas', '1')
    const texto = q.toString()
    return texto === '' ? '/gestiones' : `/gestiones?${texto}`
  }

  const pestana = (etiqueta: string, activo: boolean, href: string) => (
    <Link href={href} aria-current={activo ? 'page' : undefined}>
      {etiqueta}
    </Link>
  )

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

  const opcionesDeResponsable: OpcionDesplegable[] = [
    { valor: 'SIN_RESPONSABLE', etiqueta: 'Sin responsable' },
    ...integrantes.map((i) => ({
      valor: i.userId,
      etiqueta: etiquetas.get(i) ?? i.name,
      retrato: { usuario: i.userId, conFoto: i.hasPhoto },
    })),
  ]

  const fila = (g: ServiceCaseSummary, conCliente = true) => (
    <FilaDeGestion
      key={g.id}
      g={g}
      hoy={hoy}
      responsable={g.assignedEmail === null ? undefined : porCorreo.get(g.assignedEmail)}
      conCliente={conCliente}
    />
  )

  const nuevaHref = parte !== undefined ? `/gestiones/nueva?parte=${parte}` : poliza !== undefined ? `/gestiones/nueva?poliza=${poliza}` : '/gestiones/nueva'
  const resumen = historial
    ? `${cargados.length === 1 ? '1 cerrada' : `${String(cargados.length)} cerradas`}${busqueda === '' ? '' : ` con «${busqueda}»`}`
    : acotada
      ? `${String(abiertasAcotadas.length)} en curso y ${String(cerradasAcotadas.length)} cerradas`
      : `${cargados.length === 1 ? '1 en curso' : `${String(cargados.length)} en curso`}${busqueda === '' ? '' : ` con «${busqueda}»`}`

  return (
    <main className="envoltorio envoltorio--ancho gestiones">
      <Cabecera lote={lote} email={principal.email} />

      <header className="encabezado">
        <div>
          <p className="antetitulo">Gestiones</p>
          <h1>Gestiones</h1>
          <p className="meta">{resumen}</p>
        </div>
        <div className="fila">
          <Link className="boton" href={nuevaHref}>
            Nueva gestión
          </Link>
        </div>
      </header>

      {acotada ? (
        <p className="meta">
          Gestiones {parte === undefined ? 'de una póliza' : 'de un cliente'}, abiertas y cerradas.{' '}
          <Link href={parte === undefined ? `/poliza/${poliza ?? ''}` : `/parte/${parte}?seccion=gestiones`}>Volver a la ficha</Link> ·{' '}
          <Link href="/gestiones">Todas las gestiones</Link>
        </p>
      ) : (
        <nav className="pestanas" aria-label="Gestiones">
          {pestana('En curso', enCurso && !mias, '/gestiones')}
          {pestana('Las mías', mias, '/gestiones?mias=1')}
          {pestana('Historial', historial, '/gestiones?historial=1')}
        </nav>
      )}

      {enCurso ? (
        <div className="barra-tablero">
          <div className="barra-siniestro__grupo">
            <nav className="segmentos" aria-label="Quién tiene que mover">
              {segmento('Todas', cargados.length, soloEspera === undefined, enlace({ espera: undefined }))}
              {ESPERAS_DE_LA_LISTA.map(([e, etiqueta]) =>
                segmento(
                  etiqueta,
                  cargados.filter((g) => esperaDe(g.status) === e).length,
                  soloEspera === e,
                  enlace({ espera: soloEspera === e ? undefined : e }),
                ),
              )}
            </nav>
            <nav className="segmentos" aria-label="Para atender">
              {segmento('Vencidas', cargados.filter(vencida).length, soloVencidas, enlace({ vencidas: !soloVencidas }), true)}
              {mias
                ? null
                : segmento(
                    'Sin responsable',
                    cargados.filter((g) => g.assignedEmail === null).length,
                    responsable === 'SIN_RESPONSABLE',
                    enlace({ responsable: responsable === 'SIN_RESPONSABLE' ? undefined : 'SIN_RESPONSABLE' }),
                  )}
            </nav>
          </div>
          <form className="buscador-tablero" method="get" action="/gestiones" role="search">
            {mias ? <input type="hidden" name="mias" value="1" /> : null}
            {soloEspera === undefined ? null : <input type="hidden" name="espera" value={soloEspera} />}
            {soloVencidas ? <input type="hidden" name="vencidas" value="1" /> : null}
            {mias ? null : (
              <Desplegable
                name="responsable"
                etiqueta="Responsable"
                prefijo="Responsable"
                vacio="Todos"
                valor={responsable ?? ''}
                opciones={opcionesDeResponsable}
                enviarAlElegir
                variante="pastilla"
                alDerecha
              />
            )}
            <label className="sr" htmlFor="q-gestiones">
              Buscar gestiones
            </label>
            <input id="q-gestiones" name="q" type="search" defaultValue={busqueda} placeholder="Buscar gestión, cliente o póliza" />
          </form>
        </div>
      ) : historial ? (
        <div className="barra-tablero">
          <form className="buscador-tablero" method="get" action="/gestiones" role="search">
            <input type="hidden" name="historial" value="1" />
            <label className="sr" htmlFor="q-historial">
              Buscar en el historial
            </label>
            <input id="q-historial" name="q" type="search" defaultValue={busqueda} placeholder="Buscar gestión, cliente o póliza" />
          </form>
        </div>
      ) : null}

      {acotada ? (
        <>
          {abiertasAcotadas.length === 0 ? (
            <p className="estado">No hay gestiones en curso.</p>
          ) : (
            <ul className="lista-gestiones">{abiertasAcotadas.map((g) => fila(g))}</ul>
          )}
          {cerradasAcotadas.length === 0 ? null : (
            <details className="gestiones-cerradas">
              <summary>Cerradas ({cerradasAcotadas.length})</summary>
              <ul className="lista-gestiones">{cerradasAcotadas.map((g) => fila(g))}</ul>
            </details>
          )}
        </>
      ) : visibles.length === 0 ? (
        <p className="estado">
          {busqueda !== ''
            ? `No hay gestiones ${historial ? 'cerradas' : 'en curso'} con «${busqueda}».`
            : historial
              ? 'Todavía no hay gestiones cerradas.'
              : soloEspera !== undefined || soloVencidas || responsable !== undefined
                ? 'Ninguna en curso con este filtro.'
                : mias
                  ? 'No tenés gestiones en curso.'
                  : 'No hay gestiones en curso.'}
        </p>
      ) : (
        <ul className="lista-gestiones" aria-label={historial ? 'Gestiones cerradas' : 'Gestiones en curso'}>
          {visibles.map((g) => fila(g))}
        </ul>
      )}

      {vigentes.length === 0 ? null : (
        <details className="gestiones-cerradas" open={busqueda !== ''}>
          <summary>Cauciones vigentes ({vigentes.length})</summary>
          <p className="meta">Vuelven solas a la lista 30 días antes de que termine la obligación, para pedir la baja.</p>
          <ul className="lista-gestiones">{vigentes.map((g) => fila(g))}</ul>
        </details>
      )}

      {historial && lista.length >= TOPE ? <p className="meta">Se muestran las últimas {TOPE} cerradas.</p> : null}
      {enCurso && visibles.length > 0 ? (
        <p className="meta leyenda-gestiones">
          Primero las vencidas, después por fecha de vencimiento; las que no tienen fecha, al final. La franja marca lo vencido (rojo), lo que
          vence en los próximos {DIAS_POR_VENCER} días (ámbar) y lo que lleva {DIAS_QUIETA} días o más sin movimiento (gris). Los siniestros
          están en <Link href="/siniestros">Siniestros</Link>.
        </p>
      ) : null}
    </main>
  )
}
