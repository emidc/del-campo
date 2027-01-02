// T-0062 — El borde HTTP del servidor MCP: token → persona → herramientas.

import type { AgentConnection } from '@del-campo/db'

import type { Conexion } from '../acceso/base.ts'
import { auditar } from '../acceso/base.ts'
import { sql } from '../db.ts'
import type { ContextoMcp } from './herramientas.ts'
import { HERRAMIENTAS_DE_LECTURA, HERRAMIENTAS_MCP, INSTRUCCIONES_DE_LECTURA, INSTRUCCIONES_MCP } from './herramientas.ts'
import type { OpcionesMcp } from './servidor.ts'
import { atenderMcp } from './servidor.ts'
import type { Principal } from '../session/admission.ts'
import { sessionConfig } from '../session/config.ts'
import type { PedidoDeAutorizacion } from './oauth.ts'
import { RUTA_MCP_LECTURA, accesoDe, emitirCodigo, noAutorizado } from './oauth.ts'
import type { TitularDeToken } from './tokens.ts'
import {
  crearTokenMcp,
  resolverTokenMcp,
  resolverUsuarioMcp,
  revocarTokenMcp,
  tokenMcpVigente,
  usuarioIdDe,
} from './tokens.ts'

/** Atiende `/api/mcp/<token>`. Un token desconocido o revocado responde 404, sin cuerpo. */
export const mcpBrokerOs = async (request: Request, token: string): Promise<Response> => {
  const titular = await resolverTokenMcp(sql(), token)
  if (titular === null) return new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } })
  return atender(request, titular, { connection: 'TOKEN', connectedApp: null })
}

/** Atiende `/api/mcp` con `Authorization: Bearer`, el token que entrega el inicio de sesión OAuth. */
export const mcpBrokerOsOauth = async (request: Request): Promise<Response> => {
  const acceso = await accesoDe(request, sessionConfig().secret)
  const titular = acceso === null ? null : await resolverUsuarioMcp(sql(), acceso.usuarioId)
  if (acceso === null || titular === null) return noAutorizado(request)
  return atender(request, titular, { connection: 'OAUTH', connectedApp: acceso.app })
}

/**
 * Atiende `/api/mcp/lectura`: el mismo inicio de sesión que `/api/mcp`, pero las escrituras no
 * existen en esta dirección. El token no distingue una de otra: sirve en las dos.
 */
export const mcpBrokerOsLectura = async (
  request: Request,
  /** Sólo para tests. */
  conexion: Conexion = sql(),
): Promise<Response> => {
  const acceso = await accesoDe(request, sessionConfig().secret)
  const titular = acceso === null ? null : await resolverUsuarioMcp(conexion, acceso.usuarioId)
  if (acceso === null || titular === null) return noAutorizado(request, RUTA_MCP_LECTURA)
  return atender(request, titular, { connection: 'OAUTH', connectedApp: acceso.app }, SOLO_LECTURA, conexion)
}

/** La persona en sesión autorizó al agente: la dirección de vuelta, con el código. */
export const autorizarAgente = async (principal: Principal, pedido: PedidoDeAutorizacion): Promise<string> =>
  emitirCodigo(pedido, await usuarioIdDe(sql(), principal), sessionConfig().secret)

type Oferta = Pick<OpcionesMcp<ContextoMcp>, 'nombre' | 'instrucciones' | 'herramientas'>

const COMPLETA: Oferta = { nombre: 'broker-os', instrucciones: INSTRUCCIONES_MCP, herramientas: HERRAMIENTAS_MCP }
const SOLO_LECTURA: Oferta = {
  nombre: 'broker-os-lectura',
  instrucciones: INSTRUCCIONES_DE_LECTURA,
  herramientas: HERRAMIENTAS_DE_LECTURA,
}

const atender = (
  request: Request,
  titular: TitularDeToken,
  aplicacion: AgentConnection,
  oferta: Oferta = COMPLETA,
  conexion: Conexion = sql(),
): Promise<Response> =>
  atenderMcp<ContextoMcp>(
    {
      ...oferta,
      version: '0.1.0',
      alLlamar: (contexto, herramienta, resultado) =>
        auditar(conexion, {
          actor: contexto.usuarioId,
          origen: 'mcp',
          accion: `mcp.${herramienta}`,
          tipoObjeto: null,
          idObjeto: null,
          resultado,
          motivo: null,
        }),
    },
    { ...titular, aplicacion },
    request,
  )

/** Lo que usa la pantalla "Conectar un agente": generar, revocar y consultar el token propio. */
export const generarTokenMcp = (principal: Principal): Promise<string> => crearTokenMcp(sql(), principal)
export const quitarTokenMcp = (principal: Principal): Promise<void> => revocarTokenMcp(sql(), principal)
export const tokenMcpDesde = (principal: Principal): Promise<Date | null> => tokenMcpVigente(sql(), principal)
