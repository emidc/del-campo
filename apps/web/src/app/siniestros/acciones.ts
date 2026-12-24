'use server'

// Acciones de la sección Siniestros. Cada una vuelve a pasar por el guard de sesión y por
// `conDatos`: lo que la persona puede escribir lo decide RLS, no el formulario. Lo que la
// base rechaza con un motivo para la persona (requisitos pendientes, etapa) vuelve a la ficha
// como aviso en vez de una pantalla de error.

import type { ClaimCurrency, ClaimData } from '@del-campo/api'
import {
  agregarRequisito,
  anotarGestion,
  carpetaDeSiniestro,
  asignarGestion,
  cambiarEstadoGestion,
  cambiarInterlocutor,
  cerrarSiniestro,
  denunciarSiniestro,
  esEtapaDeSiniestro,
  esRolDeInterlocutor,
  esTipoDeSiniestro,
  esUuid,
  guardarDatosDeSiniestro,
  guardarJuicio,
  leerPrima,
  marcarNoAplica,
  marcarRequisito,
  moverEtapaSiniestro,
  policy,
  registrarContacto,
  siniestro,
  sumarInterlocutor,
  tomarGestion,
} from '@del-campo/api'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'

import type { Resultado } from '@/app/_componentes/Edicion'
import { fechaDeHoy } from '@/lib/criterios'
import { consultar, requireAdmitted } from '@/lib/sesion'

import { ESPERAS } from './senales'

const texto = (form: FormData, campo: string): string => {
  const valor = form.get(campo)
  return typeof valor === 'string' ? valor.trim() : ''
}

const opcional = (form: FormData, campo: string): string | null => {
  const valor = texto(form, campo)
  return valor === '' ? null : valor
}

const FECHA = /^\d{4}-\d{2}-\d{2}$/
const HORA = /^\d{2}:\d{2}$/

const ficha = (id: string): string => `/siniestros/${id}`

const conAviso = (id: string, aviso: string, ancla = ''): never =>
  redirect(`${ficha(id)}?aviso=${encodeURIComponent(aviso)}${ancla}`)

/** Los motivos que la base o la API dan para una persona: se muestran tal cual. */
const AVISABLES = /no se puede avanzar|de a una etapa|última etapa|primera etapa|tiene que estar en Pago/

const refrescar = (id: string): void => {
  revalidatePath(ficha(id))
  revalidatePath('/siniestros')
}

export async function denunciar(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const parte = texto(form, 'parte')
  const tipo = texto(form, 'tipo')
  const fecha = opcional(form, 'fecha')
  const hora = opcional(form, 'hora')
  if (!esUuid(parte) || !esTipoDeSiniestro(tipo) || (fecha !== null && !FECHA.test(fecha)) || (hora !== null && !HORA.test(hora))) {
    throw new Error('Faltan datos para denunciar el siniestro: cliente, tipo y una fecha válida.')
  }
  const pedida = opcional(form, 'poliza')
  const poliza = pedida !== null && esUuid(pedida) ? pedida : null
  // La póliza tiene que ser del cliente: un siniestro nunca se cuelga de la póliza de otro.
  if (poliza !== null) {
    const vista = await consultar(policy(principal, poliza, fechaDeHoy()))
    if (vista?.detail.holder?.partyId !== parte) throw new Error('La póliza elegida no es de ese cliente.')
  }
  const compania = opcional(form, 'compania')
  const id = await consultar(
    denunciarSiniestro(principal, {
      partyId: parte,
      policyId: poliza,
      insurerId: compania !== null && esUuid(compania) ? compania : null,
      eventType: tipo,
      risk: opcional(form, 'riesgo')?.slice(0, 100) ?? null,
      occurredOn: fecha,
      occurredTime: hora,
      location: opcional(form, 'lugar'),
      narrative: opcional(form, 'relato'),
      insuredStatement: opcional(form, 'relatoAsegurado'),
      claimNumber: opcional(form, 'numero'),
    }),
  )
  revalidatePath('/siniestros')
  redirect(ficha(id))
}

/** La casilla de un requisito: se guarda al tildar o destildar. */
export async function tildarRequisito(id: string, requisito: string, cumplido: boolean): Promise<Resultado> {
  const principal = await requireAdmitted()
  if (!esUuid(id) || !esUuid(requisito)) return { ok: false, error: 'No se encontró el requisito.' }
  try {
    await consultar(marcarRequisito(principal, requisito, cumplido))
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('siniestro: no se pudo marcar el requisito', error)
    return { ok: false, error: 'No se pudo guardar. Probá de nuevo.' }
  }
  refrescar(id)
  return { ok: true }
}

