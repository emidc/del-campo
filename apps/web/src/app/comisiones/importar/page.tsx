import { conceptosImportados, latestBatch } from '@del-campo/api'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { Cabecera } from '@/app/_componentes/Cabecera'
import { consultar, requireAdmitted } from '@/lib/sesion'

import { Importador } from './Importador'

export const dynamic = 'force-dynamic'

export default async function ImportarPage() {
  const principal = await requireAdmitted()
  const [lote, conocidos] = await consultar(Promise.all([latestBatch(principal), conceptosImportados(principal)]))
  if (conocidos === null) notFound()
  return (
    <main className="envoltorio">
      <Cabecera lote={lote} email={principal.email} />
      <p className="antetitulo">
        <Link href="/comisiones">Comisiones</Link>
      </p>
      <h1>Importar de ContaMoney</h1>
      <Importador conocidos={conocidos} />
    </main>
  )
}
