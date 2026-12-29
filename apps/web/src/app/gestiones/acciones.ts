'use server'

// T-0045 — Acciones de las gestiones. Cada una vuelve a pasar por el guard de sesión y
// por `conDatos`: lo que la persona puede escribir lo decide RLS, no el formulario.

import {
  anotarGestion,
  asignarGestion,
  cambiarEstadoGestion,
  cambiarVencimientoGestion,
  crearGestion,
  deshacerEleccion,
  elegirPropuesta,
  esMonedaDeCotizacion,
  esTipoDeGestion,
  esUuid,
  leerPrima,
  guardarCarpetaDeGestion,
  guardarDatosDeGarantia,
  guardarNumeroDeSolicitud,
  LARGOS_DE_GARANTIA,
  LARGO_DE_SOLICITUD,
  marcarPasoDeEndoso,
  marcarRequisitoDeCaucion,
  pasarCaucionABaja,
  marcarRequisitoDeRenovacion,
  noCotiza,
  pedirCotizacion,
  registrarCotizacion,
  renombrarGestion,
  tomarGestion,
} from '@del-campo/api'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'

import type { Resultado } from '@/app/_componentes/Edicion'
import { consultar, requireAdmitted } from '@/lib/sesion'

import { ESPERAS } from '../siniestros/senales'

const texto = (form: FormData, campo: string): string => {
  const valor = form.get(campo)
  return typeof valor === 'string' ? valor.trim() : ''
}

const opcional = (form: FormData, campo: string): string | null => {
  const valor = texto(form, campo)
  return valor === '' ? null : valor
}

const FECHA = /^\d{4}-\d{2}-\d{2}$/

export async function crear(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const tipo = texto(form, 'tipo')
  const titulo = texto(form, 'titulo')
  const parte = texto(form, 'parte')
  const vence = opcional(form, 'vence')
  if (!esTipoDeGestion(tipo) || titulo === '' || parte === '' || (vence !== null && !FECHA.test(vence))) {
    throw new Error('Faltan datos para crear la gestión: tipo, título y cliente.')
  }
  const id = await consultar(
    crearGestion(principal, {
      kind: tipo,
      title: titulo,
      partyId: parte,
      policyId: opcional(form, 'poliza'),
      dueDate: vence,
      note: opcional(form, 'nota'),
    }),
  )
  revalidatePath('/gestiones')
  redirect(`/gestiones/${id}`)
}

export async function anotar(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  const nota = texto(form, 'nota')
  if (nota !== '') await consultar(anotarGestion(principal, id, nota.slice(0, 5000)))
  refrescar(id)
}

const refrescar = (id: string): void => {
  revalidatePath(`/gestiones/${id}`)
  revalidatePath('/gestiones')
}

/** Quién tiene que mover: nos toca, esperando a la compañía o al cliente. */
export async function esperar(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  const estado = ESPERAS.find(([espera]) => espera === texto(form, 'espera'))?.[2]
  if (estado === undefined) throw new Error('Espera desconocida.')
  await consultar(cambiarEstadoGestion(principal, id, estado, null))
  refrescar(id)
}

/** Cerrar pide cómo terminó: queda como resultado y en la historia. */
export async function cerrar(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  const resultado = texto(form, 'resultado')
  if (resultado === '') redirect(`/gestiones/${id}?aviso=${encodeURIComponent('contá cómo terminó la gestión para cerrarla')}`)
  await consultar(cambiarEstadoGestion(principal, id, 'CERRADA', resultado.slice(0, 2000)))
  refrescar(id)
}

/** Reabrir la deja en curso, a cargo nuestro. */
export async function reabrir(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  await consultar(cambiarEstadoGestion(principal, id, 'EN_CURSO', null))
  refrescar(id)
}

export async function tomar(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  await consultar(tomarGestion(principal, id))
  revalidatePath(`/gestiones/${id}`)
  revalidatePath('/gestiones')
}

export async function asignar(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  await consultar(asignarGestion(principal, id, opcional(form, 'responsable')))
  revalidatePath(`/gestiones/${id}`)
  revalidatePath('/gestiones')
}

