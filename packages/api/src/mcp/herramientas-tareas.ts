// Las tareas del equipo para un agente: a quién asignar, qué hay pendiente y crear una. Son
// las mismas tareas de la app, con sus permisos. Cuándo crear una, con qué prioridad y para
// quién lo decide la skill del agente: acá no hay reglas de negocio ni nombres.

import type { TaskFilter, TaskPriority, TaskStatus, TaskSummary } from '@del-campo/db'
import {
  TASK_PRIORITIES,
  TASK_STATUSES,
  claimTaskFinding,
  cleanTaskKey,
  createTask,
  getTask,
  isDate,
  listPartyPolicyOptions,
  listTaskBackgrounds,
  listTasks,
  listTeamMembers,
  policyHolder,
} from '@del-campo/db'

import type { Conexion } from '../acceso/base.ts'
import type { Ejecutor } from '../acceso/datos.ts'
import { conDatos } from '../acceso/datos.ts'
import { sql } from '../db.ts'
import type { Args } from './argumentos.ts'
import { texto } from './argumentos.ts'
import type { ContextoDeEscritura } from './registro.ts'
import { escritura } from './registro.ts'
import type { Herramienta } from './servidor.ts'
import { ErrorDeHerramienta } from './servidor.ts'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const TOPE = 50
const ESTADOS_DE_BUSQUEDA = ['ABIERTAS', 'TODAS', ...TASK_STATUSES] as const

const conexion = (c: ContextoDeEscritura): Conexion => c.conexion ?? sql()

const idOpcional = (a: Args, campo: string): string | null => {
  const valor = texto(a, campo)
  if (valor === '') return null
  if (!UUID.test(valor)) throw new ErrorDeHerramienta(`"${campo}" no es un id válido.`)
  return valor.toLowerCase()
}

const idsOpcionales = (a: Args, campo: string): string[] | null => {
  const valor = a[campo]
  if (valor === undefined || valor === null) return null
  if (!Array.isArray(valor) || valor.length === 0 || valor.length > TOPE) throw new ErrorDeHerramienta(`"${campo}" es una lista de 1 a ${String(TOPE)} ids.`)
  return valor.map((id: unknown) => {
    if (typeof id !== 'string' || !UUID.test(id)) throw new ErrorDeHerramienta(`"${campo}" tiene un id que no es válido.`)
    return id.toLowerCase()
  })
}

const obligatorio = (a: Args, campo: string, tope: number): string => {
  const valor = texto(a, campo)
  if (valor === '') throw new ErrorDeHerramienta(`Falta "${campo}".`)
  if (valor.length > tope) throw new ErrorDeHerramienta(`"${campo}" va hasta ${String(tope)} caracteres.`)
  return valor
}

/** La dirección de la ficha. Sin la variable (en los tests), sólo la ruta. */
const enlace = (id: string): string => `${(process.env.VS01_BASE_URL ?? '').trim().replace(/\/+$/, '')}/tareas/${id}`

const enRespuesta = (t: TaskSummary) => ({
  tarea_id: t.id,
  enlace: enlace(t.id),
  titulo: t.title,
  estado: t.status,
  prioridad: t.priority,
  vencimiento: t.dueDate,
  responsable: t.assignedUserId === null ? null : { responsable_id: t.assignedUserId, nombre: t.assignedName },
  cliente: t.partyId === null ? null : { cliente_id: t.partyId, nombre: t.partyName },
  poliza: t.policyId === null ? null : { poliza_id: t.policyId, numero: t.policyNumber },
  creada: t.createdAt,
  cerrada: t.doneAt,
})

const listarResponsables: Herramienta<ContextoDeEscritura> = {
  name: 'listar_responsables',
  description: 'Lista los integrantes activos del equipo, con el id que pide crear_tarea en responsable_id.',
  soloLectura: true,
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  ejecutar: async (c) => {
    const equipo = await conDatos(conexion(c), c.principal, (tx) => listTeamMembers(tx))
    return { responsables: equipo.map((i) => ({ responsable_id: i.userId, nombre: i.name })) }
  },
}

