import { COMMERCIAL_COVERAGES, COMMERCIAL_ORIGINS, latestBatch, sumarDias } from '@del-campo/api'
import Link from 'next/link'

import { Cabecera } from '@/app/_componentes/Cabecera'
import { fechaDeHoy } from '@/lib/criterios'
import { consultar, requireAdmitted } from '@/lib/sesion'

import { NuevaOportunidad } from '../NuevaOportunidad'
import { ORIGENES } from '../senales'

export const dynamic = 'force-dynamic'

export default async function NuevaOportunidadPage() {
  const principal = await requireAdmitted()
  const lote = await consultar(latestBatch(principal))
  const hoy = fechaDeHoy()
  return (
    <main className="envoltorio siniestros comercial">
      <Cabecera lote={lote} email={principal.email} />
      <nav className="migas" aria-label="Migas de pan">
        <Link href="/comercial">Gestión comercial</Link>
        <span aria-hidden="true">›</span>
        <span>Nueva oportunidad</span>
      </nav>
      <h1>Nueva oportunidad</h1>
      <p className="meta">Queda a tu nombre. Si es alguien nuevo, se carga como prospecto.</p>
      <NuevaOportunidad coberturas={COMMERCIAL_COVERAGES} origenes={COMMERCIAL_ORIGINS.map((o) => [o, ORIGENES[o]] as const)} hoy={hoy} manana={sumarDias(hoy, 1)} />
    </main>
  )
}
