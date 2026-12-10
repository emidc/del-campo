import { descargarAdjunto } from '@del-campo/api'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** T-0073 — La descarga de un adjunto de un correo guardado: redirige a un enlace que vence en un minuto. */
export async function GET(request: Request, { params }: { readonly params: Promise<{ readonly id: string }> }): Promise<Response> {
  return descargarAdjunto(request, (await params).id)
}
