import type { RiskItem, RiskList } from '@del-campo/api'
import { COLUMNAS_DEL_PORTAL, RISK_LIST_COLUMNS, panelDeEmpresa, todayInMendoza } from '@del-campo/api'
import type { Metadata } from 'next'
import Link from 'next/link'

import { IconoCruz } from '@/app/_componentes/Iconos'
import { IconoCatastrofico, MarcaDeBanda } from '@/app/parte/[id]/MapaDeRiesgos'
import type { Banda } from '@/app/parte/[id]/riesgos'
import { BANDAS_CON_SIN_VALORAR, NOMBRE_DE_BANDA, banda, esBanda, esCatastrofico, estaAbierta, estaVencida, resumirRiesgos } from '@/app/parte/[id]/riesgos'
import { CerrarConEscape } from '@/app/tareas/CerrarConEscape'
import { fecha, instante } from '@/lib/formato'
import { consultar, requireCliente } from '@/lib/sesion'

import { Comentar } from './Comentar'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: 'Portal de riesgos · Del Campo' }

type ListaDelPortal = keyof typeof COLUMNAS_DEL_PORTAL
type Vista = 'resumen' | 'riesgos' | 'plan' | 'transferencia'

const VISTAS: readonly { readonly vista: Vista; readonly nombre: string; readonly lista?: ListaDelPortal }[] = [
  { vista: 'resumen', nombre: 'Resumen' },
  { vista: 'riesgos', nombre: 'Riesgos', lista: 'RIESGO' },
  { vista: 'plan', nombre: 'Plan de acción', lista: 'ACCION' },
  { vista: 'transferencia', nombre: 'Seguros', lista: 'TRANSFERENCIA' },
]

const VISTA_DE_LISTA: Readonly<Record<ListaDelPortal, Vista>> = { RIESGO: 'riesgos', ACCION: 'plan', TRANSFERENCIA: 'transferencia' }

const uno = (valor: string | string[] | undefined): string | undefined => (Array.isArray(valor) ? valor[0] : valor)

const direccion = (vista: Vista, extra: { readonly banda?: Banda | null; readonly item?: string } = {}): string => {
  const p = new URLSearchParams()
  if (vista !== 'resumen') p.set('vista', vista)
  if (extra.banda) p.set('banda', extra.banda)
  if (extra.item !== undefined) p.set('item', extra.item)
  const q = p.toString()
  return q === '' ? '/portal' : `/portal?${q}`
}

const etiqueta = (lista: RiskList, clave: string): string => RISK_LIST_COLUMNS[lista].find((c) => c.key === clave)?.label ?? clave

const tituloDe = (i: RiskItem): string => i.fields.riesgo ?? i.fields.accion ?? i.fields.cobertura ?? i.fields.poliza ?? ''

/** El portal de la empresa: su panel de riesgos, para leer y comentar con el equipo de Del Campo. */
export default async function PortalPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const principal = await requireCliente()
  const params = await searchParams
  const panel = await consultar(panelDeEmpresa(principal))
  const pedida = uno(params.vista)
  const vista: Vista = VISTAS.some((v) => v.vista === pedida) ? (pedida as Vista) : 'resumen'
  const filtro = uno(params.banda)
  const bandaElegida = esBanda(filtro) ? filtro : null
  const hoy = todayInMendoza()

  return (
    <>
      <header className="superior superior--portal">
        <span className="logo">
          <span className="logo__d">D</span>
          <span className="logo__texto">
            <b>DEL CAMPO</b>
            <span>Portal de riesgos</span>
          </span>
        </span>
        <div className="superior__sesion">
          <span className="meta">{principal.email}</span>
          <a className="boton boton--secundario boton--chico" href="/api/auth/logout">
            Salir
          </a>
        </div>
      </header>
      <main className="envoltorio envoltorio--portal">
        {panel === null ? (
          <>
            <h1>Portal de riesgos</h1>
            <p className="estado">Tu usuario todavía no tiene una empresa asociada. Escribile a tu contacto en Del Campo.</p>
          </>
        ) : (
          <Panel items={panel.items} empresa={panel.empresa.name ?? 'Tu empresa'} vista={vista} bandaElegida={bandaElegida} itemId={uno(params.item)} hoy={hoy} />
        )}
      </main>
    </>
  )
}

