import { tareaDeCorreo } from '@del-campo/api'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Sincronización del correo (T-0073), cada 2 minutos. Fuera de la sesión del equipo: exige `CRON_SECRET`. */
export const GET = (request: Request): Promise<Response> => tareaDeCorreo(request)
