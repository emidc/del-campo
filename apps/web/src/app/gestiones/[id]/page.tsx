import type { QuoteOption, ServiceCaseEvent, ServiceCaseRequirement, TeamMember } from '@del-campo/api'
import {
  ESTADOS_DE_GESTION,
  ESTADOS_DE_PROPUESTA,
  ETAPAS_DE_BAJA,
  ETAPAS_DE_CAUCION,
  ETAPAS_DE_RENOVACION,
  QUOTE_CURRENCIES,
  RENEWAL_CHECK_REQUIREMENT,
  RENEWAL_STAGES,
  SURETY_RELEASE_STAGES,
  SURETY_REQUIREMENTS,
  SURETY_STAGES,
  TIPOS_DE_GESTION,
  bajaDeCaucion,
  companiasActivas,
  controlDePoliza,
  correosDeGestion,
  datosDeGarantia,
  formatQuotePremium,
  gestion,
  integrantesAsignables,
  integrantesDelEquipo,
  latestBatch,
  proximoPasoDeRenovacion,
  tareas,
  todayInMendoza,
} from '@del-campo/api'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'

import { Actividad } from '@/app/_componentes/Actividad'
import { CorreosVinculados } from '@/app/_componentes/CorreosVinculados'
import { CuerpoDeNota } from '@/app/_componentes/CuerpoDeNota'
import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import { Cabecera } from '@/app/_componentes/Cabecera'
import { Desplegable, type OpcionDesplegable } from '@/app/_componentes/Desplegable'
import { CampoEditable, TituloEditable } from '@/app/_componentes/Edicion'
import { IconoReloj } from '@/app/_componentes/Iconos'
import { Retrato, etiquetasDeIntegrantes } from '@/app/_componentes/Retrato'
import {
  anotar,
  asignar,
  cerrar,
  editarVencimiento,
  elegir,
  esperar,
  iniciarBaja,
  pedirACompania,
  reabrir,
  renombrar,
  requisitoDeCaucionNoAplica,
  requisitoNoAplica,
  responderCotizacion,
  tildarRequisitoDeCaucion,
  tildarRequisitoDeRenovacion,
  tomar,
} from '@/app/gestiones/acciones'
import { AsignacionesDeGestion } from '@/app/tareas/AsignacionesDeGestion'
import { ListaDeTareas } from '@/app/tareas/ListaDeTareas'
import { fecha, fechaHora } from '@/lib/formato'
import { consultar, requireAdmitted } from '@/lib/sesion'

import { ESPERAS, cuandoFue, esperaDe } from '../../siniestros/senales'
import { masBaratas, vencimientoDe } from '../senales'
import { DatosDeGarantia } from './DatosDeGarantia'
import { EtapasConRequisitos } from './EtapasConRequisitos'
import { ProximoPaso } from './ProximoPaso'
import { ProximoPasoDeCaucion } from './ProximoPasoDeCaucion'

export const dynamic = 'force-dynamic'

/** Quién mueve la gestión, con palabras cortas para la barra, como en Siniestros. */
const MUEVE = [
  ['NOS_TOCA', 'Nosotros'],
  ['COMPANIA', 'Compañía'],
  ['CLIENTE', 'Cliente'],
] as const

/** Eventos cuyo texto ya va en la línea: no se repite en un globo. */
const SIN_CUERPO = new Set(['ASIGNACION', 'ETAPA', 'REQUISITO', 'PROPUESTA', 'INTERLOCUTOR', 'ACCION'])

const CHIP_DE_VENCIMIENTO = {
  VENCIDA: 'chip chip--plazo chip--vencido',
  POR_VENCER: 'chip chip--plazo chip--por-vencer',
  EN_FECHA: 'chip chip--plazo',
} as const

