import type { CommercialRequirement, CommercialStage, OpportunityEvent, TeamMember } from '@del-campo/api'
import {
  COMMERCIAL_ANSWERED,
  COMMERCIAL_AUTOMATIC,
  COMMERCIAL_CHANNELS,
  COMMERCIAL_REQUIREMENTS,
  COMMERCIAL_STAGES,
  COMMERCIAL_STAGE_LABELS,
  antesDelVencimiento,
  carpetaDeGestion,
  commercialStage,
  correosDeGestion,
  diaMes,
  integrantesAsignables,
  integrantesDelEquipo,
  latestBatch,
  oportunidad,
  pasoSugerido,
  plantillaComercial,
  proximoContactoTras,
  proximoPasoComercial,
  sumarDias,
  tareas,
  tareasSugeridas,
  whatsappComercial,
} from '@del-campo/api'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { Anotador } from '@/app/_componentes/Anotador'
import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import { Cabecera } from '@/app/_componentes/Cabecera'
import { Conversacion } from '@/app/_componentes/Conversacion'
import { Desplegable, type OpcionDesplegable } from '@/app/_componentes/Desplegable'
import { CampoEditable } from '@/app/_componentes/Edicion'
import { IconoCheck } from '@/app/_componentes/Iconos'
import { Retrato, etiquetasDeIntegrantes } from '@/app/_componentes/Retrato'
import { AsignacionesDeGestion } from '@/app/tareas/AsignacionesDeGestion'
import { CarpetaDeDrive } from '@/app/gestiones/CarpetaDeDrive'
import { ListaDeTareas } from '@/app/tareas/ListaDeTareas'
import { fechaDeHoy } from '@/lib/criterios'
import { fecha, fechaHora } from '@/lib/formato'
import { consultar, requireAdmitted } from '@/lib/sesion'

import { CasillaDeRequisito } from '../../siniestros/CasillaDeRequisito'
import { cuandoFue, numeroDeWhatsapp } from '../../siniestros/senales'
import { anotar, asignar, editarPropuesta, guardarDato, noAplica, pausar, perder, reabrir, responder, retomar, tildar } from '../acciones'
import { AnotarContacto } from '../AnotarContacto'
import { MailComercial } from '../MailComercial'
import { MensajeDeWhatsapp } from '../MensajeDeWhatsapp'
import { CANALES, MOTIVOS_DE_PAUSA, MOTIVOS_DE_PERDIDA, ORIGENES, cuando, dias, enPausa } from '../senales'

export const dynamic = 'force-dynamic'

const R = COMMERCIAL_REQUIREMENTS

/** Qué se escribe en cada requisito que pide un dato. */
const AYUDAS: Readonly<Record<string, string>> = {
  [R.actual]: 'Compañía, o «no tiene»',
  [R.decide]: 'Nombre y cargo',
  [R.busca]: 'Precio que busca o qué no le gusta',
}

/** Lo que se cuenta en la historia; los requisitos y las etapas ya se ven arriba. */
const EN_LA_HISTORIA = new Set(['CONTACTO', 'NOTA', 'CIERRE', 'ESTADO', 'ACCION'])
const A_LA_VISTA = 4

const Opciones = ({ titulo, opciones, elegida }: { readonly titulo: string; readonly opciones: readonly string[]; readonly elegida?: string | undefined }) => (
  <fieldset className="opciones">
    <legend>{titulo}</legend>
    {opciones.map((o) => (
      <label key={o}>
        <input type="radio" name="motivo" value={o} required defaultChecked={o === elegida} />
        {o}
      </label>
    ))}
  </fieldset>
)