export async function noAplica(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  await consultar(marcarNoAplica(principal, texto(form, 'requisito'), texto(form, 'valor') === '1'))
  refrescar(id)
}

export async function agregarRequisitoAEtapa(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  const etapa = texto(form, 'etapa')
  const nombre = texto(form, 'nombre')
  if (!esEtapaDeSiniestro(etapa)) throw new Error('Etapa de siniestro desconocida.')
  if (nombre !== '') await consultar(agregarRequisito(principal, id, etapa, nombre.slice(0, 200)))
  refrescar(id)
}

export async function moverEtapa(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  const sentido = texto(form, 'sentido') === 'BACK' ? 'BACK' : 'NEXT'
  try {
    await consultar(moverEtapaSiniestro(principal, id, sentido))
  } catch (error) {
    const mensaje = error instanceof Error ? error.message : ''
    if (!AVISABLES.test(mensaje)) throw error
    conAviso(id, mensaje)
  }
  refrescar(id)
  redirect(ficha(id))
}

export async function cerrar(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  const resultado = texto(form, 'resultado')
  const montoEscrito = texto(form, 'monto')
  const monto = montoEscrito === '' ? null : leerPrima(montoEscrito)
  if (resultado === '') conAviso(id, 'contá cómo terminó el siniestro', '#cerrar')
  if (montoEscrito !== '' && monto === null) conAviso(id, 'el monto tiene que ser un número positivo, por ejemplo 850.000,50', '#cerrar')
  try {
    await consultar(cerrarSiniestro(principal, id, resultado.slice(0, 2000), monto))
  } catch (error) {
    const mensaje = error instanceof Error ? error.message : ''
    if (!AVISABLES.test(mensaje)) throw error
    conAviso(id, mensaje)
  }
  refrescar(id)
  redirect(ficha(id))
}

export async function cerrarSinTerminar(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  const motivo = texto(form, 'motivo')
  if (motivo === '') conAviso(id, 'contá por qué se cierra', '#cerrar')
  await consultar(cambiarEstadoGestion(principal, id, 'CERRADA', motivo.slice(0, 2000)))
  refrescar(id)
  redirect(ficha(id))
}

export async function reabrir(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  await consultar(cambiarEstadoGestion(principal, id, 'EN_CURSO', opcional(form, 'motivo')))
  refrescar(id)
}

/** Pasa el siniestro a juicio o mediación, o corrige sus datos. Uno cerrado se reabre. */
export async function pasarAJuicio(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  const desde = opcional(form, 'desde')
  const proxima = opcional(form, 'proxima')
  if (desde === null || !FECHA.test(desde) || (proxima !== null && !FECHA.test(proxima))) return conAviso(id, 'elegí una fecha válida para el juicio')
  await consultar(
    guardarJuicio(principal, id, {
      since: desde,
      lawyer: opcional(form, 'estudio')?.slice(0, 200) ?? null,
      fileNumber: opcional(form, 'expediente')?.slice(0, 100) ?? null,
      nextDate: proxima,
    }),
  )
  refrescar(id)
  redirect(ficha(id))
}

