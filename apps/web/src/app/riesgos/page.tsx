import { carteraDeRiesgos, latestBatch, todayInMendoza } from '@del-campo/api'
import Link from 'next/link'

import { Cabecera } from '@/app/_componentes/Cabecera'
import { IconoCatastrofico, MarcaDeBanda } from '@/app/parte/[id]/MapaDeRiesgos'
import { BANDAS_CON_SIN_VALORAR, NOMBRE_DE_BANDA } from '@/app/parte/[id]/riesgos'
import { fecha } from '@/lib/formato'
import { consultar, requireAdmitted } from '@/lib/sesion'

import { accionesConFecha, filtrarPorBanda, leerBanda, resumirCartera, totalPorBanda } from './cartera'

export const dynamic = 'force-dynamic'

const ficha = (partyId: string, lista = 'resumen', item?: string) =>
  `/parte/${partyId}?seccion=riesgos&lista=${lista}${item === undefined ? '' : `&item=${item}`}`

/** Un número que llama la atención sólo si no es cero. */
function Cuenta({ valor, alerta = false }: { readonly valor: number; readonly alerta?: boolean }) {
  if (valor === 0) return <span className="meta">0</span>
  return <span className={alerta ? 'pendiente' : undefined}>{valor}</span>
}

/** La cartera de riesgos: qué empresas están más expuestas y qué acciones vencen. Sólo el equipo. */
export default async function RiesgosPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const principal = await requireAdmitted()
  const hoy = todayInMendoza()
  const filtro = leerBanda((await searchParams).banda)
  const [lote, items] = await consultar(Promise.all([latestBatch(principal), carteraDeRiesgos(principal)]))
  const empresas = resumirCartera(items, hoy)
  const total = totalPorBanda(empresas)
  const lista = filtrarPorBanda(empresas, filtro)
  const acciones = accionesConFecha(items, hoy)
  const catastroficos = empresas.reduce((s, e) => s + e.resumen.catastroficos, 0)
  const brechas = empresas.reduce((s, e) => s + e.brechas, 0)
  const consultas = empresas.reduce((s, e) => s + e.consultas, 0)

  return (
    <main className="envoltorio">
      <Cabecera lote={lote} email={principal.email} />

      <p className="antetitulo">Riesgos</p>
      <h1>Riesgos de la cartera</h1>

      {empresas.length === 0 ? (
        <p className="estado">
          Todavía no hay riesgos cargados. Se cargan desde la sección Riesgos de la ficha de cada empresa.
        </p>
      ) : (
        <>
          <nav className="indicadores indicadores--bandas" aria-label="Filtrar empresas por banda">
            {BANDAS_CON_SIN_VALORAR.map((b) => {
              const activa = filtro === b
              const { riesgos, empresas: enEmpresas } = total[b]
              const contenido = (
                <>
                  <span className="indicador__valor">{riesgos}</span>
                  <span className="indicador__titulo">{NOMBRE_DE_BANDA[b]}</span>
                  <span className="meta">{enEmpresas === 1 ? 'en 1 empresa' : `en ${String(enEmpresas)} empresas`}</span>
                </>
              )
              const clase = `indicador indicador--banda indicador--${b}${activa ? ' indicador--activo' : ''}`
              return riesgos === 0 ? (
                <span key={b} className={`${clase} indicador--vacio`}>
                  {contenido}
                </span>
              ) : (
                <Link key={b} className={clase} href={activa ? '/riesgos' : `/riesgos?banda=${b}`} aria-current={activa ? 'true' : undefined} scroll={false}>
                  {contenido}
                </Link>
              )
            })}
          </nav>
          <p className="meta">
            {empresas.length} {empresas.length === 1 ? 'empresa' : 'empresas'} con listas de riesgos.{' '}
            {catastroficos > 0 ? (
              <>
                <IconoCatastrofico /> {catastroficos} {catastroficos === 1 ? 'riesgo' : 'riesgos'} con consecuencia catastrófica (impacto 5).
              </>
            ) : (
              'Ningún riesgo con impacto 5.'
            )}{' '}
            {brechas === 0 ? 'Ninguna brecha de cobertura comprobada.' : `${String(brechas)} ${brechas === 1 ? 'brecha de cobertura comprobada' : 'brechas de cobertura comprobadas'}.`}
            {consultas === 0 ? null : (
              <>
                {' '}
                <span className="pendiente">
                  {consultas} {consultas === 1 ? 'comentario de una empresa sin responder' : 'comentarios de empresas sin responder'}.
                </span>
              </>
            )}
          </p>

          <section className="cartera-riesgos">
            <h2>Acciones vencidas y de los próximos 30 días</h2>
            {acciones.length === 0 ? (
              <p className="meta">No hay acciones abiertas vencidas ni con fecha objetivo en los próximos 30 días.</p>
            ) : (
              <div className="desborde">
                <table className="tabla-renovaciones tabla-cartera">
                  <thead>
                    <tr>
                      <th>Fecha objetivo</th>
                      <th>Empresa</th>
                      <th>Acción</th>
                      <th>A cargo de</th>
                      <th>Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {acciones.map(({ item, empresa, vencida }) => (
                      <tr key={item.id}>
                        <td className={vencida ? 'pendiente' : undefined}>
                          {fecha(item.fields.fecha_objetivo)}
                          {vencida ? (
                            <>
                              {' '}
                              <span className="etiqueta-atrasada">Vencida</span>
                            </>
                          ) : null}
                        </td>
                        <td>
                          <Link href={ficha(item.partyId)}>{empresa}</Link>
                        </td>
                        <td>
                          <Link href={ficha(item.partyId, 'acciones', item.id)}>{item.code}</Link> {item.fields.accion ?? ''}
                        </td>
                        <td>{item.fields.a_cargo_de ?? '—'}</td>
                        <td>{item.fields.estado ?? 'Pendiente'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <section className="cartera-riesgos">
            <h2>
              Empresas
              {filtro === null ? null : (
                <span className="meta">
                  {' '}
                  con riesgos en banda {NOMBRE_DE_BANDA[filtro].toLowerCase()} · <Link href="/riesgos" scroll={false}>Ver todas</Link>
                </span>
              )}
            </h2>
            <div className="desborde">
              <table className="tabla-renovaciones tabla-cartera">
                <thead>
                  <tr>
                    <th>Empresa</th>
                    <th>Más grave</th>
                    <th className="numero">Críticos</th>
                    <th className="numero">Altos</th>
                    <th className="numero">Vencidas</th>
                    <th className="numero">Brechas</th>
                    <th className="numero">Para atender</th>
                    <th>Último cambio</th>
                  </tr>
                </thead>
                <tbody>
                  {lista.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="meta">
                        Ninguna empresa con riesgos en esa banda. <Link href="/riesgos" scroll={false}>Ver todas</Link>
                      </td>
                    </tr>
                  ) : null}
                  {lista.map((e) => (
                    <tr key={e.partyId}>
                      <td>
                        <Link href={ficha(e.partyId)}>{e.nombre}</Link>
                        {e.resumen.catastroficos > 0 ? (
                          <>
                            {' '}
                            <IconoCatastrofico />
                          </>
                        ) : null}
                      </td>
                      <td>
                        {e.masGrave === null ? <span className="meta">Sin riesgos</span> : <MarcaDeBanda b={e.masGrave} />}
                      </td>
                      <td className="numero">
                        <Cuenta valor={e.resumen.porBanda.critico} alerta />
                      </td>
                      <td className="numero">
                        <Cuenta valor={e.resumen.porBanda.alto} />
                      </td>
                      <td className="numero">
                        <Cuenta valor={e.resumen.acciones.vencidas} alerta />
                      </td>
                      <td className="numero">
                        <Cuenta valor={e.brechas} alerta />
                      </td>
                      <td className="numero">
                        {e.alertas === 0 ? <span className="meta">0</span> : <Link href={ficha(e.partyId)}>{e.alertas}</Link>}
                      </td>
                      <td>{fecha(todayInMendoza(new Date(e.actualizado)))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

        </>
      )}
    </main>
  )
}
