import type { Opportunity } from '@del-campo/api'
import {
  COMMERCIAL_STAGES,
  COMMERCIAL_STAGE_LABELS,
  commercialStage,
  integrantesDelEquipo,
  latestBatch,
  lunesDe,
  oportunidades,
  proximoPasoComercial,
  revisionComercial,
  sinRespuesta,
} from '@del-campo/api'
import Link from 'next/link'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import { Cabecera } from '@/app/_componentes/Cabecera'
import { fechaDeHoy } from '@/lib/criterios'
import { consultar, requireAdmitted } from '@/lib/sesion'

import { anotarMejora, elegirParaRevisar } from './acciones'
import { FilaDeOportunidad, Responsable, Senales } from './FilaDeOportunidad'
import { activa, dias, enPausa, paraRevisar, urgencia } from './senales'

export const dynamic = 'force-dynamic'

const uno = (valor: string | string[] | undefined): string | undefined => (Array.isArray(valor) ? valor[0] : valor)

const VISTAS = [
  ['etapa', 'Por etapa'],
  ['fecha', 'Por fecha'],
  ['revision', 'Revisión semanal'],
  ['historial', 'Historial'],
] as const

const FILTROS: readonly (readonly [string, string, (o: Opportunity, hoy: string) => boolean])[] = [
  ['todas', 'Todas', () => true],
  ['hoy', 'Para hoy', (o, hoy) => dias(o, hoy) <= 0],
  ['semana', 'Esta semana', (o, hoy) => dias(o, hoy) < 7],
  ['sin-respuesta', 'Sin respuesta', (o) => sinRespuesta(o)],
]

const GRUPOS: readonly (readonly [string, (faltan: number) => boolean])[] = [
  ['Atrasadas', (n) => n < 0],
  ['Hoy', (n) => n === 0],
  ['Próximos 7 días', (n) => n > 0 && n < 8],
  ['Más adelante', (n) => n > 7],
]

