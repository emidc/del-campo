import { volverDeGoogle } from '@del-campo/api'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * La vuelta de Google al conectar una casilla (T-0073). La ruta que hay que registrar en el
 * cliente OAuth del proyecto interno es exactamente `/api/correo/google/callback`.
 */
export const GET = (request: Request): Promise<Response> => volverDeGoogle(request)
