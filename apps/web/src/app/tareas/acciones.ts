'use server'

// T-0052 — Acciones de las tareas. Cada una vuelve a pasar por el guard de sesión y por
// `conDatos`: lo que la persona puede escribir lo decide RLS, no el formulario.

import type { AssignmentOrigin, Principal } from '@del-campo/api'
import {
  AVISOS_DE_AGENDA,
  agendarEnCalendar,
  asignarParte,
  cambiarEstadoTarea,
  cambiarGestionTarea,
  cambiarPrioridadTarea,
  cambiarSeguimientoTarea,
  cambiarVencimientoTarea,
  comentarTarea,
  contarAsignacion,
  crearProspecto,
  crearTarea,
  eliminarTarea,
  esEstadoDeTarea,
  esPrioridadDeTarea,
  esSeguimientoDeTarea,
  esUuid,
  buscarEmpresas,
  buscarPersonas,
  hacerAsignacion,
  isProspectOrigin,
  marcarTareaDeLaSemana,
  moverEnCalendar,
  pasarTarea,
  polizasParaTarea,
  quitarAsignacion,
  reabrirAsignacion,
  renombrarTarea,
  sumarClienteATarea,
  tarea as leerTarea,
} from '@del-campo/api'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'

import { errorDeAgenda } from '@/app/agenda/errores'
import type { Resultado } from '@/app/_componentes/Edicion'
import { fecha } from '@/lib/formato'
import { consultar, requireAdmitted } from '@/lib/sesion'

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
  const titulo = texto(form, 'titulo')
  const parte = texto(form, 'parte')
  const vence = opcional(form, 'vence')
  if (titulo === '' || parte === '' || (vence !== null && !FECHA.test(vence))) {
    throw new Error('Faltan datos para crear la tarea: título y cliente.')
  }
  const id = await consultar(
    crearTarea(principal, {
      title: titulo.slice(0, 200),
      partyId: parte,
      policyId: opcional(form, 'poliza'),
      serviceCaseId: opcional(form, 'gestion'),
      dueDate: vence,
      assignedUserId: opcional(form, 'responsable'),
      comment: opcional(form, 'comentario'),
    }),
  )
  revalidatePath('/tareas')
  redirect(`/tareas/${id}`)
}

export async function cambiarEstado(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  const estado = texto(form, 'estado')
  if (!esEstadoDeTarea(estado)) throw new Error('Estado de tarea desconocido.')
  await consultar(cambiarEstadoTarea(principal, id, estado, opcional(form, 'comentario')))
  revalidatePath(`/tareas/${id}`)
  revalidatePath('/tareas')
}

export async function pasar(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  await consultar(pasarTarea(principal, id, opcional(form, 'responsable'), opcional(form, 'comentario')))
  revalidatePath(`/tareas/${id}`)
  revalidatePath('/tareas')
}

export async function comentar(form: FormData): Promise<void> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  const comentario = texto(form, 'comentario')
  if (comentario !== '') await consultar(comentarTarea(principal, id, comentario))
  revalidatePath(`/tareas/${id}`)
  revalidatePath('/tareas')
}

// ── Ficha de la tarea: edición en el lugar, acciones del equipo y borrado ────────

const FALLO = 'No se pudo guardar. Probá de nuevo en un momento.'
const fallo = (mensaje: string): Resultado => ({ ok: false, error: mensaje })

/** Corre la escritura; un error inesperado se muestra en el formulario en vez de romper la página. */
const intentar = async (escritura: Promise<unknown>): Promise<boolean> => {
  try {
    await consultar(escritura)
    return true
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error // redirect y notFound de Next
    console.error('tarea: no se pudo guardar', error)
    return false
  }
}

const releer = (id: string): void => {
  revalidatePath(`/tareas/${id}`)
  revalidatePath('/tareas')
}

