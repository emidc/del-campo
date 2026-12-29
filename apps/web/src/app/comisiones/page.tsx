import type { Falta, FilaDeComision, GrupoDeComisiones, HistoriaDeComisiones, MesDeComisiones, Pendiente } from '@del-campo/api'
import { controlDeComisiones, historiaDeComisiones, latestBatch, mesDeComisiones, sumarMeses, todayInMendoza } from '@del-campo/api'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { Cabecera } from '@/app/_componentes/Cabecera'
import { fecha } from '@/lib/formato'
import { consultar, requireAdmitted } from '@/lib/sesion'

import { etiquetaDeMes } from '../renovaciones/filtros'

import { Companias } from './Companias'
import { CargarInflacion, EditarComision, EditarCuenta } from './Formularios'
import { nombreDeCuenta } from './nombre'

export const dynamic = 'force-dynamic'

const MES = /^\d{4}-(0[1-9]|1[0-2])$/
const PESOS = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 })
const CENTAVOS = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
/** El importe exacto, con centavos: tiene que coincidir con la liquidación. */
const exacto = (texto: string): string => `$ ${CENTAVOS.format(Number(texto))}`
const pesos = (n: number): string => `$ ${PESOS.format(n)}`
const mesEnTexto = (mes: string): string => etiquetaDeMes(mes).toLowerCase()

const FALTA: Readonly<Record<Falta, string>> = {
  RECLAMAR: 'Reclamar el pago',
  FACTURAR: 'Facturar',
  LIQUIDACION: 'Falta la liquidación',
  COBRO: 'Esperando el cobro',
  NADA: 'Completa',
}

const URGENTE: readonly Falta[] = ['RECLAMAR', 'FACTURAR', 'LIQUIDACION']