/** Ejemplo para «¿Cómo terminó?», según el tipo de gestión. */
const EJEMPLO_DE_CIERRE: Readonly<Record<string, string>> = {
  ENDOSO: 'Por ejemplo: la compañía emitió el endoso y se lo mandamos al cliente',
  COTIZACION: 'Por ejemplo: eligió la propuesta de Alfa y se emitió la póliza',
  RENOVACION: 'Por ejemplo: renovó con la misma compañía',
  RECLAMO_COMPANIA: 'Por ejemplo: la compañía devolvió la diferencia',
  FACTURACION: 'Por ejemplo: se refacturó la cuota',
  BAJA_CAUCION: 'Por ejemplo: llegó el endoso, se lo mandamos al cliente y no quedan facturas posteriores',
  CAUCION: 'Por ejemplo: se entregó la póliza; o no se hizo por precio, rechazo de la compañía o falta de respuesta',
}

/** Las propuestas: primero la elegida y las que cotizaron (más barata primero, por moneda), después las pedidas y las que no cotizan. */
const RANGO: Readonly<Record<QuoteOption['status'], number>> = { ELEGIDA: 0, COTIZADA: 1, PEDIDA: 2, DECLINADA: 3 }
const ordenDePropuestas = (opciones: readonly QuoteOption[]): QuoteOption[] =>
  [...opciones].sort(
    (a, b) =>
      RANGO[a.status] - RANGO[b.status] ||
      a.currency.localeCompare(b.currency) ||
      Number(a.premium ?? Infinity) - Number(b.premium ?? Infinity) ||
      a.insurerName.localeCompare(b.insurerName),
  )

