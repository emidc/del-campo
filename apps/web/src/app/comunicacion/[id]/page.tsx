import { randomUUID } from 'node:crypto'

import {
  MAX_REPLY_LENGTH,
  MENSAJE_DE_RESPUESTA,
  ORIGENES_DE_PROSPECTO,
  PROSPECT_ORIGINS,
  clientes,
  conversacion,
  esResultadoDeRespuesta,
  latestBatch,
} from '@del-campo/api'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import { Cabecera } from '@/app/_componentes/Cabecera'
import { Refresco } from '@/app/comunicacion/Refresco'
import { responder, vincular } from '@/app/comunicacion/acciones'
import { avisosDeEntregas, contacto } from '@/app/comunicacion/etiquetas'
import { Mensaje, claveDeMensaje as clave } from '@/app/comunicacion/Mensaje'
import { instante } from '@/lib/formato'
import { consultar, requireAdmitted } from '@/lib/sesion'

import { NuevoProspecto } from './NuevoProspecto'
import { PlantillaDeSeguimiento } from './PlantillaDeSeguimiento'

export const dynamic = 'force-dynamic'

/** Cuántos clientes se ofrecen para vincular; con más, hay que afinar la búsqueda. */
const TOPE_DE_CANDIDATOS = 8

const VINCULO: Readonly<Record<string, string>> = {
  vinculado: 'Vinculada. El teléfono quedó cargado en la ficha del cliente.',
  prospecto: 'Prospecto creado con este teléfono. La conversación ya aparece en su ficha.',
  inexistente: 'No se pudo vincular: la conversación o el cliente no existen.',
  'sin-telefono': 'Este contacto no tiene teléfono visible: no se puede vincular.',
}


