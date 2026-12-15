'use server'

// Alta de un proveedor y cambio de su categoría. Vuelven a pasar por el guard de sesión y por
// `conDatos`; la base decide. Si un dato no sirve, devuelve el error y el formulario queda
// como estaba.

import { cambiarCategoriaDeProveedor, crearProveedor, isProviderCategory } from '@del-campo/api'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'

import type { Resultado } from '@/app/_componentes/Edicion'
import { consultar, requireAdmitted } from '@/lib/sesion'

const texto = (form: FormData, campo: string): string => {
  const valor = form.get(campo)
  return typeof valor === 'string' ? valor.trim().slice(0, 500) : ''
}

export async function crear(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const categoria = texto(form, 'categoria')
  if (!isProviderCategory(categoria)) return { ok: false, error: 'Elegí la categoría del proveedor.' }
  let resultado
  try {
    resultado = await consultar(
      crearProveedor(principal, { category: categoria, name: texto(form, 'nombre'), phone: texto(form, 'telefono'), email: texto(form, 'mail') }),
    )
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('proveedores: no se pudo crear', error)
    return { ok: false, error: 'No se pudo guardar. Probá de nuevo en un momento.' }
  }
  if (resultado.kind === 'invalid') return { ok: false, error: resultado.message }
  revalidatePath('/clientes')
  redirect(`/parte/${resultado.partyId}`)
}

/** Desde la ficha: cambia la categoría de un proveedor. */
export async function cambiarCategoria(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const parte = texto(form, 'parte')
  await consultar(cambiarCategoriaDeProveedor(principal, parte, texto(form, 'categoria')))
  revalidatePath(`/parte/${parte}`)
  revalidatePath('/clientes')
}
