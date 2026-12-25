import { mcpBrokerOsLectura } from '@del-campo/api'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * El servidor MCP de sólo lectura: el mismo inicio de sesión que `/api/mcp`, con las lecturas y
 * nada más. No admite el token personal en la URL.
 */
const atender = (request: Request): Promise<Response> => mcpBrokerOsLectura(request)

export { atender as DELETE, atender as GET, atender as POST }