function Panel({
  items,
  empresa,
  vista,
  bandaElegida,
  itemId,
  hoy,
}: {
  readonly items: readonly RiskItem[]
  readonly empresa: string
  readonly vista: Vista
  readonly bandaElegida: Banda | null
  readonly itemId: string | undefined
  readonly hoy: string
}) {
  const de = (lista: ListaDelPortal) => items.filter((i) => i.list === lista)
  const abierto = items.find((i) => i.id === itemId)
  const actual = VISTAS.find((v) => v.vista === vista)
  return (
    <div className={abierto === undefined ? undefined : 'con-panel'}>
      <p className="antetitulo">Panel de riesgos</p>
      <h1>{empresa}</h1>
      <p className="meta">
        Lo que Del Campo relevó y valoró de tu empresa, qué hacer con cada riesgo y qué cubren tus seguros. Tocá cualquier ítem
        para ver el detalle y comentarlo con el equipo.
      </p>
      <nav className="vistas" aria-label="Secciones del panel">
        {VISTAS.map((v) => (
          <Link key={v.vista} href={direccion(v.vista)} aria-current={v.vista === vista ? 'page' : undefined} scroll={false}>
            {v.nombre}
            {v.lista === undefined ? null : <span className="meta"> {de(v.lista).length}</span>}
          </Link>
        ))}
      </nav>
      {vista === 'resumen' ? <Resumen items={items} hoy={hoy} /> : null}
      {actual?.lista === undefined ? null : (
        <Lista lista={actual.lista} items={de(actual.lista)} vista={vista} bandaElegida={bandaElegida} itemId={itemId} hoy={hoy} />
      )}
      {abierto === undefined ? null : (
        <Detalle item={abierto} cerrar={direccion(vista, { banda: bandaElegida })} />
      )}
    </div>
  )
}

