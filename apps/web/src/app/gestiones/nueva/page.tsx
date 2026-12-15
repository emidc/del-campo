import { SERVICE_CASE_KINDS, TIPOS_DE_GESTION, esTipoDeGestion, latestBatch, party, policy } from '@del-campo/api'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import { Cabecera } from '@/app/_componentes/Cabecera'
import { crear } from '@/app/gestiones/acciones'
import { fechaDeHoy } from '@/lib/criterios'
import { consultar, requireAdmitted } from '@/lib/sesion'

export const dynamic = 'force-dynamic'

const uno = (valor: string | string[] | undefined): string | undefined => (Array.isArray(valor) ? valor[0] : valor)

/**
 * Se llega desde la ficha de un cliente (`?parte=`) o de una póliza (`?poliza=`). Renovaciones
 * agrega `tipo`, `titulo` y `vence` para que el formulario llegue completo.
 */
export default async function NuevaGestionPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const principal = await requireAdmitted()
  const parametros = await searchParams
  const asOf = fechaDeHoy()
  const polizaId = uno(parametros.poliza)
  const tipoPedido = uno(parametros.tipo)
  // Los siniestros se denuncian desde su propia sección.
  if (tipoPedido === 'SINIESTRO') {
    const desde = polizaId === undefined ? `parte=${uno(parametros.parte) ?? ''}` : `poliza=${polizaId}`
    redirect(`/siniestros/nuevo?${desde}`)
  }
  const tipoInicial = esTipoDeGestion(tipoPedido) ? tipoPedido : ''
  const tituloInicial = (uno(parametros.titulo) ?? '').slice(0, 200)
  const vencePedido = uno(parametros.vence)
  const venceInicial = vencePedido !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(vencePedido) ? vencePedido : undefined
  const [lote, vistaPoliza] = await consultar(
    Promise.all([latestBatch(principal), polizaId === undefined ? null : policy(principal, polizaId, asOf)]),
  )
  const parteId = uno(parametros.parte) ?? vistaPoliza?.detail.holder?.partyId
  if (parteId === undefined) notFound()
  const vistaParte = await consultar(party(principal, parteId, asOf, `${asOf}T12:00:00Z`))
  if (vistaParte === null) notFound()

  return (
    <main className="envoltorio">
      <Cabecera lote={lote} email={principal.email} />
      <p className="meta">
        <Link href="/gestiones">← Gestiones</Link>
      </p>

      <h1>Nueva gestión</h1>
      <p className="meta">
        Cliente: <Link href={`/parte/${parteId}`}>{vistaParte.displayName}</Link>
        {vistaPoliza === null ? null : (
          <>
            {' · Póliza '}
            <Link href={`/poliza/${vistaPoliza.detail.policyId}`}>
              {vistaPoliza.detail.policyNumber} · {vistaPoliza.detail.insurer.name}
            </Link>
          </>
        )}
      </p>

      <form action={crear} className="buscador">
        <input type="hidden" name="parte" value={parteId} />
        {vistaPoliza === null ? null : <input type="hidden" name="poliza" value={vistaPoliza.detail.policyId} />}
        <div className="campo">
          <label htmlFor="tipo">Tipo</label>
          <select id="tipo" name="tipo" required defaultValue={tipoInicial}>
            <option value="" disabled>
              Elegir…
            </option>
            {SERVICE_CASE_KINDS.filter((tipo) => tipo !== 'SINIESTRO').map((tipo) => (
              <option key={tipo} value={tipo}>
                {TIPOS_DE_GESTION[tipo]}
              </option>
            ))}
          </select>
        </div>
        <div className="campo" style={{ gridColumn: 'span 2' }}>
          <label htmlFor="titulo">Título</label>
          <input
            id="titulo"
            name="titulo"
            required
            maxLength={200}
            placeholder="Qué hay que resolver"
            defaultValue={tituloInicial}
          />
        </div>
        <div className="campo">
          <label htmlFor="vence">Vence</label>
          <input id="vence" name="vence" type="date" defaultValue={venceInicial} />
        </div>
        <div className="campo" style={{ gridColumn: '1 / -1' }}>
          <label htmlFor="nota">Nota inicial (opcional)</label>
          <textarea id="nota" name="nota" rows={3} />
        </div>
        <div className="acciones">
          <BotonEnviar>Crear gestión</BotonEnviar>
        </div>
      </form>
    </main>
  )
}
