'use server'

import { marcarCargaLeida } from '@del-campo/api'
import { revalidatePath } from 'next/cache'

import { consultar, requireAdmitted } from '@/lib/sesion'

export async function marcarLeida(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const carga = form.get('carga')
  if (typeof carga !== 'string') return
  await consultar(marcarCargaLeida(principal, carga))
  revalidatePath('/inicio')
}
