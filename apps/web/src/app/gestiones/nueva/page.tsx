import {
  SERVICE_CASE_KINDS,
  TIPOS_DE_GESTION,
  buscarEmpresas,
  buscarPersonas,
  enVigencia,
  esTipoDeGestion,
  esUuid,
  latestBatch,
  party,
  policy,
  todayInMendoza,
} from '@del-campo/api'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import { Cabecera } from '@/app/_componentes/Cabecera'
import { crear } from '@/app/gestiones/acciones'
import { consultar, requireAdmitted } from '@/lib/sesion'

export const dynamic = 'force-dynamic'

const uno = (valor: string | string[] | undefined): string | undefined => (Array.isArray(valor) ? valor[0] : valor)

/**
 * Nueva gestión. Se llega desde la ficha de un cliente (`?parte=`) o de una póliza
 * (`?poliza=`), y Renovaciones agrega `tipo`, `titulo` y `vence` para que el formulario llegue
 * completo. Desde Gestiones, sin cliente, primero se lo busca por nombre, CUIT o DNI.
 */
export default async function NuevaGestionPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const principal = await requireAdmitted()
  const parametros = await searchParams
  const asOf = todayInMendoza()
  const polizaPedida = uno(parametros.poliza)
  const partePedida = uno(parametros.parte)
  // Un id que no es UUID (un enlace viejo o vacío) vuelve a la búsqueda en vez de fallar.
  const polizaId = polizaPedida !== undefined && esUuid(polizaPedida) ? polizaPedida : undefined
  const parametroParte = partePedida !== undefined && esUuid(partePedida) ? partePedida : undefined
  const tipoPedido = uno(parametros.tipo)
  // Los siniestros se denuncian desde su propia sección.
  if (tipoPedido === 'SINIESTRO') {
    const desde = polizaId === undefined ? `parte=${parametroParte ?? ''}` : `poliza=${polizaId}`
    redirect(`/siniestros/nuevo?${desde}`)
  }

  if (polizaId === undefined && parametroParte === undefined) {
    const buscado = (uno(parametros.q) ?? '').trim().slice(0, 80)
    const [lote, personas, empresas] = await consultar(
      Promise.all([
        latestBatch(principal),
        buscado.length < 2 ? [] : buscarPersonas(principal, buscado),
        buscado.length < 2 ? [] : buscarEmpresas(principal, buscado),
      ]),
    )
    const clientes = [
      ...empresas.map((e) => ({ partyId: e.partyId, nombre: e.displayName, detalle: e.cuit === null ? 'Empresa' : `CUIT ${e.cuit}` })),
      ...personas.map((p) => ({ partyId: p.partyId, nombre: p.displayName, detalle: p.dni === null ? 'Persona' : `DNI ${p.dni}` })),
    ]
    return (
      <main className="envoltorio gestiones">
        <Cabecera lote={lote} email={principal.email} />
        <nav className="migas" aria-label="Migas de pan">
          <Link href="/gestiones">Gestiones</Link>
          <span aria-hidden="true">›</span>
          <span>Nueva gestión</span>
        </nav>
        <h1>Nueva gestión</h1>
        <p className="meta">¿De qué cliente es? Buscalo por nombre, CUIT o DNI.</p>
        <form className="buscador-tablero buscador-cliente" method="get" role="search">
          <label className="sr" htmlFor="q">
            Cliente
          </label>
          <input id="q" name="q" type="search" defaultValue={buscado} placeholder="Nombre, CUIT o DNI" required minLength={2} autoFocus />
          <button type="submit" className="boton boton--chico">
            Buscar
          </button>
        </form>
        {buscado.length < 2 ? null : clientes.length === 0 ? (
          <p className="estado">No hay clientes con «{buscado}». Si es nuevo, cargalo primero como prospecto desde Clientes.</p>
        ) : (
          <ul className="lista-gestiones elegir-cliente">
            {clientes.map((c) => (
              <li key={c.partyId} className="fila-gestion">
                <div className="fila-gestion__texto">
                  <Link href={`/gestiones/nueva?parte=${c.partyId}`} className="fila-gestion__titulo">
                    {c.nombre}
                  </Link>
                  <p className="fila-gestion__detalle">{c.detalle}</p>
                </div>
                <span className="fila-gestion__elegir" aria-hidden="true">
                  Elegir →
                </span>
              </li>
            ))}
          </ul>
        )}
      </main>
    )
  }

  const tipoInicial = esTipoDeGestion(tipoPedido) ? tipoPedido : ''
  const tituloInicial = (uno(parametros.titulo) ?? '').slice(0, 200)
  const vencePedido = uno(parametros.vence)
  const venceInicial = vencePedido !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(vencePedido) ? vencePedido : undefined
  const [lote, vistaPoliza] = await consultar(
    Promise.all([latestBatch(principal), polizaId === undefined ? null : policy(principal, polizaId, asOf)]),
  )
  if (polizaId !== undefined && vistaPoliza === null) notFound()
  const parteId = parametroParte ?? vistaPoliza?.detail.holder?.partyId
  if (parteId === undefined) notFound()
  const vistaParte = await consultar(party(principal, parteId, asOf, `${asOf}T12:00:00Z`))
  if (vistaParte === null) notFound()
  // Para citar una póliza: las vigentes del cliente; si no tiene ninguna, todas.
  const vigentes = enVigencia(vistaParte.policies, asOf)
  const polizas = vigentes.length > 0 ? vigentes : vistaParte.policies

  return (
    <main className="envoltorio gestiones">
      <Cabecera lote={lote} email={principal.email} />
      <nav className="migas" aria-label="Migas de pan">
        <Link href="/gestiones">Gestiones</Link>
        <span aria-hidden="true">›</span>
        <span>Nueva gestión</span>
      </nav>

      <h1>Nueva gestión</h1>
      <p className="meta">
        De <Link href={`/parte/${parteId}?seccion=gestiones`}>{vistaParte.displayName}</Link>
        {parametroParte === undefined ? null : (
          <>
            {' · '}
            <Link href="/gestiones/nueva">Elegir otro cliente</Link>
          </>
        )}
      </p>

      <form action={crear} className="tarjeta formulario-gestion">
        <input type="hidden" name="parte" value={parteId} />
        <div className="campo">
          <label htmlFor="tipo">Tipo</label>
          <select id="tipo" name="tipo" required defaultValue={tipoInicial}>
            <option value="" disabled>
              Elegí el tipo
            </option>
            {SERVICE_CASE_KINDS.filter((tipo) => tipo !== 'SINIESTRO' && tipo !== 'COMERCIAL').map((tipo) => (
              <option key={tipo} value={tipo}>
                {TIPOS_DE_GESTION[tipo]}
              </option>
            ))}
          </select>
        </div>
        <div className="campo formulario-gestion__ancho">
          <label htmlFor="titulo">Qué hay que resolver</label>
          <input id="titulo" name="titulo" required maxLength={200} placeholder="Por ejemplo: alta de camión en la flota" defaultValue={tituloInicial} />
        </div>
        <div className="campo">
          <label htmlFor="poliza">Póliza</label>
          {vistaPoliza === null ? (
            <select id="poliza" name="poliza" defaultValue="">
              <option value="">Sin póliza</option>
              {polizas.map((p) => (
                <option key={p.policyId} value={p.policyId}>
                  {[p.policyNumber, p.insurer.name, p.riskType].filter((x) => x !== null && x !== '').join(' · ')}
                </option>
              ))}
            </select>
          ) : (
            <>
              <input type="hidden" name="poliza" value={vistaPoliza.detail.policyId} />
              <p className="formulario-gestion__fijo">
                {vistaPoliza.detail.policyNumber} · {vistaPoliza.detail.insurer.name}
              </p>
            </>
          )}
        </div>
        <div className="campo">
          <label htmlFor="vence">Vence</label>
          <input id="vence" name="vence" type="date" defaultValue={venceInicial} />
          <span className="meta">En una caución, la apertura de la licitación o para cuándo la necesitan.</span>
        </div>
        <div className="campo formulario-gestion__ancho">
          <label htmlFor="nota">Primera nota (opcional)</label>
          <textarea id="nota" name="nota" rows={3} placeholder="Por ejemplo: el cliente avisó por WhatsApp que compró un camión" />
        </div>
        <div className="formulario-gestion__acciones">
          <BotonEnviar>Crear gestión</BotonEnviar>
          <span className="meta">Queda a tu nombre; después la podés asignar.</span>
        </div>
      </form>
    </main>
  )
}