/** Relee la tarea, o las fichas donde puede estar la gestión. */
const releerOrigen = (origen: AssignmentOrigin): void => {
  if (origen.type === 'GESTION') for (const seccion of ['gestiones', 'siniestros', 'comercial']) revalidatePath(`/${seccion}/${origen.id}`)
  else revalidatePath(`/tareas/${origen.id}`)
  revalidatePath('/tareas')
}

/** Guarda el vencimiento y, si la tarea estaba en el Google Calendar de quien lo cambia, corre el evento. */
const cambiarVencimiento = async (principal: Principal, id: string, valor: string | null): Promise<Resultado> => {
  const antes = (await consultar(leerTarea(principal, id)))?.dueDate ?? null
  if (!(await intentar(cambiarVencimientoTarea(principal, id, valor)))) return fallo(FALLO)
  const movida = antes !== null && valor !== null && (await consultar(moverEnCalendar(principal, id, antes, valor)))
  releer(id)
  return movida ? { ok: true, aviso: `También se movió en tu Google Calendar al ${fecha(valor)}.` } : { ok: true }
}

/** Un dato de la ficha: estado, vencimiento, prioridad, seguimiento o responsable. */
export async function editarCampo(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  const campo = texto(form, 'campo')
  const valor = opcional(form, 'valor')
  if (!esUuid(id)) return fallo('No se encontró la tarea.')
  let escritura: Promise<unknown>
  switch (campo) {
    case 'estado':
      if (!esEstadoDeTarea(valor)) return fallo('Elegí un estado.')
      escritura = cambiarEstadoTarea(principal, id, valor, null)
      break
    case 'vencimiento':
      if (valor !== null && !FECHA.test(valor)) return fallo('La fecha no es válida.')
      return cambiarVencimiento(principal, id, valor)
    case 'prioridad':
      if (valor !== null && !esPrioridadDeTarea(valor)) return fallo('Elegí Alta, Media o Baja.')
      escritura = cambiarPrioridadTarea(principal, id, valor)
      break
    case 'seguimiento':
      if (valor !== null && !esSeguimientoDeTarea(valor)) return fallo('Elegí una etapa de seguimiento.')
      escritura = cambiarSeguimientoTarea(principal, id, valor)
      break
    case 'gestion':
      if (valor !== null && !esUuid(valor)) return fallo('Elegí una gestión de la lista.')
      escritura = cambiarGestionTarea(principal, id, valor)
      break
    case 'semana':
      escritura = marcarTareaDeLaSemana(principal, id, valor === '1')
      break
    case 'responsable':
      if (valor !== null && !esUuid(valor)) return fallo('Elegí un integrante.')
      escritura = pasarTarea(principal, id, valor, null)
      break
    default:
      return fallo('Ese campo no se edita.')
  }
  if (!(await intentar(escritura))) return fallo(FALLO)
  releer(id)
  return { ok: true }
}

/** El nombre de la tarea, editado desde el título de la ficha. */
export async function renombrar(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  const nombre = texto(form, 'nombre')
  if (!esUuid(id)) return fallo('No se encontró la tarea.')
  if (nombre === '') return fallo('El nombre no puede quedar vacío.')
  if (nombre.length > 200) return fallo('El nombre puede tener hasta 200 caracteres.')
  if (!(await intentar(renombrarTarea(principal, id, nombre)))) return fallo(FALLO)
  releer(id)
  return { ok: true }
}

/** Le pide a un integrante una parte de la tarea o de la gestión. */
export async function asignar(datos: { readonly origen: AssignmentOrigin; readonly persona: string; readonly que: string; readonly vence: string }): Promise<Resultado> {
  const principal = await requireAdmitted()
  const que = datos.que.trim()
  const vence = datos.vence === '' ? null : datos.vence
  if (!esUuid(datos.origen.id)) return fallo('No se encontró de qué es la asignación.')
  if (!esUuid(datos.persona)) return fallo('Elegí para quién es.')
  if (que === '') return fallo('Escribí qué hay que hacer.')
  if (vence !== null && !FECHA.test(vence)) return fallo('La fecha no es válida.')
  if (!(await intentar(asignarParte(principal, datos.origen, datos.persona, que.slice(0, 2000), vence)))) return fallo(FALLO)
  releerOrigen(datos.origen)
  return { ok: true }
}