export default async function GestionPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ readonly id: string }>
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const principal = await requireAdmitted()
  const { id } = await params
  const { aviso: avisoPedido, etapa: etapaPedida } = await searchParams
  const aviso = typeof avisoPedido === 'string' ? avisoPedido.slice(0, 300) : null
  const [lote, g, asignables, equipo, companias, tareasDeLaGestion, correos] = await consultar(
    Promise.all([
      latestBatch(principal),
      gestion(principal, id),
      integrantesAsignables(principal, id),
      integrantesDelEquipo(principal),
      companiasActivas(principal),
      tareas(principal, { serviceCaseId: id, includeDone: true }),
      correosDeGestion(principal, id),
    ]),
  )
  if (g === null) notFound()
  // Los siniestros tienen su propia ficha, con etapas, requisitos e interlocutores.
  if (g.kind === 'SINIESTRO') redirect(`/siniestros/${g.id}`)
  if (g.kind === 'COMERCIAL') redirect(`/comercial/${g.id}`)
  const enControl = g.kind === 'RENOVACION' && proximoPasoDeRenovacion(g)?.requisito?.nombre === RENEWAL_CHECK_REQUIREMENT
  const control = enControl ? await consultar(controlDePoliza(principal, id)) : null
  const esBaja = g.kind === 'BAJA_CAUCION'
  const [garantia, baja] = g.kind === 'CAUCION' || esBaja ? await consultar(Promise.all([datosDeGarantia(principal, id), bajaDeCaucion(principal, id)])) : [null, null]
  const entregada = g.requirements.some((r) => r.name === SURETY_REQUIREMENTS.entrega && r.doneAt !== null && !r.notApplicable)
  // El día en Argentina: después de las 21 h, en UTC ya es mañana.
  const hoy = todayInMendoza()
  const cerrada = g.status === 'CERRADA'
  const abierta = !cerrada
  const espera = esperaDe(g.status)
  const vence = vencimientoDe(g, hoy)
  const textoAviso = aviso === null ? null : `${aviso.charAt(0).toUpperCase()}${aviso.slice(1)}.`

  // Nombres en vez de correos: el equipo por correo y por usuario.
  const porCorreo = new Map(equipo.map((i) => [i.email, i]))
  const porUsuario = new Map(equipo.map((i) => [i.userId, i]))
  const etiquetas = etiquetasDeIntegrantes(equipo)
  const nombreDe = (correo: string | null): string => {
    if (correo === null) return 'Integrante dado de baja'
    const integrante = porCorreo.get(correo)
    return integrante === undefined ? correo : (etiquetas.get(integrante) ?? integrante.name)
  }
  const opcionDe = (i: Pick<TeamMember, 'userId' | 'email'>): OpcionDesplegable => {
    const integrante = porUsuario.get(i.userId)
    return integrante === undefined
      ? { valor: i.userId, etiqueta: i.email }
      : {
          valor: i.userId,
          etiqueta: etiquetas.get(integrante) ?? integrante.name,
          retrato: { usuario: integrante.userId, conFoto: integrante.hasPhoto },
        }
  }
  const responsableActual = asignables.find((i) => i.email === g.assignedEmail)?.userId ?? ''
  const alta = g.events.find((e) => e.kind === 'ALTA')

  /** Qué hizo, en minúscula después del nombre. */
  const describir = (e: ServiceCaseEvent): string => {
    switch (e.kind) {
      case 'ALTA':
        return 'creó la gestión'
      case 'NOTA':
        return 'anotó'
      case 'CIERRE':
        return 'cerró la gestión'
      case 'ASIGNACION':
        return e.body === null || e.body === 'sin responsable' ? 'la dejó sin responsable' : `se la asignó a ${nombreDe(e.body)}`
      case 'ETAPA':
      case 'REQUISITO':
      case 'PROPUESTA':
      case 'INTERLOCUTOR':
      case 'ACCION':
        return e.body ?? ''
      case 'ESTADO': {
        if (e.fromStatus === 'CERRADA') return 'reabrió la gestión'
        const etiqueta = ESPERAS.find(([, , estado]) => estado === e.toStatus)?.[1] ?? ESTADOS_DE_GESTION[e.toStatus ?? 'ABIERTA']
        return `marcó «${etiqueta}»`
      }
    }
  }

  const pedida = typeof etapaPedida === 'string' ? etapaPedida : undefined
  const quien = (r: ServiceCaseRequirement): string => `${nombreDe(r.doneByEmail)}${r.doneAt === null ? '' : ` · ${cuandoFue(r.doneAt, hoy)}`}`

  const propuestas = ordenDePropuestas(g.quoteOptions)
  const baratas = masBaratas(g.quoteOptions)
  const pedidas = new Set(g.quoteOptions.map((o) => o.insurerId))
  const sinPedir = companias.filter((c) => !pedidas.has(c.id))
  const faltan = g.quoteOptions.filter((o) => o.status === 'PEDIDA').map((o) => o.insurerName)

  const formularioDeCotizacion = (o: QuoteOption) => (
    <form action={responderCotizacion} className="propuesta__formulario">
      <input type="hidden" name="id" value={g.id} />
      <input type="hidden" name="propuesta" value={o.id} />
      <input type="hidden" name="respuesta" value="COTIZO" />
      <div className="campo">
        <label htmlFor={`prima-${o.id}`}>Prima</label>
        <input id={`prima-${o.id}`} name="prima" inputMode="decimal" required defaultValue={o.premium?.replace('.', ',') ?? ''} />
      </div>
      <div className="campo">
        <label htmlFor={`moneda-${o.id}`}>Moneda</label>
        <select id={`moneda-${o.id}`} name="moneda" defaultValue={o.currency}>
          {QUOTE_CURRENCIES.map((m) => (
            <option key={m} value={m}>
              {m === 'ARS' ? 'Pesos' : 'Dólares'}
            </option>
          ))}
        </select>
      </div>
      <div className="campo">
        <label htmlFor={`vence-${o.id}`}>Vale hasta</label>
        <input id={`vence-${o.id}`} name="vence" type="date" defaultValue={o.validUntil ?? ''} />
      </div>
      <div className="campo propuesta__nota">
        <label htmlFor={`nota-${o.id}`}>Nota</label>
        <input id={`nota-${o.id}`} name="nota" maxLength={500} defaultValue={o.note ?? ''} placeholder="Franquicia, coberturas, condiciones…" />
      </div>
      <BotonEnviar className="boton--chico">Guardar</BotonEnviar>
    </form>
  )

  return (
    <main className="envoltorio envoltorio--ancho gestiones">
      <Cabecera lote={lote} email={principal.email} />
      <nav className="migas" aria-label="Migas de pan">
        <Link href={cerrada ? '/gestiones?historial=1' : '/gestiones'}>Gestiones</Link>
        <span aria-hidden="true">›</span>
        <span>{g.title}</span>
      </nav>

      <header className="cabecera-siniestro">
        <div>
          <p className="antetitulo">
            <span>{TIPOS_DE_GESTION[g.kind]}</span>
          </p>
          <TituloEditable titulo={g.title} etiqueta="Nombre de la gestión" accion={renombrar} ocultos={{ id: g.id }} />
          <p className="cabecera-siniestro__enlaces">
            {cerrada ? <span className="chip">Cerrada</span> : null}
            <Link href={`/parte/${g.partyId}?seccion=gestiones`}>{g.partyName ?? 'Ficha del cliente'}</Link>
            {g.policyId === null ? null : <Link href={`/poliza/${g.policyId}`}>Póliza {g.policyNumber}</Link>}
            {baja?.originId ? <Link href={`/gestiones/${baja.originId}`}>Ver la caución</Link> : null}
            {baja?.releaseId ? <Link href={`/gestiones/${baja.releaseId}`}>Ver la baja</Link> : null}
          </p>
        </div>
        <div className="responsable-siniestro">
          <form action={asignar}>
            <input type="hidden" name="id" value={g.id} />
            <Desplegable
              name="responsable"
              etiqueta="Responsable"
              prefijo="Responsable"
              vacio="Sin responsable"
              valor={responsableActual}
              opciones={asignables.map(opcionDe)}
              enviarAlElegir
              variante="pastilla"
              alDerecha
            />
          </form>
          {g.assignedToMe || cerrada ? null : (
            <form action={tomar}>
              <input type="hidden" name="id" value={g.id} />
              <BotonEnviar className="boton--secundario boton--chico">Tomarla yo</BotonEnviar>
            </form>
          )}
        </div>
      </header>

      {textoAviso === null ? null : (
        <p className="estado estado--aviso" role="alert">
          {textoAviso}
        </p>
      )}

      {abierta ? (
        <div className="barra-siniestro">
          <div className="barra-siniestro__grupo">
            <span className="barra-siniestro__rotulo" id="rotulo-mueve">
              Quién mueve
            </span>
            <form action={esperar} className="mueve" aria-labelledby="rotulo-mueve">
              <input type="hidden" name="id" value={g.id} />
              {MUEVE.map(([valor, etiqueta]) => (
                <button
                  key={valor}
                  type="submit"
                  name="espera"
                  value={valor}
                  className={[
                    'mueve__opcion',
                    valor === 'NOS_TOCA' ? null : 'mueve__opcion--espera',
                    valor === espera ? 'mueve__opcion--activa' : null,
                  ]
                    .filter((c) => c !== null)
                    .join(' ')}
                  aria-pressed={valor === espera}
                >
                  {valor === 'NOS_TOCA' ? null : <IconoReloj />}
                  {etiqueta}
                </button>
              ))}
            </form>
          </div>
          {vence === null ? (
            <a href="#datos" className="chip chip--plazo">
              Sin vencimiento
            </a>
          ) : (
            <a href="#datos" className={CHIP_DE_VENCIMIENTO[vence.tipo]}>
              {vence.texto}
            </a>
          )}
          <details className="globo barra-siniestro__fin">
            <summary className="boton boton--secundario boton--chico">Cerrar gestión</summary>
            <div className="globo__panel">
              <h2>Cerrar la gestión</h2>
              <form action={cerrar} className="cerrar-gestion">
                <input type="hidden" name="id" value={g.id} />
                <label htmlFor="resultado">¿Cómo terminó?</label>
                <textarea
                  id="resultado"
                  name="resultado"
                  rows={3}
                  required
                  maxLength={2000}
                  placeholder={EJEMPLO_DE_CIERRE[g.kind] ?? 'Por ejemplo: quedó resuelto con la compañía'}
                />
                <BotonEnviar className="boton--chico">Cerrar gestión</BotonEnviar>
              </form>
            </div>
          </details>
        </div>
      ) : (
        <div className="cierre cierre--gestion">
          <p>
            <strong>Cerrada{g.closedAt === null ? '' : ` el ${fecha(g.closedAt)}`}.</strong> {g.outcome ?? ''}
          </p>
          <form action={reabrir}>
            <input type="hidden" name="id" value={g.id} />
            <BotonEnviar className="boton--secundario boton--chico">Reabrir</BotonEnviar>
          </form>
        </div>
      )}

      <div className="ficha-siniestro">
        <div className="ficha-siniestro__principal">
          {g.kind === 'RENOVACION' && g.requirements.length > 0 ? (
            <>
              <ProximoPaso g={g} control={control} hoy={hoy} />
              <EtapasConRequisitos
                g={g}
                etapas={RENEWAL_STAGES}
                nombres={ETAPAS_DE_RENOVACION}
                de="la renovación"
                tildar={tildarRequisitoDeRenovacion}
                noAplica={requisitoNoAplica}
                pedida={pedida}
                quien={quien}
              />
            </>
          ) : null}
          {garantia === null ? null : (
            <>
              <ProximoPasoDeCaucion g={g} />
              {entregada && baja.releaseId === null ? (
                <section className="tarjeta proximo-paso" aria-labelledby="titulo-baja">
                  <div>
                    <h2 id="titulo-baja" className="proximo-paso__rotulo">
                      Baja
                    </h2>
                    <p className="meta">Cuando termine la obligación, iniciá la baja: hasta entonces la compañía la sigue facturando.</p>
                  </div>
                  <form action={iniciarBaja}>
                    <input type="hidden" name="id" value={g.id} />
                    <BotonEnviar className="boton--secundario boton--chico">Iniciar la baja</BotonEnviar>
                  </form>
                </section>
              ) : null}
              <DatosDeGarantia g={g} datos={garantia} />
              {esBaja ? (
                <EtapasConRequisitos
                  g={g}
                  etapas={SURETY_RELEASE_STAGES}
                  nombres={ETAPAS_DE_BAJA}
                  de="la baja"
                  tildar={tildarRequisitoDeCaucion}
                  noAplica={requisitoDeCaucionNoAplica}
                  pedida={pedida}
                  quien={quien}
                />
              ) : (
                <EtapasConRequisitos
                  g={g}
                  etapas={SURETY_STAGES}
                  nombres={ETAPAS_DE_CAUCION}
                  de="la caución"
                  tildar={tildarRequisitoDeCaucion}
                  noAplica={requisitoDeCaucionNoAplica}
                  pedida={pedida}
                  quien={quien}
                />
              )}
            </>
          )}
          {g.quote === null ? null : (
            <section className="tarjeta" id="propuestas" aria-labelledby="titulo-propuestas">
              <h2 id="titulo-propuestas">Propuestas de las compañías</h2>
              <p className="meta propuestas__resumen">
                {g.quote.requested === 0
                  ? 'Todavía no se pidió a ninguna compañía.'
                  : `Pedida a ${String(g.quote.requested)} · cotizaron ${String(g.quote.quoted)}${faltan.length === 0 ? '' : ` · falta ${faltan.join(', ')}`}`}
                {g.quote.chosenInsurer === null ? null : (
                  <>
                    {' · '}
                    <strong>El cliente eligió {g.quote.chosenInsurer}</strong>
                  </>
                )}
              </p>
              {propuestas.length === 0 ? null : (
                <ul className="propuestas">
                  {propuestas.map((o) => (
                    <li key={o.id} className={o.status === 'ELEGIDA' ? 'propuesta propuesta--elegida' : 'propuesta'}>
                      <div className="propuesta__cabeza">
                        <span className="propuesta__compania">{o.insurerName}</span>
                        {o.premium === null || o.status === 'PEDIDA' || o.status === 'DECLINADA' ? (
                          <span className={o.status === 'DECLINADA' ? 'chip' : 'chip chip--espera'}>
                            {o.status === 'PEDIDA' ? <IconoReloj /> : null}
                            {o.status === 'PEDIDA' ? 'Esperando cotización' : ESTADOS_DE_PROPUESTA[o.status]}
                          </span>
                        ) : (
                          <span className="propuesta__prima">{formatQuotePremium(o.premium, o.currency)}</span>
                        )}
                      </div>
                      {o.status === 'COTIZADA' || o.status === 'ELEGIDA' || o.note !== null ? (
                        <p className="propuesta__detalle">
                          {o.status === 'ELEGIDA' ? <span className="chip chip--elegida">Elegida por el cliente</span> : null}
                          {baratas.has(o.id) ? <span className="chip chip--barata">La más barata</span> : null}
                          {o.validUntil === null || o.status === 'PEDIDA' || o.status === 'DECLINADA' ? null : (
                            <span>Vale hasta {fecha(o.validUntil)}</span>
                          )}
                          {o.note === null ? null : <span>{o.note}</span>}
                        </p>
                      ) : null}
                      {cerrada ? null : (
                        <div className="propuesta__acciones">
                          {o.status === 'COTIZADA' ? (
                            <form action={elegir}>
                              <input type="hidden" name="id" value={g.id} />
                              <input type="hidden" name="propuesta" value={o.id} />
                              <BotonEnviar className="boton--secundario boton--chico">El cliente eligió esta</BotonEnviar>
                            </form>
                          ) : null}
                          <details className="propuesta__cargar">
                            <summary className={o.status === 'PEDIDA' ? 'boton boton--secundario boton--chico' : 'propuesta__corregir'}>
                              {o.status === 'PEDIDA' || o.status === 'DECLINADA' ? 'Cargar cotización' : 'Corregir'}
                            </summary>
                            {formularioDeCotizacion(o)}
                          </details>
                          {o.status === 'PEDIDA' ? (
                            <form action={responderCotizacion}>
                              <input type="hidden" name="id" value={g.id} />
                              <input type="hidden" name="propuesta" value={o.id} />
                              <BotonEnviar name="respuesta" value="NO_COTIZA" className="boton-texto">
                                No cotiza
                              </BotonEnviar>
                            </form>
                          ) : null}
                          {o.status === 'ELEGIDA' ? (
                            <form action={elegir}>
                              <input type="hidden" name="id" value={g.id} />
                              <input type="hidden" name="propuesta" value={o.id} />
                              <BotonEnviar name="deshacer" value="1" className="boton-texto">
                                Deshacer la elección
                              </BotonEnviar>
                            </form>
                          ) : null}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {cerrada || sinPedir.length === 0 ? null : (
                <details className="agregar-requisito pedir-cotizacion" open={g.quote.requested === 0}>
                  <summary>+ Pedir a otra compañía</summary>
                  <form action={pedirACompania} className="formulario-compacto formulario-compacto--dos">
                    <input type="hidden" name="id" value={g.id} />
                    <label className="sr" htmlFor="compania">
                      Compañía
                    </label>
                    <select id="compania" name="compania" defaultValue="" required>
                      <option value="" disabled>
                        Elegí una compañía
                      </option>
                      {sinPedir.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <BotonEnviar className="boton--secundario boton--chico">Pedir</BotonEnviar>
                  </form>
                </details>
              )}
            </section>
          )}

          <Actividad
            accion={anotar}
            id={g.id}
            hechos={[...g.events].reverse().map((e) => {
              const autor = e.authorEmail === null ? undefined : porCorreo.get(e.authorEmail)
              const nombre = nombreDe(e.authorEmail)
              const cuando = (
                <time className="actividad__cuando" dateTime={e.createdAt} title={fechaHora(e.createdAt)}>
                  {cuandoFue(e.createdAt, hoy)}
                </time>
              )
              const cuerpo = e.body === null || SIN_CUERPO.has(e.kind) ? null : e.body
              if (cuerpo !== null) {
                return (
                  <li key={e.id} className="actividad__hecho">
                    {autor === undefined ? (
                      <span className="retrato retrato--iniciales" aria-hidden="true" style={{ width: 28, height: 28, fontSize: 11 }}>
                        ?
                      </span>
                    ) : (
                      <Retrato usuario={autor.userId} nombre={autor.name} conFoto={autor.hasPhoto} tamano={28} />
                    )}
                    <div>
                      <p className="actividad__linea">
                        <strong>{nombre}</strong>
                        {e.kind === 'NOTA' ? null : ` ${describir(e)}`} · {cuando}
                      </p>
                      <CuerpoDeNota texto={cuerpo} />
                    </div>
                  </li>
                )
              }
              return (
                <li key={e.id} className="actividad__hecho">
                  <span className="actividad__punto" aria-hidden="true" />
                  <p className="actividad__linea">
                    <strong>{nombre}</strong>
                    {SIN_CUERPO.has(e.kind) && e.kind !== 'ASIGNACION' ? ' · ' : ' '}
                    {describir(e)} · {cuando}
                  </p>
                </li>
              )
            })}
          />

          <CorreosVinculados
            hilos={correos.hilos}
            correos={correos.correos}
            cuenta={principal.email}
            comoSumar="Para sumar uno, abrilo desde la pestaña Comunicación de la ficha del cliente y elegí esta gestión como tema."
          />
        </div>

        <aside className="ficha-siniestro__lateral">
          <section className="tarjeta" id="datos" aria-labelledby="titulo-datos">
            <h2 id="titulo-datos">Datos</h2>
            <dl className="kv kv--siniestro">
              <dt>Cliente</dt>
              <dd>
                <Link href={`/parte/${g.partyId}?seccion=gestiones`}>{g.partyName ?? 'Sin nombre'}</Link>
              </dd>
              <dt>Póliza</dt>
              <dd>{g.policyId === null ? <span className="meta">Sin póliza</span> : <Link href={`/poliza/${g.policyId}`}>{g.policyNumber}</Link>}</dd>
              <dt>Tipo</dt>
              <dd>{TIPOS_DE_GESTION[g.kind]}</dd>
              {abierta ? (
                <CampoEditable etiqueta={g.kind === 'CAUCION' ? 'Fecha límite' : 'Vence'} valor={g.dueDate ?? ''} tipo="date" accion={editarVencimiento} ocultos={{ id: g.id }}>
                  {g.dueDate === null ? <span className="meta">Sin fecha</span> : fecha(g.dueDate)}
                </CampoEditable>
              ) : (
                <>
                  <dt>Vencía</dt>
                  <dd>{fecha(g.dueDate)}</dd>
                </>
              )}
              <dt>Creada</dt>
              <dd>
                {fecha(g.createdAt)}
                {alta === undefined ? null : ` · ${nombreDe(alta.authorEmail)}`}
              </dd>
              {cerrada && g.closedAt !== null ? (
                <>
                  <dt>Cerrada</dt>
                  <dd>{fechaHora(g.closedAt)}</dd>
                </>
              ) : null}
            </dl>
          </section>

          <section className="tarjeta" aria-labelledby="titulo-tareas">
            <div className="encabezado-tarjeta">
              <h2 id="titulo-tareas">Tareas</h2>
              <Link className="encabezado-tarjeta__accion" href={`/tareas/nueva?gestion=${g.id}`}>
                + Nueva tarea
              </Link>
            </div>
            {tareasDeLaGestion.length === 0 ? (
              <p className="meta">Sin tareas.</p>
            ) : (
              <ListaDeTareas tareas={tareasDeLaGestion} equipo={equipo} hoy={hoy} />
            )}
          </section>

          <AsignacionesDeGestion principal={principal} gestion={g.id} equipo={equipo} asignables={asignables} hoy={hoy} cerrada={cerrada} />
        </aside>
      </div>
    </main>
  )
}