export default async function ConversacionPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ readonly id: string }>
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const principal = await requireAdmitted()
  const { id: crudo } = await params
  if (!/^[1-9]\d{0,15}$/.test(crudo)) notFound()
  const [lote, c] = await consultar(Promise.all([latestBatch(principal), conversacion(principal, Number(crudo))]))
  if (c === null) notFound()
  const { hilo } = c
  const parametros = await searchParams
  const r = parametros.r
  const vinculo = typeof parametros.v === 'string' ? (VINCULO[parametros.v] ?? null) : null
  const buscado = (typeof parametros.cliente === 'string' ? parametros.cliente : '').trim().slice(0, 100)
  const sinIdentificar = c.clientes.length === 0 && hilo.canReply
  const candidatos =
    sinIdentificar && buscado !== ''
      ? (await consultar(Promise.all([clientes(principal, 'ORGANIZATION', buscado), clientes(principal, 'PERSON', buscado)]))).flatMap(
          (lista) => lista.clients,
        )
      : []
  const resultado = typeof r === 'string' && esResultadoDeRespuesta(r) ? r : null
  const titulo = c.clientes[0]?.name ?? hilo.label.profileName ?? contacto({ profileName: null, waIdLast4: hilo.label.waIdLast4, bsuid: hilo.label.bsuid })

  const impedimento = !hilo.canReply
    ? 'Este contacto no tiene teléfono visible: no se le puede responder desde acá.'
    : !c.envioConfigurado
      ? 'El envío de WhatsApp todavía no está configurado en Broker OS.'
      : !hilo.window.open
        ? hilo.window.closesAt === null
          ? 'Todavía no escribió: sólo se le puede mandar la plantilla de seguimiento. Cuando responda, se abre la ventana de 24 h para escribirle.'
          : `La ventana de 24 h se cerró el ${instante(hilo.window.closesAt)}: sólo se le puede mandar la plantilla de seguimiento. Cuando responda, se vuelve a abrir.`
        : null
  // Con la ventana cerrada, la plantilla de seguimiento reemplaza al texto libre.
  const conPlantilla = hilo.canReply && c.envioConfigurado && !hilo.window.open

  return (
    <main className="envoltorio">
      <Cabecera lote={lote} email={principal.email} />
      <Refresco />
      <nav className="migas" aria-label="Migas de pan">
        <Link href="/comunicacion">Comunicación</Link>
        <span aria-hidden="true">›</span>
        <span>{titulo}</span>
      </nav>
      <header className="encabezado">
        <div>
          <p className="antetitulo">WhatsApp</p>
          <h1>{titulo}</h1>
          <div className="chips">
            <span className="chip">{contacto({ profileName: hilo.label.profileName, waIdLast4: hilo.label.waIdLast4, bsuid: hilo.label.bsuid })}</span>
            {hilo.waId === null ? null : (
              <details className="numero-completo">
                <summary>Ver número completo</summary>
                <a href={`tel:+${hilo.waId}`}>+{hilo.waId}</a>
              </details>
            )}
            {c.clientes.length === 0 ? (
              <span className="chip">Sin identificar</span>
            ) : (
              c.clientes.map((cliente) => (
                <Link className="chip" key={cliente.partyId} href={`/parte/${cliente.partyId}`}>
                  {cliente.prospect ? 'Prospecto' : 'Cliente'}: {cliente.name}
                </Link>
              ))
            )}
            <span className="chip" title="Cualquiera del equipo puede responder esta conversación">
              Aviso a: {c.avisaA?.name ?? 'nadie del equipo'}
            </span>
          </div>
        </div>
      </header>
      {vinculo === null ? null : (
        <p className={parametros.v === 'vinculado' || parametros.v === 'prospecto' ? 'estado' : 'estado estado--aviso'} role="status">
          {vinculo}
        </p>
      )}
      {sinIdentificar ? (
        <section className="tarjeta" style={{ marginTop: 14 }}>
          <h2>¿Es un cliente?</h2>
          <p className="meta">Ningún cliente tiene cargado este teléfono. Buscalo y elegilo: el teléfono queda guardado en su ficha y la conversación aparece ahí.</p>
          <form className="filtro" method="get" role="search">
            <label className="sr" htmlFor="cliente">
              Buscar cliente
            </label>
            <input id="cliente" name="cliente" type="search" defaultValue={buscado} placeholder="Nombre, CUIT o DNI" required />
            <button type="submit" className="boton boton--secundario">
              Buscar
            </button>
          </form>
          {buscado === '' ? null : candidatos.length === 0 ? (
            <p className="meta">Ningún cliente coincide con «{buscado}».</p>
          ) : (
            <ul className="lista">
              {candidatos.slice(0, TOPE_DE_CANDIDATOS).map((cliente) => (
                <li key={cliente.partyId} className="contacto">
                  <div>
                    <Link className="nombre" href={`/parte/${cliente.partyId}`}>
                      {cliente.displayName}
                    </Link>
                    <p className="meta">
                      {[cliente.kind === 'ORGANIZATION' ? 'Empresa' : 'Persona', cliente.cuit === null ? null : `CUIT ${cliente.cuit}`, cliente.dni === null ? null : `DNI ${cliente.dni}`]
                        .filter((dato) => dato !== null)
                        .join(' · ')}
                    </p>
                  </div>
                  <form action={vincular}>
                    <input type="hidden" name="id" value={hilo.id} />
                    <input type="hidden" name="cliente" value={cliente.partyId} />
                    <BotonEnviar className="boton--chico">Es este cliente</BotonEnviar>
                  </form>
                </li>
              ))}
            </ul>
          )}
          {candidatos.length > TOPE_DE_CANDIDATOS ? (
            <p className="meta">Hay {candidatos.length - TOPE_DE_CANDIDATOS} más. Escribí más del nombre para afinar.</p>
          ) : null}
          <h3 style={{ marginTop: 18 }}>¿Es alguien nuevo?</h3>
          <p className="meta">Crealo como prospecto: queda con este teléfono y la conversación aparece en su ficha.</p>
          <NuevoProspecto
            conversacion={hilo.id}
            nombreDePerfil={hilo.label.profileName ?? ''}
            origenes={PROSPECT_ORIGINS.map((o) => ({ valor: o, etiqueta: ORIGENES_DE_PROSPECTO[o] }))}
          />
        </section>
      ) : c.clientes.length === 0 ? (
        <p className="meta">Este contacto no muestra su teléfono, así que no se puede vincular con un cliente.</p>
      ) : null}
      {avisosDeEntregas(c.entregas).map((aviso) => (
        <p className="estado estado--aviso" key={aviso}>
          {aviso}
        </p>
      ))}

      <section className="tarjeta hilo" aria-label="Mensajes">
        {hilo.items.length === 0 ? <p className="meta">Sin mensajes.</p> : null}
        {hilo.items.map((item, n) => (
          <Mensaje key={clave(item, n)} item={item} />
        ))}
      </section>

      <h2>Responder</h2>
      {resultado === null ? null : (
        <p className={resultado === 'sent' ? 'estado' : 'estado estado--aviso'} role="status">
          {MENSAJE_DE_RESPUESTA[resultado]}
        </p>
      )}
      {impedimento !== null ? (
        <>
          <p className="estado">{impedimento}</p>
          {conPlantilla ? <PlantillaDeSeguimiento conversacion={hilo.id} clave={randomUUID()} seguimiento={c.seguimiento} /> : null}
        </>
      ) : (
        <form action={responder} className="buscador">
          <input type="hidden" name="id" value={hilo.id} />
          <input type="hidden" name="clave" value={randomUUID()} />
          <div className="campo" style={{ gridColumn: '1 / -1' }}>
            <label htmlFor="mensaje">Mensaje</label>
            <textarea id="mensaje" name="mensaje" rows={3} maxLength={MAX_REPLY_LENGTH} required />
            {hilo.window.closesAt === null ? null : <p className="meta">Se puede responder hasta el {instante(hilo.window.closesAt)}.</p>}
          </div>
          <div className="acciones">
            <BotonEnviar>Enviar por WhatsApp</BotonEnviar>
          </div>
        </form>
      )}
    </main>
  )
}