const buscarTareas: Herramienta<ContextoDeEscritura> = {
  name: 'buscar_tareas',
  description:
    'Busca tareas del equipo, las creadas a mano y las de un agente. Usarla antes de crear_tarea, por póliza o cliente, para no ' +
    'pedir dos veces lo mismo: crear_tarea reconoce las que creó un agente con la misma clave, pero no las creadas a mano. ' +
    'Con tarea_ids relee en una sola llamada las que ya conocés: una que falta en la respuesta se eliminó o no cumple los otros ' +
    'filtros. Sin "estado" devuelve las abiertas, salvo con tarea_ids, que las devuelve en cualquier estado; HECHA son las ' +
    'cerradas. comentario es el que se escribió al crearla, ultimo_comentario lo último que alguien escribió en ella y clave, el ' +
    `hallazgo que la motivó si la creó un agente. Devuelve hasta ${String(TOPE)}; con hay_mas en true, afinar los filtros.`,
  soloLectura: true,
  inputSchema: {
    type: 'object',
    properties: {
      tarea_ids: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: TOPE, description: `Hasta ${String(TOPE)} ids de tareas` },
      cliente_id: { type: 'string' },
      poliza_id: { type: 'string' },
      responsable_id: { type: 'string', description: 'De listar_responsables' },
      estado: { type: 'string', enum: ESTADOS_DE_BUSQUEDA },
      texto: { type: 'string', description: 'Parte del título, del comentario, del cliente o del número de póliza' },
    },
    additionalProperties: false,
  },
  ejecutar: async (c, a) => {
    const [cliente, poliza, responsable] = [idOpcional(a, 'cliente_id'), idOpcional(a, 'poliza_id'), idOpcional(a, 'responsable_id')]
    const ids = idsOpcionales(a, 'tarea_ids')
    const estado = texto(a, 'estado').toUpperCase() || (ids === null ? 'ABIERTAS' : 'TODAS')
    if (!(ESTADOS_DE_BUSQUEDA as readonly string[]).includes(estado))
      throw new ErrorDeHerramienta(`"estado" es uno de: ${ESTADOS_DE_BUSQUEDA.join(', ')}.`)
    const filtro: TaskFilter = {
      ...(ids === null ? {} : { ids }),
      ...(cliente === null ? {} : { partyId: cliente }),
      ...(poliza === null ? {} : { policyId: poliza }),
      ...(responsable === null ? {} : { assignedUserId: responsable }),
      ...(estado === 'TODAS' ? { includeDone: true } : estado === 'ABIERTAS' ? {} : { status: estado as TaskStatus }),
      text: texto(a, 'texto'),
      limit: TOPE + 1,
    }
    return conDatos(conexion(c), c.principal, async (tx) => {
      const encontradas = await listTasks(tx, filtro)
      const tareas = encontradas.slice(0, TOPE)
      const origen = await listTaskBackgrounds(tx, tareas.map((t) => t.id))
      return {
        tareas: tareas.map((t) => {
          const o = origen.get(t.id)
          return { ...enRespuesta(t), comentario: o?.comment ?? null, ultimo_comentario: t.lastNote, clave: o?.key ?? null, agente: o?.agentName ?? null }
        }),
        hay_mas: encontradas.length > TOPE,
      }
    })
  },
}

/** El cliente y la póliza de la tarea. Con póliza y sin cliente, el cliente es su tomador. */
const vinculos = async (tx: Ejecutor, cliente: string | null, poliza: string | null): Promise<{ partyId: string | null; policyId: string | null }> => {
  if (cliente !== null) {
    const [existe] = await tx<{ id: string }[]>`select id from party where id = ${cliente}`
    if (existe === undefined) throw new ErrorDeHerramienta('No existe un cliente con ese id.')
  }
  if (poliza === null) return { partyId: cliente, policyId: null }
  const tomador = await policyHolder(tx, poliza)
  if (tomador === null) throw new ErrorDeHerramienta('No existe una póliza con ese id.')
  if (cliente === null || cliente === tomador) return { partyId: tomador, policyId: poliza }
  if (!(await listPartyPolicyOptions(tx, cliente)).some((p) => p.policyId === poliza))
    throw new ErrorDeHerramienta('La póliza no es de ese cliente. Sin cliente_id, la tarea queda en el tomador de la póliza.')
  return { partyId: cliente, policyId: poliza }
}

