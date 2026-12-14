import { eventoDelEquipo } from '@del-campo/api'
import { notFound, redirect } from 'next/navigation'

import { consultar, requireAdmitted } from '@/lib/sesion'

export const dynamic = 'force-dynamic'

/** El link de un evento (el de Google Calendar, por ejemplo) abre el calendario en su mes con el evento abierto. */
export default async function EventoPage({ params }: { readonly params: Promise<{ readonly id: string }> }) {
  const principal = await requireAdmitted()
  const { id } = await params
  const evento = await consultar(eventoDelEquipo(principal, id))
  if (evento === null) notFound()
  redirect(`/calendario?mes=${evento.startsOn.slice(0, 7)}&evento=${evento.id}`)
}
