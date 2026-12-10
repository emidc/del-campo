import { conectarCorreo } from '@del-campo/api'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** «Conectar mi Gmail» (T-0073): lleva a Google con la cuenta de quien está en sesión. */
export const GET = (request: Request): Promise<Response> => conectarCorreo(request)
