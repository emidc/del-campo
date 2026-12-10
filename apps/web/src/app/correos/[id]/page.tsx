import { ESTADOS_DE_GESTION, TIPOS_DE_GESTION, gestiones, hiloDeCorreo, integrantesDelEquipo, latestBatch, sugerirGestion } from '@del-campo/api'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import { Cabecera } from '@/app/_componentes/Cabecera'
import { Conversacion } from '@/app/_componentes/Conversacion'
import { EliminarConDialogo, TituloEditable } from '@/app/_componentes/Edicion'
import { etiquetasDeIntegrantes } from '@/app/_componentes/Retrato'
import { instante } from '@/lib/formato'
import { consultar, requireAdmitted } from '@/lib/sesion'

import { agrupar, quitar, renombrar } from './acciones'
import { Vincular } from './Vincular'

export const dynamic = 'force-dynamic'

const AVISOS: Readonly<Record<string, string>> = {
  tema: 'Guardado.',
  guardado: 'Guardado en Broker OS y con la etiqueta en Gmail. Revisá el cliente y el tema.',
  'guardado-sin-etiqueta':
    'Guardado en Broker OS, pero sin la etiqueta en Gmail: reconectá tu Gmail desde Comunicación para que la próxima vez quede. Revisá el cliente y el tema.',
  error: 'No se pudo guardar el tema. Probá de nuevo en un momento.',
}

/**
 * T-0073 — Un hilo de correo guardado: su conversación entera, el cliente al que pertenece y
 * el tema bajo el que se ve en la ficha (una gestión del cliente o el propio hilo).
 */
export default async function HiloDeCorreoPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ readonly id: string }>
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const principal = await requireAdmitted()
  const { id } = await params
  const avisoPedido = (await searchParams).aviso
  const aviso = typeof avisoPedido === 'string' ? AVISOS[avisoPedido] : undefined
  const [lote, hilo, integrantes] = await consultar(Promise.all([latestBatch(principal), hiloDeCorreo(principal, id), integrantesDelEquipo(principal)]))
  if (hilo === null) notFound()
  const delCliente =
    hilo.partyId === null ? [] : await consultar(gestiones(principal, { onlyMine: false, includeClosed: true, partyId: hilo.partyId }))
  const sugerida =
    hilo.gestionId === null ? sugerirGestion({ titulo: hilo.titulo, asunto: hilo.asunto, textos: hilo.correos.map((c) => c.propio) }, delCliente) : null
  const elegida = hilo.gestionId ?? sugerida ?? ''
  const nombres = new Map([...etiquetasDeIntegrantes(integrantes)].map(([integrante, etiqueta]) => [integrante.userId, etiqueta]))
  const nombre = (userId: string): string => nombres.get(userId) ?? 'alguien del equipo'
  const gestionSugerida = delCliente.find((g) => g.id === sugerida)

  return (
    <main className="envoltorio">
      <Cabecera lote={lote} email={principal.email} />
      <nav className="migas" aria-label="Migas de pan">
        {hilo.partyId === null ? (
          <Link href="/comunicacion#por-vincular">Correos por vincular</Link>
        ) : (
          <Link href={`/parte/${hilo.partyId}?seccion=comunicacion&canal=correo`}>{hilo.partyName ?? 'Cliente'}</Link>
        )}
        <span aria-hidden="true">›</span>
        <span>{hilo.titulo}</span>
      </nav>
      <header className="encabezado">
        <div>
          <p className="antetitulo">Correo</p>
          <TituloEditable titulo={hilo.titulo} etiqueta="Título del tema" accion={renombrar} ocultos={{ id: hilo.id }} />
          <div className="chips">
            <span className="chip">{hilo.correos.length === 1 ? '1 correo' : `${String(hilo.correos.length)} correos`}</span>
            {hilo.partyId === null ? <span className="chip">Por vincular</span> : null}
          </div>
        </div>
        <div className="fila">
          <EliminarConDialogo boton="Quitar de Broker OS" titulo="¿Quitar este hilo de Broker OS?" accion={quitar} ocultos={{ id: hilo.id }}>
            <p>
              Para un hilo marcado por error. Se borran de Broker OS sus correos y no se vuelve a copiar. En Gmail se le saca la etiqueta «Broker
              OS» a quien lo marcó; el correo no se borra.
            </p>
          </EliminarConDialogo>
        </div>
      </header>

      {aviso === undefined ? null : (
        <p className="estado" role="status">
          {aviso}
        </p>
      )}

      <section className="tarjeta ficha-datos">
        <dl className="kv">
          <dt>Cliente</dt>
          <dd>
            {hilo.partyId === null ? (
              <p className="meta">
                Broker OS no reconoció a ningún cliente por las direcciones del hilo. Si cargás el correo del remitente en la ficha del
                cliente, los próximos hilos se vinculan solos.
              </p>
            ) : (
              <Link className="nombre" href={`/parte/${hilo.partyId}?seccion=comunicacion&canal=correo`}>
                {hilo.partyName ?? 'sin nombre'}
              </Link>
            )}{' '}
            <Vincular hilo={hilo.id} boton={hilo.partyId === null ? 'Vincular a un cliente' : 'Cambiar de cliente'} />
          </dd>

          {hilo.partyId === null ? null : (
            <>
              <dt>Tema</dt>
              <dd>
                <form action={agrupar} className="fila">
                  <input type="hidden" name="hilo" value={hilo.id} />
                  <select name="gestion" defaultValue={elegida} aria-label="Tema del hilo">
                    <option value="">Este hilo solo, con su título</option>
                    {delCliente.map((g) => (
                      <option key={g.id} value={g.id}>
                        {`${g.title} · ${TIPOS_DE_GESTION[g.kind]} · ${ESTADOS_DE_GESTION[g.status]}${g.id === sugerida ? ' (sugerida)' : ''}`}
                      </option>
                    ))}
                  </select>
                  <BotonEnviar className="boton boton--chico">Guardar</BotonEnviar>
                  <Link className="boton boton--secundario boton--chico" href={`/gestiones/nueva?parte=${hilo.partyId}`}>
                    Nueva gestión
                  </Link>
                </form>
                {hilo.gestionId !== null ? (
                  <p className="meta">
                    Se ve en la ficha bajo la gestión <Link href={`/gestiones/${hilo.gestionId}#correos`}>{hilo.gestionTitulo}</Link>, junto
                    con sus otros correos.
                  </p>
                ) : gestionSugerida === undefined ? null : (
                  <p className="meta">Parece de la gestión «{gestionSugerida.title}». Si es así, confirmalo con Guardar.</p>
                )}
              </dd>
            </>
          )}

          <dt>Marcado por</dt>
          <dd>{hilo.marcas.length === 0 ? '—' : hilo.marcas.map((m) => `${nombre(m.userId)} (${instante(m.en)})`).join(', ')}</dd>

          {hilo.vinculadoEn === null ? null : (
            <>
              <dt>Vinculado</dt>
              <dd>
                {hilo.vinculadoPor === null
                  ? `Por Broker OS, por las direcciones del hilo (${instante(hilo.vinculadoEn)})`
                  : `Por ${nombre(hilo.vinculadoPor)} (${instante(hilo.vinculadoEn)})`}
              </dd>
            </>
          )}
        </dl>
      </section>

      <section className="tarjeta">
        <h2>Conversación</h2>
        <Conversacion correos={hilo.correos} cuenta={principal.email} />
      </section>
    </main>
  )
}