export default async function OportunidadPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ readonly id: string }>
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const principal = await requireAdmitted()
  const { id } = await params
  const pedidos = await searchParams
  const aviso = typeof pedidos.aviso === 'string' ? pedidos.aviso.slice(0, 300) : null
  const o = await consultar(oportunidad(principal, id))
  if (o === null) notFound()
  const [lote, asignables, equipo, susTareas, correos, carpeta] = await consultar(
    Promise.all([
      latestBatch(principal),
      integrantesAsignables(principal, id),
      integrantesDelEquipo(principal),
      tareas(principal, { serviceCaseId: id, includeDone: true }),
      correosDeGestion(principal, id),
      carpetaDeGestion(principal, id),
    ]),
  )
  const hoy = fechaDeHoy()
  const manana = sumarDias(hoy, 1)
  const cerrada = o.closedOn !== null
  const pausada = enPausa(o, hoy)
  const actual = commercialStage(o)
  const vista: CommercialStage = COMMERCIAL_STAGES.find((e) => e === pedidos.etapa) ?? actual
  const requisitosDe = (e: CommercialStage) => o.requirements.filter((r) => r.stage === e)
  const sugerido = pasoSugerido(o, hoy)
  const paso = proximoPasoComercial(o, hoy)
  const acordado = sugerido.urgente === null && o.nextStep !== null && o.nextStep !== sugerido.que
  const plantilla = pausada || cerrada ? null : sugerido.plantilla
  const antes = antesDelVencimiento(o, hoy)
  const dato = (nombre: string): string | null => o.requirements.find((r) => r.name === nombre)?.answer ?? null

  const porUsuario = new Map(equipo.map((i) => [i.userId, i]))
  const etiquetas = etiquetasDeIntegrantes(equipo)
  const nombreDe = (usuario: string): string => {
    const i = porUsuario.get(usuario)
    return i === undefined ? 'Integrante dado de baja' : (etiquetas.get(i) ?? i.name)
  }
  const opcionDe = (i: TeamMember): OpcionDesplegable => {
    const integrante = porUsuario.get(i.userId)
    return integrante === undefined
      ? { valor: i.userId, etiqueta: i.email }
      : { valor: i.userId, etiqueta: nombreDe(i.userId), retrato: { usuario: i.userId, conFoto: integrante.hasPhoto } }
  }

  const fechas = [
    { valor: manana, etiqueta: 'Mañana' },
    { valor: sumarDias(hoy, 3), etiqueta: 'En 3 días' },
    { valor: sumarDias(hoy, 7), etiqueta: 'En una semana' },
  ]
  // Con la propuesta enviada, el seguimiento se cuenta desde ese día.
  const enviada = actual === 'PROPUESTA' ? o.proposalSentOn : null
  const seguimiento = enviada === null ? undefined : [3, 7, 15].map((n) => sumarDias(enviada, n)).find((d) => d > hoy)
  const conSugerida =
    seguimiento === undefined || fechas.some((f) => f.valor === seguimiento)
      ? fechas
      : [{ valor: seguimiento, etiqueta: `${diaMes(seguimiento)}, sugerida` }, ...fechas]

  const oculto = <input type="hidden" name="id" value={o.id} />
  const quedoSinRespuesta = sugerido.urgente === 'SIN_RESPUESTA' ? 'Sin respuesta' : undefined
  const historia = o.events.filter((e) => EN_LA_HISTORIA.has(e.kind)).reverse()
  const etapaHecha = (e: CommercialStage): boolean => requisitosDe(e).every((r) => r.done)

  const requisito = (r: CommercialRequirement) => {
    const automatico = COMMERCIAL_AUTOMATIC.has(r.name)
    const pideDato = COMMERCIAL_ANSWERED.has(r.name) && !r.done
    return (
      <li key={`${r.id}-${String(r.done)}`} className={r.notApplicable ? 'requisito requisito--no-aplica' : r.done ? 'requisito requisito--hecho' : 'requisito'}>
        {r.notApplicable || automatico || pideDato ? (
          <span className="requisito__casilla">
            <input type="checkbox" checked={r.done} disabled aria-label={r.name} />
            <span className="requisito__nombre">{r.name}</span>
          </span>
        ) : (
          <CasillaDeRequisito siniestro={o.id} requisito={r.id} nombre={r.name} cumplido={r.done} bloqueada={cerrada} accion={tildar} />
        )}
        <span className="requisito__detalle">
          {r.answer === null ? null : (
            <span className="meta">
              {r.answer}
              {r.name === R.actual && o.currentPolicyEndsOn !== null ? `, vence el ${fecha(o.currentPolicyEndsOn)}` : ''}
            </span>
          )}
          {cerrada || automatico || (r.done && !r.notApplicable) ? null : (
            <form action={noAplica}>
              {oculto}
              <input type="hidden" name="requisito" value={r.id} />
              <input type="hidden" name="valor" value={r.notApplicable ? '0' : '1'} />
              <BotonEnviar className="boton-texto">{r.notApplicable ? 'Deshacer' : 'No aplica'}</BotonEnviar>
            </form>
          )}
        </span>
        {pideDato && !cerrada ? (
          <form action={guardarDato} className="requisito__dato">
            {oculto}
            <input type="hidden" name="requisito" value={r.id} />
            <input name="dato" required maxLength={200} aria-label={r.name} placeholder={AYUDAS[r.name]} />
            {r.name === R.actual ? <input name="vence" type="date" aria-label="Vencimiento de la póliza actual" title="Vencimiento de la póliza actual" /> : null}
            <BotonEnviar className="boton--secundario boton--chico">Guardar</BotonEnviar>
          </form>
        ) : null}
        {r.name === R.primerContacto && !r.done && !cerrada ? <p className="meta requisito__dato">Se cumple al enviar el mail o anotar un contacto</p> : null}
        {r.name === R.respuesta && !r.done && !cerrada && actual === 'PROPUESTA' ? (
          <form action={responder} className="requisito__dato">
            {oculto}
            <button type="submit" name="respuesta" value="ACEPTO" className="boton boton--secundario boton--chico">
              Aceptó
            </button>
            <button type="submit" name="respuesta" value="AJUSTE" className="boton boton--secundario boton--chico">
              Pide un ajuste
            </button>
          </form>
        ) : null}
      </li>
    )
  }

  const describir = (e: OpportunityEvent): string =>
    e.kind === 'CONTACTO' && e.channel !== null ? CANALES[e.channel] : e.kind === 'NOTA' ? 'Nota' : e.kind === 'ACCION' ? 'Asignación' : e.kind === 'CIERRE' ? 'Cerró la oportunidad' : 'Reabrió la oportunidad'
  const evento = (e: OpportunityEvent) => {
    const autor = porUsuario.get(e.authorUserId)
    return (
      <li key={e.id} className="actividad__hecho">
        {autor === undefined ? (
          <span className="actividad__punto" aria-hidden="true" />
        ) : (
          <Retrato usuario={autor.userId} nombre={autor.name} conFoto={autor.hasPhoto} tamano={28} />
        )}
        <div>
          <p className="actividad__linea">
            <strong>{nombreDe(e.authorUserId)}</strong> · {describir(e)} ·{' '}
            <time className="actividad__cuando" dateTime={e.createdAt} title={fechaHora(e.createdAt)}>
              {cuandoFue(e.createdAt, hoy)}
            </time>
          </p>
          {e.body === null ? null : <p className="actividad__cuerpo">{e.body}</p>}
          {e.nextStep === null || e.nextStep === o.nextStep ? null : (
            <p className="meta">
              Buscaba: {e.goal} · Seguía: {e.nextStep}
            </p>
          )}
        </div>
      </li>
    )
  }

  const tareaNueva = (titulo?: string): string => `/tareas/nueva?gestion=${o.id}${titulo === undefined ? '' : `&titulo=${encodeURIComponent(titulo)}`}`
  const sugerida = cerrada ? undefined : tareasSugeridas(o).find((t) => !susTareas.some((x) => x.title === t))
  const urgente = !cerrada && !pausada && (sugerido.urgente !== null || dias(o, hoy) < 0)

  return (
    <main className="envoltorio envoltorio--ancho siniestros comercial">
      <Cabecera lote={lote} email={principal.email} />
      <nav className="migas" aria-label="Migas de pan">
        <Link href={cerrada ? '/comercial?vista=historial' : '/comercial'}>Gestión comercial</Link>
        <span aria-hidden="true">›</span>
        <span>{o.partyName}</span>
      </nav>

      <header className="cabecera-siniestro">
        <div>
          <p className="antetitulo">{o.isProspect ? 'Prospecto' : 'Cliente actual'}</p>
          <h1>{o.partyName}</h1>
          <p className="cabecera-siniestro__enlaces">
            {cerrada ? <span className="chip">Cerrada</span> : <span className={`chip chip--etapa etapa-${actual}`}>{COMMERCIAL_STAGE_LABELS[actual]}</span>}
            <span>{o.coverage}</span>
            <Link href={`/parte/${o.partyId}`}>Ficha del cliente</Link>
          </p>
        </div>
        <div className="responsable-siniestro">
          <form action={asignar}>
            {oculto}
            <Desplegable
              name="responsable"
              etiqueta="Responsable"
              prefijo="Responsable"
              vacio="Sin responsable"
              valor={o.assignedUserId ?? ''}
              opciones={asignables.map(opcionDe)}
              enviarAlElegir
              variante="pastilla"
              alDerecha
            />
          </form>
        </div>
      </header>

      {aviso === null ? null : (
        <p className="estado estado--aviso" role="alert">
          {aviso}
        </p>
      )}

      <div className="ficha-siniestro">
        <div className="ficha-siniestro__principal">
          {cerrada ? (
            <section className="tarjeta proximo-paso" aria-labelledby="titulo-paso">
              <div>
                <h2 id="titulo-paso" className="proximo-paso__rotulo">
                  {o.result === 'GANADA' ? 'Ganada' : 'Perdida'} el {fecha(o.closedOn)}
                </h2>
                <p className="proximo-paso__que">{o.outcome}</p>
              </div>
              <form action={reabrir}>
                {oculto}
                <BotonEnviar className="boton--secundario boton--chico">Reabrir</BotonEnviar>
              </form>
            </section>
          ) : (
            <section className={urgente ? 'tarjeta proximo-paso proximo-paso--urgente' : 'tarjeta proximo-paso'} aria-labelledby="titulo-paso">
              <div>
                <h2 id="titulo-paso" className="proximo-paso__rotulo">
                  {pausada ? `En pausa hasta el ${fecha(o.nextContactOn)} · ${o.pauseReason ?? ''}` : `Próximo paso · ${cuando(o, hoy)}`}
                </h2>
                <p className="proximo-paso__que">{paso}</p>
                <p className="meta">
                  {sugerido.urgente === 'SIN_RESPUESTA'
                    ? `Van ${String(o.unanswered)} intentos sin respuesta desde la propuesta. ¿La pausás hasta una fecha o la cerrás?`
                    : [
                        o.goal !== null && sugerido.urgente === null ? `Para lograr: ${o.goal}` : null,
                        plantilla === null
                          ? acordado
                            ? null
                            : sugerido.detalle
                          : `Mail ${plantillaComercial(plantilla).para === 'CLIENTE' ? 'al cliente' : 'a la compañía'}: «${plantillaComercial(plantilla).nombre}»`,
                      ]
                        .filter((x) => x !== null)
                        .join(' · ')}
                </p>
              </div>
              {pausada ? (
                <form action={retomar}>
                  {oculto}
                  <BotonEnviar className="boton--chico">Retomar hoy</BotonEnviar>
                </form>
              ) : sugerido.urgente === 'COTIZACION_VENCIDA' ? (
                <form action={responder}>
                  {oculto}
                  <input type="hidden" name="respuesta" value="AJUSTE" />
                  <BotonEnviar className="boton--chico">Volver a cotizar</BotonEnviar>
                </form>
              ) : plantilla === null ? null : (
                <MailComercial oportunidad={o.id} boton="Revisar y enviar el mail" />
              )}
              {/* Se abre de a uno: comparten nombre. Con otra historia, vuelven cerrados. */}
              <div className="acciones-comerciales" key={o.events.length}>
                <details name="accion">
                  <summary>Anotar contacto</summary>
                  <AnotarContacto
                    id={o.id}
                    canales={COMMERCIAL_CHANNELS.map((c) => [c, CANALES[c]] as const)}
                    fechas={conSugerida}
                    elegida={seguimiento ?? sumarDias(hoy, 7)}
                    manana={manana}
                    objetivo={o.goal ?? ''}
                    proximo={sugerido.urgente === null ? sugerido.que : ''}
                  />
                </details>
                {sugerido.whatsapp === null || pausada ? null : (
                  <details name="accion">
                    <summary>Mandar WhatsApp</summary>
                    <MensajeDeWhatsapp
                      id={o.id}
                      motivo={sugerido.whatsapp}
                      texto={whatsappComercial(o, sugerido.whatsapp)}
                      numero={o.phone === null ? null : numeroDeWhatsapp(o.phone)}
                      fecha={proximoContactoTras(o, sugerido.whatsapp, hoy)}
                      manana={manana}
                    />
                  </details>
                )}
                {pausada ? null : (
                  <details name="accion">
                    <summary>Pausar</summary>
                    <form action={pausar} className="contacto">
                      {oculto}
                      <Opciones titulo="Motivo" opciones={MOTIVOS_DE_PAUSA} elegida={quedoSinRespuesta} />
                      <label>
                        Retomar el
                        <input type="date" name="fecha" required min={manana} defaultValue={antes ?? sumarDias(hoy, 60)} />
                      </label>
                      {antes === null ? null : <p className="meta">Sugerido: 60 días antes de que venza su póliza actual.</p>}
                      <BotonEnviar className="boton--chico">Pausar</BotonEnviar>
                    </form>
                  </details>
                )}
                <details name="accion">
                  <summary>Cerrar como perdida</summary>
                  <form action={perder} className="contacto">
                    {oculto}
                    <Opciones titulo="Por qué no avanzó" opciones={MOTIVOS_DE_PERDIDA} elegida={quedoSinRespuesta} />
                    <label>
                      Volver a ofrecerle el (opcional)
                      <input type="date" name="fecha" min={manana} />
                    </label>
                    {antes === null ? null : <p className="meta">Buena fecha para volver: {fecha(antes)}, 60 días antes de que venza su póliza actual.</p>}
                    <BotonEnviar className="boton--chico">Cerrar la oportunidad</BotonEnviar>
                  </form>
                </details>
              </div>
            </section>
          )}

          <section className="tarjeta" aria-labelledby="etapas">
            <h2 id="etapas">Etapas</h2>
            <ol className="pasos" aria-label="Etapas de la oportunidad">
              {COMMERCIAL_STAGES.map((e, i) => {
                const reqs = requisitosDe(e)
                const hechos = reqs.filter((r) => r.done).length
                const hecha = etapaHecha(e)
                const clase = hecha ? 'paso paso--hecho' : e === actual ? (cerrada ? 'paso paso--cerrado' : 'paso paso--actual') : 'paso'
                return (
                  <li key={e} className={`${clase} etapa-${e}${e === vista ? ' paso--visto' : ''}`}>
                    <Link
                      href={e === actual ? `/comercial/${o.id}` : `/comercial/${o.id}?etapa=${e}`}
                      aria-current={e === actual && !cerrada ? 'step' : undefined}
                      aria-label={`${COMMERCIAL_STAGE_LABELS[e]}: ${String(hechos)} de ${String(reqs.length)} requisitos${hecha ? ', hecha' : ''}${e === vista ? ', se muestran sus requisitos' : ''}`}
                      scroll={false}
                    >
                      <span className="paso__punto" aria-hidden="true">
                        {hecha ? <IconoCheck /> : i + 1}
                      </span>
                      <span className="paso__nombre">{COMMERCIAL_STAGE_LABELS[e]}</span>
                      <span className="paso__cuenta">
                        {hechos}/{reqs.length}
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ol>
            <div className={`etapa-vista etapa-${vista}`}>
              <h3>
                Requisitos de {COMMERCIAL_STAGE_LABELS[vista]}
                {vista === actual && !cerrada ? <span className="chip chip--etapa">Etapa actual</span> : null}
              </h3>
              <ul className="requisitos">{requisitosDe(vista).map(requisito)}</ul>
            </div>
          </section>

          <section className="tarjeta" aria-labelledby="historia">
            <h2 id="historia">Historia</h2>
            <Anotador accion={anotar} id={o.id} ayuda="Escribí una nota. No cambia el próximo contacto." />
            {historia.length === 0 ? <p className="meta">Todavía no hay contactos.</p> : <ol className="actividad">{historia.slice(0, A_LA_VISTA).map(evento)}</ol>}
            {historia.length <= A_LA_VISTA ? null : (
              <details>
                <summary>Ver {historia.length - A_LA_VISTA} más</summary>
                <ol className="actividad">{historia.slice(A_LA_VISTA).map(evento)}</ol>
              </details>
            )}
          </section>

          {correos.hilos.length === 0 ? null : (
            <details className="tarjeta" id="correos">
              <summary>
                <h2 style={{ display: 'inline' }}>Correos</h2>{' '}
                <span className="meta">
                  {correos.hilos.length} {correos.hilos.length === 1 ? 'hilo' : 'hilos'}
                </span>
              </summary>
              <Conversacion correos={correos.correos} hilos={new Map(correos.hilos.map((h) => [h.id, h.titulo]))} cuenta={principal.email} />
            </details>
          )}
        </div>

        <aside className="ficha-siniestro__lateral">
          <section className="tarjeta" aria-labelledby="titulo-datos">
            <h2 id="titulo-datos">Datos</h2>
            <dl className="kv kv--siniestro">
              {[
                ['Decide', dato(R.decide)],
                ['Hoy tiene', dato(R.actual) === null ? null : `${dato(R.actual) ?? ''}${o.currentPolicyEndsOn === null ? '' : `, vence el ${fecha(o.currentPolicyEndsOn)}`}`],
                ['Cambiaría por', dato(R.busca)],
                ['Origen', ORIGENES[o.origin]],
                ['Propuesta enviada', o.proposalSentOn === null ? null : fecha(o.proposalSentOn)],
              ].map(([etiqueta, valor]) =>
                valor === null ? null : (
                  <div key={etiqueta} style={{ display: 'contents' }}>
                    <dt>{etiqueta}</dt>
                    <dd>{valor}</dd>
                  </div>
                ),
              )}
              {cerrada || COMMERCIAL_STAGES.indexOf(actual) < 2 ? null : (
                <>
                  <CampoEditable etiqueta="Qué se le propone" valor={o.proposal ?? ''} largo={500} accion={editarPropuesta} ocultos={{ id: o.id, campo: 'propuesta' }}>
                    {o.proposal ?? <span className="sin-cargar">Compañía, suma y premio</span>}
                  </CampoEditable>
                  {o.proposalSentOn === null ? null : (
                    <CampoEditable etiqueta="Válida hasta" valor={o.proposalValidUntil ?? ''} tipo="date" accion={editarPropuesta} ocultos={{ id: o.id, campo: 'validez' }}>
                      {o.proposalValidUntil === null ? <span className="sin-cargar">Sin cargar</span> : fecha(o.proposalValidUntil)}
                    </CampoEditable>
                  )}
                </>
              )}
              <CarpetaDeDrive gestion={o.id} url={carpeta} />
            </dl>
          </section>

          <section className="tarjeta" aria-labelledby="titulo-tareas">
            <div className="encabezado-tarjeta">
              <h2 id="titulo-tareas">Tareas</h2>
              {cerrada ? null : (
                <Link className="encabezado-tarjeta__accion" href={tareaNueva()}>
                  + Nueva tarea
                </Link>
              )}
            </div>
            {susTareas.length === 0 ? null : <ListaDeTareas tareas={susTareas} equipo={equipo} hoy={hoy} />}
            {sugerida === undefined ? (
              susTareas.length === 0 ? <p className="meta">Sin tareas.</p> : null
            ) : (
              <p className="meta">
                Podría servir: <Link href={tareaNueva(sugerida)}>{sugerida}</Link>
              </p>
            )}
          </section>

          <AsignacionesDeGestion principal={principal} gestion={o.id} equipo={equipo} asignables={asignables} hoy={hoy} cerrada={cerrada} />
        </aside>
      </div>
    </main>
  )
}