export default async function ComisionesPage({ searchParams }: { readonly searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const principal = await requireAdmitted()
  const hoy = todayInMendoza()
  const { vista, mes: pedido } = await searchParams
  const mes = typeof pedido === 'string' && MES.test(pedido) ? pedido : hoy.slice(0, 7)
  const [lote, control, historia, delMes] = await consultar(
    Promise.all([latestBatch(principal), controlDeComisiones(principal, mes), vista === 'historia' ? historiaDeComisiones(principal) : null, vista === 'mes' ? mesDeComisiones(principal, mes) : null]),
  )
  if (control === null) notFound()
  const actual = vista === 'historia' || vista === 'mes' || vista === 'companias' ? vista : 'mover'
  const segmentos = [
    { id: 'mover', nombre: 'Por mover', href: '/comisiones', cuenta: control.porMover.filter((f) => URGENTE.includes(f.falta)).length },
    { id: 'mes', nombre: 'Por mes', href: '/comisiones?vista=mes', cuenta: null },
    { id: 'historia', nombre: 'Historia', href: '/comisiones?vista=historia', cuenta: null },
    { id: 'companias', nombre: 'Compañías', href: '/comisiones?vista=companias', cuenta: null },
  ]

  return (
    <main className="envoltorio">
      <Cabecera lote={lote} email={principal.email} />
      <p className="antetitulo">Comisiones</p>
      <div className="encabezado-tarjeta">
        <h1>Comisiones de las compañías</h1>
        {control.cuentas.length === 0 ? null : <EditarComision cuentas={control.cuentas} mes={sumarMeses(hoy.slice(0, 7), -1)} texto="Cargar comisión" className="boton" />}
      </div>
      <p className="meta">Sólo las ven Jimena, Manuel y Emiliano.</p>

      <nav className="segmentos" aria-label="Vista">
        {segmentos.map((s) => (
          <Link key={s.id} href={s.href} className={s.id === actual ? 'segmento segmento--activo' : 'segmento'} aria-current={s.id === actual ? 'true' : undefined}>
            <span>{s.nombre}</span>
            {s.cuenta === null ? null : <span className="segmento__cuenta">{s.cuenta}</span>}
          </Link>
        ))}
      </nav>

      {control.cuentas.length === 0 && actual !== 'historia' ? (
        <div className="estado">
          <p>Todavía no hay compañías cargadas. Al importar ContaMoney se crean solas; también se pueden agregar a mano.</p>
          <div className="fila">
            <Link className="boton" href="/comisiones/importar">
              Importar de ContaMoney
            </Link>
            <EditarCuenta texto="Agregar compañía" className="boton boton--secundario" />
          </div>
        </div>
      ) : actual === 'mover' ? (
        control.porMover.length === 0 ? (
          <p className="estado">No hay nada pendiente.</p>
        ) : (
          <>
            <PorCobrar pendiente={control.pendiente} />
            <Tabla filas={control.porMover} cuentas={control.cuentas} conMes />
          </>
        )
      ) : actual === 'mes' ? (
        <>
          <nav className="comision-meses" aria-label="Mes">
            <Link href={`/comisiones?vista=mes&mes=${sumarMeses(mes, -1)}`} aria-label="Mes anterior">
              ‹
            </Link>
            <h2>{etiquetaDeMes(mes)}</h2>
            <Link href={`/comisiones?vista=mes&mes=${sumarMeses(mes, 1)}`} aria-label="Mes siguiente">
              ›
            </Link>
          </nav>
          {delMes === null ? null : <Cobrado mes={mes} datos={delMes} cuentas={control.cuentas} enCurso={mes === hoy.slice(0, 7)} />}
          {control.delMes.length === 0 ? null : (
            <>
              <h2 className="comision-subtitulo">Liquidaciones que corresponden a {mesEnTexto(mes)}</h2>
              <Tabla filas={control.delMes} cuentas={control.cuentas} />
            </>
          )}
        </>
      ) : actual === 'companias' ? (
        <Companias cuentas={control.cuentas} />
      ) : (
        <Historia historia={historia} hoy={hoy} />
      )}
    </main>
  )
}

/** Lo que entró en el mes, importado de ContaMoney o cargado en Broker OS. */
function Cobrado({
  mes,
  datos: { cobros, cobrado, variacion: contraAnterior },
  cuentas,
  enCurso,
}: {
  readonly mes: string
  readonly datos: MesDeComisiones
  readonly cuentas: Parameters<typeof EditarComision>[0]['cuentas']
  readonly enCurso: boolean
}) {
  if (cobros.length === 0) return <p className="estado">No hay cobros en {mesEnTexto(mes)}.</p>
  return (
    <>
      <div className="indicadores">
        <div className="indicador">
          <span className="indicador__titulo">Cobrado{enCurso ? ' hasta hoy' : ''}</span>
          <span className="indicador__valor">{pesos(cobrado)}</span>
          <span className="indicador__definicion">{cobros.length === 1 ? '1 cobro' : `${String(cobros.length)} cobros`}</span>
        </div>
        {contraAnterior === null ? null : (
          <div className="indicador">
            <span className="indicador__titulo">Contra {mesEnTexto(sumarMeses(mes, -12))}</span>
            <span className="indicador__valor">{porciento(contraAnterior)}</span>
            <span className="indicador__definicion">Descontada la inflación</span>
          </div>
        )}
      </div>
      <div className="desborde">
        <table className="tabla-comisiones">
          <thead>
            <tr>
              <th>Compañía y titular</th>
              <th>Fecha</th>
              <th className="numero">Cobrado</th>
            </tr>
          </thead>
          <tbody>
            {cobros.map((c) => (
              <tr key={c.id}>
                <td>
                  {c.comision === null ? nombreDeCuenta(c.cuenta) : <EditarComision cuentas={cuentas} cuenta={c.cuenta} mes={c.comision.period.slice(0, 7)} comision={c.comision} texto={nombreDeCuenta(c.cuenta)} />}
                </td>
                <td>{fecha(c.collectedOn)}</td>
                <td className="numero">{exacto(c.collectedAmount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

/** La plata que todavía no entró. */
function PorCobrar({ pendiente: { facturado, porFacturar, sinImporte } }: { readonly pendiente: Pendiente }) {
  if (facturado === 0 && porFacturar === 0) return null
  return (
    <p className="comision-pendiente">
      Sin cobrar: <strong>{pesos(facturado)}</strong> para esperar o reclamar y <strong>{pesos(porFacturar)}</strong> por facturar.
      {sinImporte > 0 ? <span className="meta"> No suma {sinImporte === 1 ? 'una comisión' : `${String(sinImporte)} comisiones`} sin importe.</span> : null}
    </p>
  )
}

/** Cuánto menos entró de lo liquidado: retenciones, o un pago incompleto. */
const descontado = (liquidado: string | null, cobrado: string | null): string | null => {
  if (liquidado === null || cobrado === null || Number(liquidado) <= 0) return null
  const parte = (1 - Number(cobrado) / Number(liquidado)) * 100
  if (Math.abs(parte) < 0.05) return null
  return `${Math.abs(parte).toLocaleString('es-AR', { maximumFractionDigits: 1 })} % ${parte > 0 ? 'menos' : 'más'} que lo liquidado`
}

const Paso = ({ dia, detalle }: { readonly dia: string | null; readonly detalle: string | null }) => (
  <>
    {dia === null && detalle === null ? '—' : dia === null ? 'Sin fecha' : fecha(dia)}
    {detalle === null ? null : <span className="meta comision-detalle">{detalle}</span>}
  </>
)

function Tabla({ filas, cuentas, conMes = false }: { readonly filas: readonly FilaDeComision[]; readonly cuentas: Parameters<typeof EditarComision>[0]['cuentas']; readonly conMes?: boolean }) {
  return (
    <div className="desborde">
      <table className="tabla-comisiones">
        <thead>
          <tr>
            <th>Compañía y titular</th>
            <th>Liquidada</th>
            <th>Facturada</th>
            <th>Cobrada</th>
            <th>Qué falta</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((f) => {
            const c = f.comision
            const pie = [conMes ? mesEnTexto(f.mes) : null, c?.reference ?? null].filter((x) => x !== null).join(' · ')
            return (
              <tr key={c?.id ?? `${f.cuenta.id}-${f.mes}`}>
                <td>
                  <EditarComision cuentas={cuentas} cuenta={f.cuenta} mes={f.mes} comision={c} texto={f.cuenta.holder === null ? f.cuenta.company : `${f.cuenta.company} · ${f.cuenta.holder}`} />
                  {pie === '' ? null : <span className="meta comision-detalle">{pie}</span>}
                  {c?.note == null ? null : <span className="meta comision-detalle comision-nota">{c.note}</span>}
                </td>
                <td>
                  <Paso dia={c?.settledOn ?? null} detalle={c?.settledAmount == null ? null : exacto(c.settledAmount)} />
                </td>
                <td>{c?.invoiceNeeded === false && c.invoicedOn === null ? <span className="meta">No lleva</span> : <Paso dia={c?.invoicedOn ?? null} detalle={c?.invoiceNumber ?? null} />}</td>
                <td>
                  <Paso dia={c?.collectedOn ?? null} detalle={c?.collectedAmount == null ? null : exacto(c.collectedAmount)} />
                  {descontado(c?.settledAmount ?? null, c?.collectedAmount ?? null) === null ? null : (
                    <span className="meta comision-detalle">{descontado(c?.settledAmount ?? null, c?.collectedAmount ?? null)}</span>
                  )}
                </td>
                <td>
                  <span className={URGENTE.includes(f.falta) ? 'chip chip--alerta' : 'chip'}>{FALTA[f.falta]}</span>
                  {f.limite === null ? null : <span className="meta comision-detalle">antes del {fecha(f.limite)}</span>}
                  {f.falta === 'FACTURAR' && f.cuenta.billingNote !== null ? <span className="meta comision-detalle">{f.cuenta.billingNote}</span> : null}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

const porciento = (parte: number): string => {
  const v = Math.round(parte * 100)
  return `${v > 0 ? '+' : ''}${String(v)} %`
}

const variacion = (ultimos: number, anteriores: number): string => {
  if (anteriores <= 0) return '—'
  return porciento(ultimos / anteriores - 1)
}

function Historia({ historia, hoy }: { readonly historia: HistoriaDeComisiones | null; readonly hoy: string }) {
  if (historia === null)
    return (
      <div className="estado">
        <p>Todavía no hay cobros cargados.</p>
        <Link className="boton" href="/comisiones/importar">
          Importar de ContaMoney
        </Link>
      </div>
    )
  const { anios, base, periodo, ultimos, anteriores, companias, titulares, mayor: principal } = historia
  const mayor = Math.max(...anios.map((a) => a.ajustado), 1)
  const siguiente = sumarMeses(base, 1)
  const parcial = (a: (typeof anios)[number]): string | null =>
    a.anio === hoy.slice(0, 4) ? 'en curso' : a.desde.endsWith('-01') && a.hasta.endsWith('-12') ? null : a.desde === a.hasta ? `sólo ${mesEnTexto(a.desde).split(' ')[0] ?? ''}` : `${mesEnTexto(a.desde).split(' ')[0] ?? ''} a ${mesEnTexto(a.hasta).split(' ')[0] ?? ''}`
  return (
    <>
      <div className="indicadores">
        <div className="indicador">
          <span className="indicador__titulo">Últimos 12 meses</span>
          <span className="indicador__valor">{pesos(ultimos.ajustado)}</span>
          <span className="indicador__definicion">
            {mesEnTexto(periodo.desde)} a {mesEnTexto(periodo.hasta)}, en pesos de {mesEnTexto(base)}
          </span>
        </div>
        <div className="indicador">
          <span className="indicador__titulo">Contra los 12 anteriores</span>
          <span className="indicador__valor">{anteriores === null ? '—' : variacion(ultimos.ajustado, anteriores.ajustado)}</span>
          <span className="indicador__definicion">{anteriores === null ? 'Todavía no hay 24 meses de historia' : 'Descontada la inflación'}</span>
        </div>
        {principal === null ? null : (
          <div className="indicador">
            <span className="indicador__titulo">La que más paga</span>
            <span className="indicador__valor">{String(Math.round(principal.parte * 100))} %</span>
            <span className="indicador__definicion">{principal.nombre}, con todos sus ramos</span>
          </div>
        )}
      </div>
      <p className="meta">Es el neto depositado, después de retenciones y antes de lo que se paga a productores.</p>

      <section className="tarjeta">
        <div className="encabezado-tarjeta">
          <h2>Cobrado por año, en pesos de {mesEnTexto(base)}</h2>
          <Link href="/comisiones/importar">Importar de ContaMoney</Link>
        </div>
        <div className="desborde">
          <table className="tabla-comisiones comision-anios">
            <thead>
              <tr>
                <th>Año</th>
                <th className="comision-anios__barra">
                  <span className="sr">Comparación</span>
                </th>
                <th className="numero">Ajustado por inflación</th>
                <th className="numero">En pesos de cada momento</th>
              </tr>
            </thead>
            <tbody>
              {anios.map((a) => (
                <tr key={a.anio} title={`${a.anio}: ${pesos(a.ajustado)} ajustado, ${pesos(a.nominal)} en pesos de cada momento`}>
                  <td>
                    {a.anio}
                    {parcial(a) === null ? null : <span className="meta comision-detalle">{parcial(a)}</span>}
                  </td>
                  <td aria-hidden="true">
                    <span className="comision-barra" style={{ width: `${String(Math.max(0, (a.ajustado / mayor) * 100))}%` }} />
                  </td>
                  <td className="numero">{pesos(a.ajustado)}</td>
                  <td className="numero">{pesos(a.nominal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="meta">
          Cada cobro se ajusta con el IPC nacional del INDEC, del mes en que se cobró a {mesEnTexto(base)}. Los meses posteriores van sin ajustar.
        </p>
        {siguiente < hoy.slice(0, 7) ? <CargarInflacion mes={siguiente} nombre={mesEnTexto(siguiente)} /> : null}
        <details>
          <summary className="meta">Corregir la inflación de {mesEnTexto(base)}</summary>
          <CargarInflacion mes={base} nombre={mesEnTexto(base)} />
        </details>
      </section>

      <PorCompania grupos={companias} total={ultimos.ajustado} conComparacion={anteriores !== null} />
      <Titulares grupos={titulares} total={ultimos.ajustado} />
    </>
  )
}

function Titulares({ grupos, total }: { readonly grupos: readonly GrupoDeComisiones[]; readonly total: number }) {
  return (
    <section className="tarjeta">
      <h2>Por titular, últimos 12 meses</h2>
      <div className="desborde">
        <table className="tabla-comisiones">
          <thead>
            <tr>
              <th>Titular</th>
              <th className="numero">Ajustado</th>
              <th className="numero">Del total</th>
              <th className="numero">En pesos de cada momento</th>
            </tr>
          </thead>
          <tbody>
            {grupos
              .filter((g) => g.ultimos !== 0)
              .map((g) => (
                <tr key={g.nombre}>
                  <td>{g.nombre}</td>
                  <td className="numero">{pesos(g.ultimos)}</td>
                  <td className="numero">{total > 0 ? `${String(Math.round((g.ultimos / total) * 100))} %` : '—'}</td>
                  <td className="numero">{pesos(g.nominal)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function PorCompania({
  grupos,
  total,
  conComparacion,
}: {
  readonly grupos: readonly GrupoDeComisiones[]
  readonly total: number
  readonly conComparacion: boolean
}) {
  return (
    <section className="tarjeta">
      <h2>Por compañía, últimos 12 meses</h2>
      <div className="desborde">
        <table className="tabla-comisiones">
          <thead>
            <tr>
              <th>Compañía</th>
              <th className="numero">Ajustado</th>
              <th className="numero">Del total</th>
              <th className="numero">Contra los 12 anteriores</th>
              <th>Último cobro</th>
            </tr>
          </thead>
          <tbody>
            {grupos.map((g) => (
              <tr key={g.nombre}>
                <td>{g.nombre}</td>
                <td className="numero">{pesos(g.ultimos)}</td>
                <td className="numero">{total > 0 ? `${String(Math.round((g.ultimos / total) * 100))} %` : '—'}</td>
                <td className="numero">
                  {conComparacion ? variacion(g.ultimos, g.anteriores) : '—'}
                  {conComparacion ? <span className="meta comision-detalle">{g.ultimos >= g.anteriores ? '+' : '−'}{pesos(Math.abs(g.ultimos - g.anteriores))}</span> : null}
                </td>
                <td>{fecha(g.ultimoCobro)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