/** La persona asignada marca su parte hecha, o la vuelve a pendiente. */
export async function marcarAsignacion(origen: AssignmentOrigin, asignacion: string, hecha: boolean): Promise<Resultado> {
  const principal = await requireAdmitted()
  if (!esUuid(origen.id) || !esUuid(asignacion)) return fallo('No se encontró la asignación.')
  if (!(await intentar(hecha ? hacerAsignacion(principal, asignacion) : reabrirAsignacion(principal, asignacion)))) {
    return fallo('No se pudo guardar. Sólo la persona asignada puede marcarla.')
  }
  releerOrigen(origen)
  return { ok: true }
}

export async function contarComoQuedo(origen: AssignmentOrigin, asignacion: string, comoQuedo: string): Promise<Resultado> {
  const principal = await requireAdmitted()
  if (!esUuid(origen.id) || !esUuid(asignacion)) return fallo('No se encontró la asignación.')
  if (comoQuedo.trim() === '') return fallo('Escribí cómo quedó.')
  if (!(await intentar(contarAsignacion(principal, asignacion, comoQuedo.slice(0, 2000))))) return fallo(FALLO)
  releerOrigen(origen)
  return { ok: true }
}

/** Quien pidió la asignación la quita, si todavía no se hizo. */
export async function quitarParte(origen: AssignmentOrigin, asignacion: string): Promise<Resultado> {
  const principal = await requireAdmitted()
  if (!esUuid(origen.id) || !esUuid(asignacion)) return fallo('No se encontró la asignación.')
  if (!(await intentar(quitarAsignacion(principal, asignacion)))) return fallo('No se pudo quitar. Puede que ya esté hecha.')
  releerOrigen(origen)
  return { ok: true }
}

/** Le carga el cliente a una tarea que se creó sin uno. */
export async function sumarCliente(tarea: string, parte: string): Promise<Resultado> {
  const principal = await requireAdmitted()
  if (!esUuid(tarea) || !esUuid(parte)) return fallo('Elegí el cliente de la lista.')
  if (!(await intentar(sumarClienteATarea(principal, tarea, parte)))) {
    return fallo('No se pudo sumar el cliente. Tiene que poder verlo quien lleva la tarea.')
  }
  releer(tarea)
  return { ok: true }
}

export async function eliminar(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const id = texto(form, 'id')
  if (!esUuid(id)) return fallo('No se encontró la tarea.')
  if (!(await intentar(eliminarTarea(principal, id)))) return fallo('No se pudo eliminar. La tarea sigue como estaba.')
  revalidatePath('/tareas')
  redirect('/tareas')
}

/**
 * La Nueva tarea del listado. El cliente es opcional y se elige en el mismo formulario; con
 * «Más campos» se cargan también estado, prioridad, seguimiento, póliza y tarea de la
 * semana. Si se pidió, se agenda en el Google Calendar de quien la crea.
 */