function Resumen({ items, hoy }: { readonly items: readonly RiskItem[]; readonly hoy: string }) {
  const r = resumirRiesgos(items, hoy)
  const riesgos = items.filter((i) => i.list === 'RIESGO')
  if (riesgos.length === 0)
    return <p className="estado">Todavía no hay riesgos publicados para tu empresa. Cuando el equipo de Del Campo los cargue, los vas a ver acá.</p>
  const prioritarios = riesgos.filter((i) => ['critico', 'alto'].includes(banda(i.score))).slice(0, 6)
  const acciones = items
    .filter((i) => i.list === 'ACCION' && estaAbierta(i.fields))
    .sort((a, b) => (a.fields.fecha_objetivo ?? '9999').localeCompare(b.fields.fecha_objetivo ?? '9999'))
    .slice(0, 6)
  const brechas = items.filter((i) => i.list === 'TRANSFERENCIA' && i.fields.brecha === 'GAP comprobado')
  return (
    <>
      <div className="indicadores indicadores--bandas">
        {BANDAS_CON_SIN_VALORAR.map((b) => (
          <Link key={b} className={`indicador indicador--banda indicador--${b}`} href={direccion('riesgos', { banda: b })} scroll={false}>
            <span className="indicador__valor">{r.porBanda[b]}</span>
            <span className="indicador__titulo">{NOMBRE_DE_BANDA[b]}</span>
          </Link>
        ))}
      </div>
      <p className="meta">
        {r.catastroficos === 0 ? (
          'Ningún riesgo con consecuencia catastrófica.'
        ) : (
          <>
            <IconoCatastrofico /> {r.catastroficos} {r.catastroficos === 1 ? 'riesgo' : 'riesgos'} con consecuencia catastrófica (impacto 5).
          </>
        )}{' '}
        {brechas.length === 0 ? null : `${String(brechas.length)} ${brechas.length === 1 ? 'riesgo sin cobertura suficiente' : 'riesgos sin cobertura suficiente'}.`}
      </p>
      <div className="grid-2 grid-2--par">
        <section>
          <h3>Riesgos a atender primero</h3>
          {prioritarios.length === 0 ? (
            <p className="meta">No hay riesgos críticos ni altos.</p>
          ) : (
            <ul className="lista lista--riesgos">
              {prioritarios.map((i) => (
                <li key={i.id}>
                  <Link href={direccion('riesgos', { item: i.id })} scroll={false}>
                    {i.code}
                  </Link>{' '}
                  {i.fields.riesgo ?? ''}
                  <p className="meta">
                    <MarcaDeBanda b={banda(i.score)} />
                    {esCatastrofico(i.fields) ? <IconoCatastrofico /> : null} · {i.fields.tratamiento ?? 'Sin decidir'}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section>
          <h3>Próximas acciones</h3>
          {acciones.length === 0 ? (
            <p className="meta">No hay acciones pendientes.</p>
          ) : (
            <ul className="lista">
              {acciones.map((i) => (
                <li key={i.id}>
                  <Link href={direccion('plan', { item: i.id })} scroll={false}>
                    {i.code}
                  </Link>{' '}
                  {i.fields.accion ?? ''}
                  <p className="meta">
                    {i.fields.a_cargo_de ?? 'Sin asignar'} · {i.fields.estado ?? 'Pendiente'}
                    {i.fields.fecha_objetivo === undefined ? '' : ` · ${fecha(i.fields.fecha_objetivo)}`}
                    {estaVencida(i.fields, hoy) ? (
                      <>
                        {' '}
                        <span className="etiqueta-atrasada">Vencida</span>
                      </>
                    ) : null}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  )
}

/** Las columnas de la tabla de cada lista: las que alcanzan para reconocer el ítem. */
const COLUMNAS_DE_TABLA: Readonly<Record<ListaDelPortal, readonly string[]>> = {
  RIESGO: ['sector', 'riesgo', 'tratamiento'],
  ACCION: ['accion', 'a_cargo_de', 'prioridad', 'fecha_objetivo', 'estado'],
  TRANSFERENCIA: ['cobertura', 'poliza', 'limite', 'estado'],
}

function Lista({
  lista,
  items,
  vista,
  bandaElegida,
  itemId,
  hoy,
}: {
  readonly lista: ListaDelPortal
  readonly items: readonly RiskItem[]
  readonly vista: Vista
  readonly bandaElegida: Banda | null
  readonly itemId: string | undefined
  readonly hoy: string
}) {
  const visibles = lista === 'RIESGO' && bandaElegida !== null ? items.filter((i) => banda(i.score) === bandaElegida) : items
  const columnas = COLUMNAS_DE_TABLA[lista]
  return (
    <section>
      {lista === 'RIESGO' && bandaElegida !== null ? (
        <p className="meta">
          Riesgos en banda {NOMBRE_DE_BANDA[bandaElegida].toLowerCase()} ·{' '}
          <Link href={direccion('riesgos')} scroll={false}>
            Ver todos
          </Link>
        </p>
      ) : null}
      {visibles.length === 0 ? (
        <p className="estado">Todavía no hay nada cargado en esta sección.</p>
      ) : (
        <div className="desborde">
          <table className="tabla-renovaciones">
            <thead>
              <tr>
                <th>Código</th>
                {lista === 'RIESGO' ? <th>Banda</th> : null}
                {columnas.map((c) => (
                  <th key={c}>{etiqueta(lista, c)}</th>
                ))}
                <th>Comentarios</th>
              </tr>
            </thead>
            <tbody>
              {visibles.map((i) => (
                <tr key={i.id} aria-current={i.id === itemId ? 'true' : undefined}>
                  <td>
                    <Link href={direccion(vista, { banda: bandaElegida, item: i.id })} scroll={false}>
                      {i.code}
                    </Link>
                  </td>
                  {lista === 'RIESGO' ? (
                    <td className="celda-banda">
                      <MarcaDeBanda b={banda(i.score)} />
                      {esCatastrofico(i.fields) ? <IconoCatastrofico /> : null}
                    </td>
                  ) : null}
                  {columnas.map((c) => (
                    <td key={c} className={c === 'fecha_objetivo' && estaVencida(i.fields, hoy) ? 'pendiente' : undefined}>
                      {c === 'fecha_objetivo' ? fecha(i.fields[c]) : (i.fields[c] ?? '—')}
                    </td>
                  ))}
                  <td>{i.comments.length === 0 ? <span className="meta">—</span> : i.comments.length}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function Detalle({ item, cerrar }: { readonly item: RiskItem; readonly cerrar: string }) {
  const lista = item.list as ListaDelPortal
  const claves = COLUMNAS_DEL_PORTAL[lista].filter((k) => (item.fields[k] ?? '') !== '')
  const nombreDeLista = VISTAS.find((v) => v.vista === VISTA_DE_LISTA[lista])?.nombre ?? ''
  return (
    <aside className="panel-tarea panel-riesgo" id="item" aria-label={`${nombreDeLista}: ${item.code}`}>
      <CerrarConEscape href={cerrar} />
      <header className="panel-tarea__cabecera">
        <div>
          <p className="antetitulo">{nombreDeLista}</p>
          <h1>
            {item.code}
            {tituloDe(item) === '' ? '' : ` · ${tituloDe(item)}`}
          </h1>
          {item.list === 'RIESGO' ? (
            <p className="meta">
              <MarcaDeBanda b={banda(item.score)} />
              {esCatastrofico(item.fields) ? <IconoCatastrofico /> : null}
            </p>
          ) : null}
        </div>
        <Link href={cerrar} scroll={false} className="boton-icono" aria-label="Cerrar panel" title="Cerrar (Esc)">
          <IconoCruz />
        </Link>
      </header>
      <div className="panel-tarea__cuerpo">
        <dl className="kv kv--panel">
          {item.list === 'RIESGO' && item.score !== null ? (
            <>
              <dt>Puntaje (probabilidad × impacto × vulnerabilidad)</dt>
              <dd>
                <strong>{item.score}</strong> de 125
              </dd>
            </>
          ) : null}
          {claves.map((k) => (
            <div key={k} style={{ display: 'contents' }}>
              <dt>{etiqueta(item.list, k)}</dt>
              <dd className="texto-largo">{k === 'fecha_objetivo' ? fecha(item.fields[k]) : item.fields[k]}</dd>
            </div>
          ))}
        </dl>
        <h4>Comentarios</h4>
        {item.comments.length === 0 ? (
          <p className="meta">Todavía no hay comentarios. Si algo no coincide con tu realidad o tenés una duda, escribila acá.</p>
        ) : (
          <ul className="lista">
            {item.comments.map((m) => (
              <li key={m.id}>
                <p className="texto-largo">{m.body}</p>
                <p className="meta">
                  {m.fromClient ? (m.authorName ?? 'Tu empresa') : `${m.authorName ?? 'Equipo'} · Del Campo`} · {instante(new Date(m.createdAt))}
                </p>
              </li>
            ))}
          </ul>
        )}
        <Comentar item={item.id} />
      </div>
    </aside>
  )
}
