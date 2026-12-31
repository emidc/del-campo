// Toda escritura del MCP deja registrado qué agente la hizo, en la misma transacción que la
// escritura: si falla el registro, no queda la carga, y al revés (0064).

import type { AgentConnection, AgentDeclaration, AgentOutcome, Difference, RequestedRenewalMode } from '@del-campo/db'
import { driveFileId, recordAgentOperation } from '@del-campo/db'

import type { Conexion } from '../acceso/base.ts'
import { enTransaccion } from '../acceso/base.ts'
import { conDatos } from '../acceso/datos.ts'
import { sql } from '../db.ts'
import type { Principal } from '../session/admission.ts'
import type { Args } from './argumentos.ts'
import { texto } from './argumentos.ts'
import type { Herramienta } from './servidor.ts'
import { ErrorDeHerramienta } from './servidor.ts'

export interface ContextoDeEscritura {
  readonly principal: Principal
  /** Por dónde entró el agente: lo sabe el servidor. */
  readonly aplicacion: AgentConnection
  /** Sólo para tests: la conexión por la que corre `conDatos`. */
  readonly conexion?: Conexion
}

const PROPIEDADES_DEL_AGENTE = {
  agente: { type: 'string', description: 'Tu nombre como agente, por ejemplo Dot' },
  skill: { type: 'string', description: 'La skill con la que se hizo la carga' },
  version_skill: { type: 'string' },
  documento_origen: { type: 'string', description: 'Id o URL en Drive del archivo del que salieron los datos' },
  aprobado_por: { type: 'string', description: 'Quién aprobó los datos en la conversación' },
  ejecucion_id: { type: 'string', description: 'El mismo valor en todas las escrituras de una corrida' },
  modalidad: { type: 'string', enum: ['SUPERVISADA', 'AUTONOMA'], description: 'SUPERVISADA si una persona aprobó la carga; es el valor por defecto' },
} as const

const declarado = (a: Args, campo: string): string | null => {
  const valor = texto(a, campo)
  if (valor.length > 120) throw new ErrorDeHerramienta(`"${campo}" va hasta 120 caracteres.`)
  return valor === '' ? null : valor
}

const documentoDeOrigen = (a: Args): string | null => {
  const valor = texto(a, 'documento_origen')
  if (valor === '') return null
  const id = /^[\w-]{10,200}$/.test(valor) ? valor : driveFileId(valor)
  if (id === null || id.length > 200) throw new ErrorDeHerramienta('"documento_origen" es el id o la URL de un archivo de Drive.')
  return id
}

export const declaracionDelAgente = (a: Args): AgentDeclaration => {
  const modalidad = texto(a, 'modalidad').toUpperCase()
  if (modalidad !== '' && modalidad !== 'SUPERVISADA' && modalidad !== 'AUTONOMA')
    throw new ErrorDeHerramienta('"modalidad" es SUPERVISADA o AUTONOMA.')
  return {
    agentName: declarado(a, 'agente'),
    skillName: declarado(a, 'skill'),
    skillVersion: declarado(a, 'version_skill'),
    sourceDriveFileId: documentoDeOrigen(a),
    approvedBy: declarado(a, 'aprobado_por'),
    executionId: declarado(a, 'ejecucion_id'),
    executionMode: modalidad === 'AUTONOMA' ? 'AUTONOMA' : 'SUPERVISADA',
  }
}

/** Algo que se guardó distinto de lo pedido o que conviene revisar. */
export interface Advertencia {
  readonly codigo: string
  readonly detalle: string
}

/** Lo que hizo una escritura: qué se le responde al agente y qué queda en el registro. */
export interface Hecho {
  readonly respuesta: Readonly<Record<string, unknown>>
  readonly resultado: AgentOutcome
  readonly polizaId?: string
  readonly clienteId?: string
  readonly comentarioId?: string
  /** La tarea que se creó o se encontró, con la clave del hallazgo. */
  readonly tarea?: { readonly id: string | null; readonly clave: string }
  /** La modalidad de renovación que pidió el agente y la que quedó guardada. */
  readonly renovacion?: { readonly pedida: RequestedRenewalMode | null; readonly guardada: 'MANUAL' | 'AUTOMATIC' | null }
  readonly advertencias?: readonly Advertencia[]
  /** Sólo en un conflicto: en qué difiere lo pedido de lo que ya está guardado. */
  readonly diferencias?: readonly Difference[]
  /** Sólo se comprobó: no se escribió nada y no queda en el registro. */
  readonly soloComprobado?: true
}

interface Escritura<C extends ContextoDeEscritura> {
  readonly name: string
  readonly description: string
  readonly inputSchema: Readonly<Record<string, unknown>> & { readonly properties: Readonly<Record<string, unknown>> }
  /** Corre dentro de la transacción del registro: tiene que usar `contexto.conexion`. */
  readonly ejecutar: (contexto: C, argumentos: Args) => Promise<Hecho>
}

/** Una herramienta que escribe: acepta la declaración del agente y deja el registro. */
export const escritura = <C extends ContextoDeEscritura>(h: Escritura<C>): Herramienta<C> => ({
  name: h.name,
  description: h.description,
  soloLectura: false,
  inputSchema: { ...h.inputSchema, properties: { ...h.inputSchema.properties, ...PROPIEDADES_DEL_AGENTE } },
  ejecutar: async (c, a) => {
    const declaracion = declaracionDelAgente(a)
    return enTransaccion(c.conexion ?? sql(), async (tx) => {
      const hecho = await h.ejecutar({ ...c, conexion: tx }, a)
      if (hecho.soloComprobado === true)
        return { resultado: 'COMPROBADO', ...hecho.respuesta, advertencias: hecho.advertencias ?? [] }
      await conDatos(tx, c.principal, (datos) =>
        recordAgentOperation(datos, {
          ...declaracion,
          ...c.aplicacion,
          tool: h.name,
          outcome: hecho.resultado,
          policyId: hecho.polizaId ?? null,
          partyId: hecho.clienteId ?? null,
          commentId: hecho.comentarioId ?? null,
          renewalModeRequested: hecho.renovacion?.pedida ?? null,
          renewalModeSaved: hecho.renovacion?.guardada ?? null,
          taskId: hecho.tarea?.id ?? null,
          taskKey: hecho.tarea?.clave ?? null,
        }),
      )
      return {
        resultado: hecho.resultado,
        ya_existia: hecho.resultado === 'EXISTING',
        ...hecho.respuesta,
        advertencias: hecho.advertencias ?? [],
        ...(hecho.diferencias === undefined
          ? {}
          : { diferencias: hecho.diferencias.map((d) => ({ campo: d.field, existente: d.existing, pedido: d.requested })) }),
      }
    })
  },
})