export async function crearDesdeListado(_previo: Resultado, form: FormData): Promise<Resultado> {
  const principal = await requireAdmitted()
  const titulo = texto(form, 'titulo')
  const parte = opcional(form, 'parte')
  const vence = opcional(form, 'vence')
  const responsable = opcional(form, 'responsable')
  const estado = opcional(form, 'estado') ?? 'PENDIENTE'
  const prioridad = opcional(form, 'prioridad')
  const seguimiento = opcional(form, 'seguimiento')
  const poliza = opcional(form, 'poliza')
  if (titulo === '') return fallo('Escribí qué hay que hacer.')
  if (parte !== null && !esUuid(parte)) return fallo('Elegí el cliente de la lista.')
  if (vence !== null && !FECHA.test(vence)) return fallo('La fecha no es válida.')
  if (responsable !== null && !esUuid(responsable)) return fallo('Elegí un responsable de la lista.')
  if (!esEstadoDeTarea(estado)) return fallo('Elegí un estado.')
  if (prioridad !== null && !esPrioridadDeTarea(prioridad)) return fallo('Elegí Alta, Media o Baja.')
  if (seguimiento !== null && !esSeguimientoDeTarea(seguimiento)) return fallo('Elegí una etapa de seguimiento.')
  if (poliza !== null && (parte === null || !esUuid(poliza))) return fallo('Elegí la póliza de la lista del cliente.')
  let id: string
  try {
    if (poliza !== null && parte !== null) {
      const delCliente = await consultar(polizasParaTarea(principal, parte))
      if (!delCliente.some((p) => p.policyId === poliza)) return fallo('Elegí la póliza de la lista del cliente.')
    }
    id = await consultar(
      crearTarea(principal, {
        title: titulo.slice(0, 200),
        partyId: parte,
        policyId: poliza,
        serviceCaseId: null,
        dueDate: vence,
        assignedUserId: responsable,
        comment: opcional(form, 'comentario'),
        status: estado,
        priority: prioridad,
        followUp: seguimiento,
        weekly: texto(form, 'semana') === '1',
      }),
    )
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('tarea: no se pudo crear', error)
    return fallo('No se pudo crear la tarea. Probá de nuevo en un momento.')
  }
  revalidatePath('/tareas')
  let destino = `/tareas/${id}`
  if (vence !== null && texto(form, 'agendar') === '1') {
    const hora = opcional(form, 'hora')
    const avisoPedido = Number(texto(form, 'aviso'))
    const resultado = await consultar(
      agendarEnCalendar(principal, {
        que: 'TAREA',
        id,
        fecha: vence,
        hora,
        aviso: AVISOS_DE_AGENDA.find((a) => a === avisoPedido) ?? null,
      }),
    ).catch(() => ({ estado: 'ERROR' as const }))
    if (resultado.estado !== 'AGENDADO' && resultado.estado !== 'ACTUALIZADO') {
      // La tarea quedó creada; la ficha avisa por qué no se agendó.
      destino += `?agenda=${resultado.estado}`
    }
  }
  redirect(destino)
}

export type TareaRapida =
  | { readonly ok: true; readonly id: string; readonly aviso: string }
  | { readonly ok: false; readonly error: string }

/** El alta en una línea de la lista: qué, para cuándo y si va a Google Calendar. Queda a nombre de quien la crea. */
export async function crearRapida(datos: { readonly titulo: string; readonly vence: string; readonly agendar: boolean }): Promise<TareaRapida> {
  const principal = await requireAdmitted()
  const titulo = datos.titulo.trim()
  const vence = datos.vence === '' ? null : datos.vence
  if (titulo === '') return { ok: false, error: 'Escribí qué hay que hacer.' }
  if (vence !== null && !FECHA.test(vence)) return { ok: false, error: 'La fecha no es válida.' }
  let id: string
  try {
    id = await consultar(
      crearTarea(principal, {
        title: titulo.slice(0, 200),
        partyId: null,
        policyId: null,
        serviceCaseId: null,
        dueDate: vence,
        assignedUserId: null,
        comment: null,
      }),
    )
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('tarea: no se pudo crear', error)
    return { ok: false, error: 'No se pudo crear la tarea. Probá de nuevo en un momento.' }
  }
  revalidatePath('/tareas')
  if (!datos.agendar || vence === null) return { ok: true, id, aviso: 'Tarea creada a tu nombre.' }
  const agenda = await consultar(agendarEnCalendar(principal, { que: 'TAREA', id, fecha: vence, hora: null, aviso: 1 })).catch(() => ({
    estado: 'ERROR' as const,
  }))
  return {
    ok: true,
    id,
    aviso:
      agenda.estado === 'AGENDADO' || agenda.estado === 'ACTUALIZADO'
        ? 'Tarea creada y guardada en tu Google Calendar.'
        : `Tarea creada, pero no se guardó en Google Calendar. ${errorDeAgenda(agenda.estado)}`,
  }
}