const plano = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export default async function ComercialPage({ searchParams }: { readonly searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const principal = await requireAdmitted()
  const p = await searchParams
  const hoy = fechaDeHoy()
  const vista = VISTAS.find(([v]) => v === uno(p.vista))?.[0] ?? 'etapa'
  const filtro = FILTROS.find(([f]) => f === uno(p.filtro)) ?? FILTROS[0]
  const busqueda = (uno(p.q) ?? '').trim().slice(0, 80)
  const [lote, todas, equipo, revision] = await consultar(
    Promise.all([
      latestBatch(principal),
      oportunidades(principal),
      integrantesDelEquipo(principal),
      vista === 'revision' ? revisionComercial(principal, hoy) : null,
    ]),
  )
  const porUsuario = new Map(equipo.map((i) => [i.userId, i]))
  const quien = (o: Opportunity) => (o.assignedUserId === null ? undefined : porUsuario.get(o.assignedUserId))
  const activas = todas.filter((o) => activa(o, hoy)).sort((a, b) => a.nextContactOn.localeCompare(b.nextContactOn))
  const coincide = (o: Opportunity): boolean => plano(`${o.partyName} ${o.coverage}`).includes(plano(busqueda))
  const buscadas = activas.filter(coincide)
  const pausadas = todas.filter((o) => enPausa(o, hoy))
  const pausadasVistas = pausadas.filter(coincide)
  const filas = (lista: readonly Opportunity[]) => (
    <ul className="lista-gestiones">
      {lista.map((o) => (
        <FilaDeOportunidad key={o.id} o={o} hoy={hoy} responsable={quien(o)} />
      ))}
    </ul>
  )
  const enlace = (f: string): string => {
    const q = new URLSearchParams()
    if (f !== 'todas') q.set('filtro', f)
    if (busqueda !== '') q.set('q', busqueda)
    const texto = q.toString()
    return texto === '' ? '/comercial' : `/comercial?${texto}`
  }
  const buscador = (
    <form className="buscador-tablero" method="get" action="/comercial" role="search">
      {vista === 'etapa' ? null : <input type="hidden" name="vista" value={vista} />}
      {vista === 'etapa' && filtro !== undefined && filtro[0] !== 'todas' ? <input type="hidden" name="filtro" value={filtro[0]} /> : null}
      <label className="sr" htmlFor="q-comercial">
        Buscar
      </label>
      <input id="q-comercial" name="q" type="search" defaultValue={busqueda} placeholder="Buscar cliente o cobertura" />
    </form>
  )
  const enPausaAparte =
    pausadasVistas.length === 0 ? null : (
      <details className="tarjeta en-pausa" open={busqueda !== ''}>
        <summary>
          <strong>En pausa</strong> <span className="meta">{pausadasVistas.length} · vuelven solas en su fecha</span>
        </summary>
        {filas(pausadasVistas)}
      </details>
    )

  const porEtapa = () => {
    const lista = buscadas.filter((o) => filtro === undefined || filtro[2](o, hoy))
    return (
      <>
        <div className="barra-tablero">
          <nav className="segmentos" aria-label="Filtrar">
            {FILTROS.map(([f, etiqueta, pasa]) => (
              <Link key={f} href={enlace(f)} className={f === filtro?.[0] ? 'segmento segmento--activo' : 'segmento'} aria-current={f === filtro?.[0] ? 'true' : undefined}>
                {etiqueta} <span className="segmento__cuenta">{buscadas.filter((o) => pasa(o, hoy)).length}</span>
              </Link>
            ))}
          </nav>
          {buscador}
        </div>
        {lista.length === 0 ? (
          <p className="estado">
            {activas.length === 0 ? 'Todavía no hay oportunidades activas. Empezá con «Nueva oportunidad».' : 'Ninguna oportunidad con este filtro.'}
          </p>
        ) : (
          <div className="tablero-siniestros" role="region" aria-label="Oportunidades por etapa" tabIndex={0}>
            {COMMERCIAL_STAGES.map((etapa) => {
              const enEtapa = lista.filter((o) => commercialStage(o) === etapa)
              return (
                <section key={etapa} className={`tablero-siniestros__columna etapa-${etapa}`} aria-labelledby={`columna-${etapa}`}>
                  <h2 id={`columna-${etapa}`} className="tablero-siniestros__titulo">
                    {COMMERCIAL_STAGE_LABELS[etapa]} <span className="tablero-siniestros__cuenta">{enEtapa.length}</span>
                  </h2>
                  {enEtapa.length === 0 ? (
                    <p className="meta tablero-siniestros__vacio">Ninguna</p>
                  ) : (
                    <ul>
                      {enEtapa.map((o) => (
                        <li key={o.id} className="tarjeta-siniestro" data-urgencia={urgencia(o, hoy) ?? undefined}>
                          <div className="tarjeta-siniestro__cabeza">
                            <Link href={`/comercial/${o.id}`} className="tarjeta-siniestro__cliente">
                              {o.partyName}
                            </Link>
                            <Responsable quien={quien(o)} />
                          </div>
                          <p className="tarjeta-siniestro__evento">{o.coverage}</p>
                          <p className="senal tarjeta-comercial__paso">{proximoPasoComercial(o, hoy)}</p>
                          <span className="chips">
                            <Senales o={o} hoy={hoy} conEtapa={false} />
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )
            })}
          </div>
        )}
        {enPausaAparte}
      </>
    )
  }

  const porFecha = () => (
    <>
      <div className="barra-tablero">{buscador}</div>
      {buscadas.length === 0 ? <p className="estado">No hay oportunidades activas para mostrar.</p> : null}
      {GRUPOS.map(([titulo, entra]) => {
        const grupo = buscadas.filter((o) => entra(dias(o, hoy)))
        return grupo.length === 0 ? null : (
          <section key={titulo} className="grupo-comercial">
            <h2>
              {titulo} <span className="meta">{grupo.length}</span>
            </h2>
            {filas(grupo)}
          </section>
        )
      })}
      {enPausaAparte}
    </>
  )

  const semanal = () => {
    const elegidas = (revision?.ids ?? paraRevisar(activas, hoy)).map((id) => activas.find((o) => o.id === id)).filter((o) => o !== undefined)
    const vistas = elegidas.map((o) => o.id).join(',')
    const otras = activas.filter((o) => !elegidas.includes(o)).sort((a, b) => a.partyName.localeCompare(b.partyName, 'es'))
    const lunes = lunesDe(hoy)
    const avanzaron = todas.filter((o) => o.stageAdvancedAt !== null && o.stageAdvancedAt >= lunes).length
    const ganadas = todas.filter((o) => o.result === 'GANADA' && o.closedOn?.slice(0, 7) === hoy.slice(0, 7)).length
    const atrasadas = activas.filter((o) => dias(o, hoy) < 0).length
    return (
      <>
        <div className="barra-tablero">
          <p className="meta">
            {avanzaron} {avanzaron === 1 ? 'avanzó' : 'avanzaron'} esta semana · {ganadas} {ganadas === 1 ? 'ganada' : 'ganadas'} este mes · {atrasadas}{' '}
            {atrasadas === 1 ? 'atrasada' : 'atrasadas'}
          </p>
          {elegidas.length >= 5 || otras.length === 0 ? (
            <span className="meta">{elegidas.length} de 5</span>
          ) : (
            <form action={elegirParaRevisar} className="fila">
              <input type="hidden" name="vistas" value={vistas} />
              <select name="sumar" required aria-label="Oportunidad para sumar" defaultValue="">
                <option value="" disabled>
                  Sumar otra ({elegidas.length} de 5)
                </option>
                {otras.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.partyName} · {o.coverage}
                  </option>
                ))}
              </select>
              <BotonEnviar className="boton--secundario boton--chico">Sumar</BotonEnviar>
            </form>
          )}
        </div>
        {elegidas.length === 0 ? <p className="estado">Nada para revisar esta semana. Podés sumar hasta cinco oportunidades.</p> : null}
        <ul className="revision">
          {elegidas.map((o) => (
            <li key={o.id} className="tarjeta revision__fila">
              <div>
                <Link href={`/comercial/${o.id}`}>
                  <strong>{o.partyName}</strong>
                </Link>
                <p className="meta">{o.coverage}</p>
                <p className="chips">
                  <Senales o={o} hoy={hoy} />
                </p>
              </div>
              <p>
                <span className="meta">Qué pasó</span>
                {o.lastNote ?? 'Sin contactos todavía'}
              </p>
              <p>
                <span className="meta">Qué quiere lograr</span>
                {o.goal ?? '—'}
              </p>
              <p>
                <span className="meta">Próximo paso</span>
                {proximoPasoComercial(o, hoy)}
              </p>
              <form action={elegirParaRevisar}>
                <input type="hidden" name="vistas" value={vistas} />
                <input type="hidden" name="sacar" value={o.id} />
                <BotonEnviar className="boton-texto" aria-label={`Sacar ${o.partyName} de la revisión`}>
                  Sacar
                </BotonEnviar>
              </form>
            </li>
          ))}
        </ul>
        <form action={anotarMejora} className="tarjeta mejora">
          <label htmlFor="mejora">Una cosa para mejorar esta semana</label>
          <div className="fila">
            <input
              key={revision?.improvement}
              id="mejora"
              name="mejora"
              maxLength={300}
              defaultValue={revision?.improvement}
              placeholder="Por ejemplo: cómo retomar una cotización sin respuesta"
            />
            <BotonEnviar className="boton--secundario boton--chico">Guardar</BotonEnviar>
          </div>
        </form>
      </>
    )
  }

  const historial = () => {
    const cerradas = todas.filter((o) => o.closedOn !== null && coincide(o))
    return (
      <>
        <div className="barra-tablero">{buscador}</div>
        {cerradas.length === 0 ? <p className="estado">No hay oportunidades cerradas para mostrar.</p> : filas(cerradas)}
      </>
    )
  }

  return (
    <main className="envoltorio envoltorio--ancho siniestros comercial">
      <Cabecera lote={lote} email={principal.email} />
      <header className="encabezado">
        <div>
          <p className="antetitulo">Comercial</p>
          <h1>Gestión comercial</h1>
          <p className="meta">
            {activas.filter((o) => dias(o, hoy) <= 0).length} para contactar hoy · {activas.length} {activas.length === 1 ? 'activa' : 'activas'} ·{' '}
            {pausadas.length} en pausa
          </p>
        </div>
        <Link className="boton" href="/comercial/nueva">
          Nueva oportunidad
        </Link>
      </header>
      <nav className="pestanas" aria-label="Vistas">
        {VISTAS.map(([v, etiqueta]) => (
          <Link key={v} href={v === 'etapa' ? '/comercial' : `/comercial?vista=${v}`} aria-current={v === vista ? 'page' : undefined}>
            {etiqueta}
          </Link>
        ))}
      </nav>
      {vista === 'etapa' ? porEtapa() : vista === 'fecha' ? porFecha() : vista === 'revision' ? semanal() : historial()}
    </main>
  )
}