export async function sacarDeJuicio(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  await consultar(guardarJuicio(principal, id, null))
  refrescar(id)
  redirect(ficha(id))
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

export async function asignar(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  await consultar(asignarGestion(principal, id, opcional(form, 'responsable')))
  refrescar(id)
}

export async function tomar(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  await consultar(tomarGestion(principal, id))
  refrescar(id)
}

export async function anotar(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  const nota = texto(form, 'nota')
  if (nota !== '') await consultar(anotarGestion(principal, id, nota))
  refrescar(id)
}

/**
 * Un dato del siniestro editado en el lugar, con el lápiz: lee los datos guardados, cambia
 * sólo ese campo y guarda. Si el valor no sirve, la edición sigue abierta con el motivo.
 */
export async function editarDato(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  const campo = texto(form, 'campo')
  const valor = texto(form, 'valor')
  const nulo = valor === '' ? null : valor
  if (!esUuid(id)) return { ok: false, error: 'No se encontró el siniestro.' }
  const s = await consultar(siniestro(principal, id))
  if (s === null) return { ok: false, error: 'No se encontró el siniestro.' }
  const datos: ClaimData = {
    insurerId: s.insurerId,
    claimNumber: s.claimNumber,
    eventType: s.eventType,
    risk: s.risk,
    occurredOn: s.occurredOn,
    occurredTime: s.occurredTime,
    location: s.location,
    narrative: s.narrative,
    insuredStatement: s.insuredStatement,
    cause: s.cause,
    estimatedAmount: s.estimatedAmount,
    settledAmount: s.settledAmount,
    currency: s.currency,
    driveFolderUrl: s.driveFolderUrl,
  }
  const monto = (): string | null | undefined => (nulo === null ? null : (leerPrima(nulo) ?? undefined))
  let cambio: Partial<ClaimData>
  switch (campo) {
    case 'compania':
      if (nulo !== null && !esUuid(nulo)) return { ok: false, error: 'Elegí una compañía de la lista.' }
      cambio = { insurerId: nulo }
      break
    case 'numero':
      cambio = { claimNumber: nulo?.slice(0, 60) ?? null }
      break
    case 'tipo':
      if (nulo !== null && !esTipoDeSiniestro(nulo)) return { ok: false, error: 'Elegí un tipo de la lista.' }
      cambio = { eventType: nulo !== null && esTipoDeSiniestro(nulo) ? nulo : null }
      break
    case 'riesgo':
      cambio = { risk: nulo?.slice(0, 100) ?? null }
      break
    case 'fecha':
      if (nulo !== null && !FECHA.test(nulo)) return { ok: false, error: 'Elegí una fecha válida.' }
      cambio = { occurredOn: nulo }
      break
    case 'hora':
      if (nulo !== null && !HORA.test(nulo)) return { ok: false, error: 'Escribí la hora como 18:30.' }
      cambio = { occurredTime: nulo }
      break
    case 'lugar':
      cambio = { location: nulo?.slice(0, 300) ?? null }
      break
    case 'relato':
      cambio = { narrative: nulo?.slice(0, 5000) ?? null }
      break
    case 'relatoAsegurado':
      cambio = { insuredStatement: nulo?.slice(0, 5000) ?? null }
      break
    case 'causa':
      cambio = { cause: nulo?.slice(0, 500) ?? null }
      break
    case 'estimado':
    case 'liquidado': {
      const leido = monto()
      if (leido === undefined) return { ok: false, error: 'Escribí un número positivo, por ejemplo 850.000,50.' }
      cambio = campo === 'estimado' ? { estimatedAmount: leido } : { settledAmount: leido }
      break
    }
    case 'moneda':
      cambio = { currency: (nulo === 'USD' ? 'USD' : 'ARS') satisfies ClaimCurrency }
      break
    case 'carpeta': {
      const carpeta = carpetaDeSiniestro(nulo)
      if (carpeta === undefined) return { ok: false, error: 'Pegá la URL de una carpeta de Drive, como https://drive.google.com/drive/folders/…' }
      cambio = { driveFolderUrl: carpeta }
      break
    }
    default:
      return { ok: false, error: 'Ese dato no se puede editar.' }
  }
  try {
    await consultar(guardarDatosDeSiniestro(principal, id, { ...datos, ...cambio }))
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('siniestro: no se pudo guardar el dato', error)
    return { ok: false, error: 'No se pudo guardar. Probá de nuevo.' }
  }
  refrescar(id)
  return { ok: true }
}

// Interlocutores: alguien de la base (el cliente, sus contactos o un proveedor) o un nombre
// escrito a mano, de vuelta a la ficha del siniestro.
export async function sumarAlSiniestro(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  const rol = texto(form, 'rol')
  const nombre = texto(form, 'nombre')
  const parte = texto(form, 'parte')
  const partyId = esUuid(parte) ? parte : null
  if (!esRolDeInterlocutor(rol)) throw new Error('Falta el rol del interlocutor.')
  if (nombre === '' && partyId === null) conAviso(id, 'elegí al interlocutor de la base o escribí su nombre', '#interlocutores')
  await consultar(
    sumarInterlocutor(principal, id, {
      role: rol,
      partyId,
      name: nombre.slice(0, 200),
      contact: opcional(form, 'contacto')?.slice(0, 200) ?? null,
      assignedUserId: opcional(form, 'responsable'),
      pending: opcional(form, 'pendiente')?.slice(0, 300) ?? null,
    }),
  )
  refrescar(id)
}

export async function contactoDeHoy(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  await consultar(registrarContacto(principal, texto(form, 'interlocutor'), opcional(form, 'comentario'), undefined))
  refrescar(id)
}

export async function cambiarDeInterlocutor(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  await consultar(
    cambiarInterlocutor(principal, texto(form, 'interlocutor'), {
      pending: opcional(form, 'pendiente')?.slice(0, 300) ?? null,
      assignedUserId: opcional(form, 'responsable'),
    }),
  )
  refrescar(id)
}
