import { RUTA_MCP_LECTURA, metadatosDelRecurso } from '@del-campo/api'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** RFC 9728 de `/api/mcp/lectura` (ver next.config.ts). */
export const GET = (request: Request): Response => metadatosDelRecurso(request, RUTA_MCP_LECTURA)