// T-0051 — Cotizaciones. Se pide a una compañía, se registra lo que cotizó o que no cotiza,
// y el cliente elige a lo sumo una propuesta. Una prima mal escrita vuelve como aviso.
const volverConAviso = (id: string, aviso: string): never =>
  redirect(`/gestiones/${id}?aviso=${encodeURIComponent(aviso)}#propuestas`)

export async function pedirACompania(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  const compania = texto(form, 'compania')
  if (compania === '') volverConAviso(id, 'elegí una compañía')
  try {
    await consultar(pedirCotizacion(principal, id, compania))
  } catch (error) {
    const mensaje = error instanceof Error ? error.message : ''
    if (!mensaje.includes('una_por_compania')) throw error
    volverConAviso(id, 'a esa compañía ya se le pidió')
  }
  revalidatePath(`/gestiones/${id}`)
}

export async function responderCotizacion(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  const propuesta = texto(form, 'propuesta')
  if (texto(form, 'respuesta') === 'NO_COTIZA') {
    await consultar(noCotiza(principal, propuesta))
    revalidatePath(`/gestiones/${id}`)
    return
  }
  const prima = leerPrima(texto(form, 'prima'))
  const moneda = texto(form, 'moneda')
  const vence = opcional(form, 'vence')
  if (prima === null) volverConAviso(id, 'la prima tiene que ser un monto positivo, por ejemplo 120.000,50')
  if (!esMonedaDeCotizacion(moneda) || (vence !== null && !FECHA.test(vence))) throw new Error('Moneda o fecha inválida.')
  await consultar(
    registrarCotizacion(principal, propuesta, {
      premium: prima ?? '',
      currency: moneda,
      validUntil: vence,
      note: opcional(form, 'nota'),
    }),
  )
  revalidatePath(`/gestiones/${id}`)
}

export async function elegir(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  const propuesta = texto(form, 'propuesta')
  await consultar(texto(form, 'deshacer') === '1' ? deshacerEleccion(principal, propuesta) : elegirPropuesta(principal, propuesta))
  revalidatePath(`/gestiones/${id}`)
  revalidatePath('/gestiones')
}

/** El nombre de la gestión, editado desde el título de la ficha. */
export async function renombrar(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  const nombre = texto(form, 'nombre')
  if (!esUuid(id)) return { ok: false, error: 'No se encontró la gestión.' }
  if (nombre === '') return { ok: false, error: 'El nombre no puede quedar vacío.' }
  if (nombre.length > 200) return { ok: false, error: 'El nombre puede tener hasta 200 caracteres.' }
  try {
    await consultar(renombrarGestion(principal, id, nombre))
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error // redirect y notFound de Next
    console.error('gestión: no se pudo renombrar', error)
    return { ok: false, error: 'No se pudo guardar. Probá de nuevo en un momento.' }
  }
  revalidatePath(`/gestiones/${id}`)
  revalidatePath('/gestiones')
  return { ok: true }
}

/** El enlace a la carpeta de Drive, en cualquier gestión. Vacío lo quita. */
export async function editarCarpeta(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  if (!esUuid(id)) return { ok: false, error: 'No se encontró la gestión.' }
  if (!(await consultar(guardarCarpetaDeGestion(principal, id, texto(form, 'valor')))))
    return { ok: false, error: 'Pegá el enlace de una carpeta de Google Drive.' }
  refrescar(id)
  revalidatePath(`/comercial/${id}`)
  return { ok: true }
}

/** El número de solicitud de un endoso. Vacío lo quita. */
export async function editarSolicitud(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  if (!esUuid(id)) return { ok: false, error: 'No se encontró la gestión.' }
  await consultar(guardarNumeroDeSolicitud(principal, id, texto(form, 'valor').slice(0, LARGO_DE_SOLICITUD)))
  refrescar(id)
  return { ok: true }
}