export interface PolizaParaElegir {
  readonly policyId: string
  readonly etiqueta: string
}

/** Las pólizas del cliente elegido, para «Más campos» de Nueva tarea. */
export async function polizasDelCliente(parte: string): Promise<PolizaParaElegir[]> {
  const principal = await requireAdmitted()
  if (!esUuid(parte)) return []
  try {
    const polizas = await consultar(polizasParaTarea(principal, parte))
    return polizas.map((p) => ({ policyId: p.policyId, etiqueta: `${p.policyNumber} · ${p.insurer}${p.current ? '' : ' (no vigente)'}` }))
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('tarea: no se pudo leer las pólizas del cliente', error)
    return []
  }
}

export interface ClienteSugerido {
  readonly partyId: string
  readonly displayName: string
  readonly detalle: string | null
}

export type ProspectoCreado =
  | { readonly ok: true; readonly cliente: ClienteSugerido }
  | { readonly ok: false; readonly error: string }

export interface DatosDeProspecto {
  readonly tipo: string
  readonly origen: string
  readonly nombre: string
  readonly apellido: string
}

/**
 * Alta rápida de un prospecto desde «Nueva tarea»: alcanza con el tipo, el origen y el
 * nombre. Devuelve el prospecto para dejarlo elegido como cliente de la tarea.
 */
export async function crearProspectoParaTarea(datos: DatosDeProspecto): Promise<ProspectoCreado> {
  const principal = await requireAdmitted()
  const { tipo, origen } = datos
  if (tipo !== 'PERSON' && tipo !== 'ORGANIZATION') return { ok: false, error: 'Elegí si es una empresa o una persona.' }
  if (!isProspectOrigin(origen)) return { ok: false, error: 'Elegí el origen del prospecto.' }
  const empresa = tipo === 'ORGANIZATION'
  const nombre = datos.nombre.trim().slice(0, 160)
  const apellido = empresa ? '' : datos.apellido.trim().slice(0, 80)
  try {
    const resultado = await consultar(
      crearProspecto(principal, {
        kind: tipo,
        origin: origen,
        name: nombre,
        lastName: apellido,
        identifier: '',
        phone: '',
        email: '',
        driveFolderUrl: '',
      }),
    )
    if (resultado.kind === 'invalid') return { ok: false, error: resultado.message }
    revalidatePath('/clientes')
    const visible = [nombre, apellido].filter((p) => p !== '').join(' ').replace(/\s+/g, ' ')
    return { ok: true, cliente: { partyId: resultado.partyId, displayName: visible, detalle: 'Prospecto' } }
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('tarea: no se pudo crear el prospecto', error)
    return { ok: false, error: 'No se pudo guardar el prospecto. Probá de nuevo en un momento.' }
  }
}

/** Personas y empresas que coinciden con lo que se va escribiendo. */
export async function clientesQueCoinciden(buscado: string): Promise<ClienteSugerido[]> {
  const principal = await requireAdmitted()
  const textoBuscado = buscado.trim().slice(0, 80)
  if (textoBuscado.length < 2) return []
  try {
    const [personas, empresas] = await consultar(
      Promise.all([buscarPersonas(principal, textoBuscado), buscarEmpresas(principal, textoBuscado)]),
    )
    return [
      ...empresas.map((e) => ({ partyId: e.partyId, displayName: e.displayName, detalle: e.cuit === null ? 'Empresa' : `CUIT ${e.cuit}` })),
      ...personas.map((p) => ({ partyId: p.partyId, displayName: p.displayName, detalle: p.dni === null ? null : `DNI ${p.dni}` })),
    ]
  } catch (error) {
    if (error instanceof Error && 'digest' in error) throw error
    console.error('tarea: no se pudo buscar clientes', error)
    return []
  }
}
