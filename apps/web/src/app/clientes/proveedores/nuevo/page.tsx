import { CATEGORIAS_DE_PROVEEDOR, MANUAL_PROVIDER_CATEGORIES, latestBatch } from '@del-campo/api'
import Link from 'next/link'

import { Cabecera } from '@/app/_componentes/Cabecera'
import { consultar, requireAdmitted } from '@/lib/sesion'

import { FormularioDeProveedor } from './Formulario'

export const dynamic = 'force-dynamic'

export default async function NuevoProveedorPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const principal = await requireAdmitted()
  const pedida = (await searchParams).categoria
  const lote = await consultar(latestBatch(principal))
  const categoria = typeof pedida === 'string' && (MANUAL_PROVIDER_CATEGORIES as readonly string[]).includes(pedida) ? pedida : ''
  return (
    <main className="envoltorio">
      <Cabecera lote={lote} email={principal.email} />
      <nav className="migas" aria-label="Migas de pan">
        <Link href="/clientes?tipo=proveedores">Proveedores</Link>
        <span aria-hidden="true">›</span>
        <span>Nuevo proveedor</span>
      </nav>
      <h1>Nuevo proveedor</h1>
      <p className="meta">
        Estudios liquidadores, de riesgo y de abogados, talleres y otros. Las compañías de seguro ya están: salen del catálogo de
        aseguradoras. Más teléfonos, mails y personas se suman después en la ficha.
      </p>
      <FormularioDeProveedor
        categoria={categoria}
        categorias={MANUAL_PROVIDER_CATEGORIES.map((c) => ({ valor: c, etiqueta: CATEGORIAS_DE_PROVEEDOR[c] }))}
      />
    </main>
  )
}