const crearTarea = escritura<ContextoDeEscritura>({
  name: 'crear_tarea',
  description:
    'Crea una tarea pendiente para una persona del equipo, que la ve en Mis tareas. No modifica pólizas ni clientes ni envía ' +
    'mails. Antes, buscar_tareas por la póliza o el cliente. "clave" nombra el hallazgo con pocas palabras y siempre igual, ' +
    'como la define la skill: vencimiento, importes-endoso-5. Para la misma póliza (o el mismo cliente, si no hay póliza) y la misma ' +
    'clave, si ya hay una tarea abierta no crea otra y la devuelve con resultado EXISTING. Si la última se cerró o se eliminó, ' +
    'tampoco crea: devuelve CONFLICT, con la tarea anterior si se cerró. Si después de revisarla el problema sigue, repetir ' +
    'el pedido con volver_a_crear en true. Hallazgos distintos de una misma póliza llevan claves distintas.',
  inputSchema: {
    type: 'object',
    properties: {
      titulo: { type: 'string', description: 'Qué hay que hacer, hasta 200 caracteres' },
      comentario: { type: 'string', description: 'El detalle: qué dice Broker OS, qué dice el documento y qué corregir. Hasta 2000 caracteres' },
      responsable_id: { type: 'string', description: 'De listar_responsables' },
      clave: { type: 'string', description: 'El hallazgo, hasta 80 caracteres. No incluir fecha ni ejecución' },
      cliente_id: { type: 'string', description: 'Si se manda poliza_id puede faltar: queda el tomador' },
      poliza_id: { type: 'string' },
      prioridad: { type: 'string', enum: TASK_PRIORITIES },
      vencimiento: { type: 'string', description: 'AAAA-MM-DD' },
      volver_a_crear: { type: 'boolean', description: 'Sólo después de un CONFLICT, si el problema sigue' },
    },
    required: ['titulo', 'comentario', 'responsable_id', 'clave'],
    additionalProperties: false,
  },
  ejecutar: async (c, a) => {
    const title = obligatorio(a, 'titulo', 200)
    const comment = obligatorio(a, 'comentario', 2000)
    const responsable = idOpcional(a, 'responsable_id')
    if (responsable === null) throw new ErrorDeHerramienta('Falta "responsable_id": usar un id de listar_responsables.')
    const clave = cleanTaskKey(texto(a, 'clave'))
    if (clave === null) throw new ErrorDeHerramienta('Falta "clave" o es demasiado larga: pocas palabras que nombren el hallazgo, como "vencimiento".')
    const prioridad = texto(a, 'prioridad').toUpperCase()
    if (prioridad !== '' && !(TASK_PRIORITIES as readonly string[]).includes(prioridad))
      throw new ErrorDeHerramienta(`"prioridad" es ${TASK_PRIORITIES.join(', ')}.`)
    const vencimiento = texto(a, 'vencimiento')
    if (vencimiento !== '' && !isDate(vencimiento)) throw new ErrorDeHerramienta('"vencimiento" tiene que ser AAAA-MM-DD.')
    const [cliente, poliza] = [idOpcional(a, 'cliente_id'), idOpcional(a, 'poliza_id')]

    return conDatos(conexion(c), c.principal, async (tx) => {
      if (!(await listTeamMembers(tx)).some((i) => i.userId === responsable))
        throw new ErrorDeHerramienta('El responsable no existe, está inactivo o no se le pueden asignar tareas. No se creó la tarea: usar un id de listar_responsables.')
      const { partyId, policyId } = await vinculos(tx, cliente, poliza)
      const anterior = await claimTaskFinding(tx, { key: clave, policyId, partyId })
      const comun = { ...(policyId === null ? {} : { polizaId: policyId }), ...(partyId === null ? {} : { clienteId: partyId }) }

      const leer = async (id: string) => {
        const t = await getTask(tx, id)
        if (t === null) throw new Error('la tarea no se pudo leer')
        return enRespuesta(t)
      }
      if (anterior?.taskId != null && anterior.status !== 'HECHA')
        return { ...comun, respuesta: { ...(await leer(anterior.taskId)), clave }, resultado: 'EXISTING', tarea: { id: anterior.taskId, clave } }
      if (anterior !== null && a.volver_a_crear !== true) {
        const cerrada = anterior.taskId === null ? null : await leer(anterior.taskId)
        return {
          ...comun,
          respuesta: {
            clave,
            tarea_anterior: cerrada,
            mensaje:
              cerrada === null
                ? 'Ya hubo una tarea por este hallazgo y una persona la eliminó. No se creó otra. Si el problema sigue, repetir con volver_a_crear en true.'
                : 'Ya hubo una tarea por este hallazgo y está hecha. No se creó otra. Si el problema sigue, repetir con volver_a_crear en true.',
          },
          resultado: 'CONFLICT',
          tarea: { id: anterior.taskId, clave },
        }
      }
      const id = await createTask(tx, {
        title,
        partyId,
        policyId,
        serviceCaseId: null,
        dueDate: vencimiento === '' ? null : vencimiento,
        assignedUserId: responsable,
        comment,
        priority: prioridad === '' ? null : (prioridad as TaskPriority),
      })
      return { ...comun, respuesta: { ...(await leer(id)), clave }, resultado: 'CREATED', tarea: { id, clave } }
    })
  },
})

export const HERRAMIENTAS_TAREAS: readonly Herramienta<ContextoDeEscritura>[] = [listarResponsables, buscarTareas, crearTarea]