/** Mueve un endoso sin mail: el paso se cumplió por otro lado, o se marcó por error y vuelve. */
export async function moverEndoso(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  const requisito = texto(form, 'requisito')
  if (!esUuid(id) || !esUuid(requisito)) throw new Error('Gestión inválida.')
  await consultar(marcarPasoDeEndoso(principal, id, requisito, texto(form, 'volver') === '1' ? 'PENDIENTE' : 'CUMPLIDO'))
  refrescar(id)
}

/** El vencimiento, editado desde los datos de la ficha. Vacío lo quita. */
export async function editarVencimiento(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  const vence = opcional(form, 'valor')
  if (!esUuid(id)) return { ok: false, error: 'No se encontró la gestión.' }
  if (vence !== null && !FECHA.test(vence)) return { ok: false, error: 'Elegí una fecha válida.' }
  try {
    await consultar(cambiarVencimientoGestion(principal, id, vence))
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error // redirect y notFound de Next
    console.error('gestión: no se pudo cambiar el vencimiento', error)
    return { ok: false, error: 'No se pudo guardar. Probá de nuevo en un momento.' }
  }
  refrescar(id)
  return { ok: true }
}

const tildar = async (marcar: typeof marcarRequisitoDeRenovacion, id: string, requisito: string, cumplido: boolean): Promise<Resultado> => {
  const principal = await requireAdmitted()
  if (!esUuid(id) || !esUuid(requisito)) return { ok: false, error: 'No se encontró el requisito.' }
  try {
    await consultar(marcar(principal, id, requisito, cumplido ? 'CUMPLIDO' : 'PENDIENTE'))
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error // redirect y notFound de Next
    console.error('gestión: no se pudo marcar el requisito', error)
    return { ok: false, error: 'No se pudo guardar. Probá de nuevo.' }
  }
  refrescar(id)
  return { ok: true }
}

const noAplica = async (marcar: typeof marcarRequisitoDeRenovacion, form: FormData): Promise<void> => {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  await consultar(marcar(principal, id, texto(form, 'requisito'), texto(form, 'valor') === '1' ? 'NO_APLICA' : 'PENDIENTE'))
  refrescar(id)
}

/** La casilla de un requisito de renovación: se guarda al tildar y la etapa avanza sola. */
export async function tildarRequisitoDeRenovacion(id: string, requisito: string, cumplido: boolean): Promise<Resultado> {
  return tildar(marcarRequisitoDeRenovacion, id, requisito, cumplido)
}

export async function requisitoNoAplica(form: FormData): Promise<void> {
  await noAplica(marcarRequisitoDeRenovacion, form)
}

/** La casilla de un requisito de caución, igual que en una renovación. */
export async function tildarRequisitoDeCaucion(id: string, requisito: string, cumplido: boolean): Promise<Resultado> {
  return tildar(marcarRequisitoDeCaucion, id, requisito, cumplido)
}

export async function requisitoDeCaucionNoAplica(form: FormData): Promise<void> {
  await noAplica(marcarRequisitoDeCaucion, form)
}

/** Los datos de la garantía de una caución: se guardan juntos y, completos, cumplen su requisito. */
export async function guardarGarantia(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  const fin = opcional(form, 'obligationEndsOn')
  if (!esUuid(id) || (fin !== null && !FECHA.test(fin))) throw new Error('Gestión o fecha inválida.')
  const dato = (campo: keyof typeof LARGOS_DE_GARANTIA): string | null => opcional(form, campo)?.slice(0, LARGOS_DE_GARANTIA[campo]) ?? null
  await consultar(
    guardarDatosDeGarantia(principal, id, {
      guaranteeType: dato('guaranteeType'),
      amount: dato('amount'),
      beneficiary: dato('beneficiary'),
      beneficiaryTaxId: dato('beneficiaryTaxId'),
      beneficiaryAddress: dato('beneficiaryAddress'),
      subject: dato('subject'),
      term: dato('term'),
      policyNumber: dato('policyNumber'),
      obligationEndsOn: fin,
    }),
  )
  refrescar(id)
}

/** La póliza ya estaba emitida: la caución empieza en Baja. */
export async function pasarABaja(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  if (!esUuid(id)) throw new Error('Gestión inválida.')
  await consultar(pasarCaucionABaja(principal, id))
  refrescar(id)
}
