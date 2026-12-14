import { esTipoDeEvento, integrantesDelEquipo, latestBatch } from '@del-campo/api'
import Link from 'next/link'

import { Cabecera } from '@/app/_componentes/Cabecera'
import { crearEvento } from '@/app/calendario/acciones'
import { FormularioDeEvento } from '@/app/calendario/FormularioDeEvento'
import { hoyEnMendoza } from '@/app/calendario/hoy'
import { opcionesDeIntegrantes, opcionesDeTipo } from '@/app/calendario/opciones'
import { consultar, requireAdmitted } from '@/lib/sesion'

export const dynamic = 'force-dynamic'

const uno = (valor: string | string[] | undefined): string | undefined => (Array.isArray(valor) ? valor[0] : valor)

/** Nuevo evento del calendario interno. Desde un día del calendario llega con `?fecha=`. */
export default async function NuevoEventoPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const principal = await requireAdmitted()
  const parametros = await searchParams
  const pedida = uno(parametros.fecha)
  const fecha = pedida !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(pedida) ? pedida : hoyEnMendoza()
  const tipo = uno(parametros.tipo) ?? ''
  const [lote, equipo] = await consultar(Promise.all([latestBatch(principal), integrantesDelEquipo(principal)]))

  return (
    <main className="envoltorio">
      <Cabecera lote={lote} email={principal.email} />
      <nav className="migas" aria-label="Migas de pan">
        <Link href={`/calendario?mes=${fecha.slice(0, 7)}`}>Calendario</Link>
        <span aria-hidden="true">›</span>
        <span>Nuevo evento</span>
      </nav>
      <h1>Nuevo evento</h1>
      <FormularioDeEvento
        accion={crearEvento}
        boton="Crear evento"
        tipos={opcionesDeTipo}
        integrantes={opcionesDeIntegrantes(equipo)}
        valores={{
          tipo: esTipoDeEvento(tipo) ? tipo : '',
          titulo: '',
          desde: fecha,
          hasta: fecha,
          todoElDia: false,
          horaDesde: '',
          horaHasta: '',
          nota: '',
          invitados: [],
        }}
      />
    </main>
  )
}
