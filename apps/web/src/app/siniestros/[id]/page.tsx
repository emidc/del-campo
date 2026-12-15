import type { ClaimContact, ClaimStage, ServiceCaseEvent, ServiceCaseRequirement } from '@del-campo/api'
import {
  AVISOS_DE_AGENDA,
  CATEGORIAS_DE_PROVEEDOR,
  CLAIM_CONTACT_ROLES,
  CLAIM_EVENT_TYPES,
  CLAIM_STAGES,
  ESTADOS_DE_GESTION,
  ESTADOS_DE_TAREA,
  ETAPAS_DE_SINIESTRO,
  ETIQUETAS_DE_AVISO,
  ROLES_DE_INTERLOCUTOR,
  PROVIDER_CATEGORIES,
  TIPOS_DE_SINIESTRO,
  candidatosAInterlocutor,
  companiasActivas,
  correosDeGestion,
  integrantesAsignables,
  integrantesDelEquipo,
  interlocutores,
  latestBatch,
  riesgosDeSiniestro,
  siniestro,
  tareas,
} from '@del-campo/api'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { AgendarEnCalendar } from '@/app/_componentes/AgendarEnCalendar'
import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import { Cabecera } from '@/app/_componentes/Cabecera'
import { Conversacion } from '@/app/_componentes/Conversacion'
import { Retrato } from '@/app/_componentes/Retrato'
import { fecha, fechaHora, importe, importeEditable } from '@/lib/formato'
import { consultar, requireAdmitted } from '@/lib/sesion'

import {
  agregarRequisitoAEtapa,
  anotar,
  asignar,
  cambiarDeInterlocutor,
  cerrar,
  cerrarSinTerminar,
  contactoDeHoy,
  esperar,
  guardarDatos,
  moverEtapa,
  noAplica,
  reabrir,
  sumarAlSiniestro,
  tomar,
} from '../acciones'
import { CasillaDeRequisito } from '../CasillaDeRequisito'
import { CopiarTexto } from '../CopiarTexto'
import { ESPERAS, esperaDe, novedadesParaElCliente, plazoDeLaCompania } from '../senales'

export const dynamic = 'force-dynamic'

const hoyEnMendoza = (): string => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Mendoza' })

const describir = (evento: ServiceCaseEvent): string => {
  switch (evento.kind) {
    case 'ALTA':
      return 'Denunció el siniestro'
    case 'NOTA':
      return 'Nota'
    case 'CIERRE':
      return 'Cerró el siniestro'
    case 'ASIGNACION':
      return `Asignó a ${evento.body ?? 'nadie'}`
    case 'ETAPA':
      return `Etapa: ${evento.body ?? ''}`
    case 'REQUISITO':
    case 'PROPUESTA':
    case 'INTERLOCUTOR':
      return evento.body ?? ''
    case 'ESTADO':
      return evento.fromStatus === 'CERRADA'
        ? 'Reabrió el siniestro'
        : (ESPERAS.find(([, , estado]) => estado === evento.toStatus)?.[1] ?? ESTADOS_DE_GESTION[evento.toStatus ?? 'ABIERTA'])
  }
}

/** Eventos cuyo texto ya va en la descripción. */
const SIN_CUERPO = new Set(['ASIGNACION', 'ETAPA', 'REQUISITO', 'PROPUESTA', 'INTERLOCUTOR'])

const cumplido = (r: ServiceCaseRequirement): boolean => r.doneAt !== null

/** El teléfono o correo escrito en el interlocutor, si no es uno de los que ya tiene en la base. */
const contactoSuelto = (k: ClaimContact): string | null => {
  if (k.contact === null) return null
  const conocidos = new Set([...k.emails.map((e) => e.toLowerCase()), ...k.phones.map((t) => t.replace(/\D/g, ''))])
  const partes = k.contact.split(' · ').filter((p) => !conocidos.has(p.toLowerCase()) && !conocidos.has(p.replace(/\D/g, '')))
  return partes.length === 0 ? null : partes.join(' · ')
}

export default async function SiniestroPage({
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
  const etapaPedida = typeof pedidos.etapa === 'string' ? pedidos.etapa : undefined
  const [lote, s, asignables, equipo, companias, contactos, susTareas, correos, riesgos, candidatos] = await consultar(
    Promise.all([
      latestBatch(principal),
      siniestro(principal, id),
      integrantesAsignables(principal, id),
      integrantesDelEquipo(principal),
      companiasActivas(principal),
      interlocutores(principal, id),
      tareas(principal, { serviceCaseId: id, includeDone: true }),
      correosDeGestion(principal, id),
      riesgosDeSiniestro(principal),
      candidatosAInterlocutor(principal, id),
    ]),
  )
  if (s === null) notFound()
  const hoy = hoyEnMendoza()
  const cerrado = s.status === 'CERRADA'
  const abierto = !cerrado
  const actual = CLAIM_STAGES.indexOf(s.stage)
  const etapaVista: ClaimStage = (CLAIM_STAGES as readonly string[]).includes(etapaPedida ?? '') ? (etapaPedida as ClaimStage) : s.stage
  const requisitosDe = (e: ClaimStage) => s.case.requirements.filter((r) => r.stage === e)
  const pendientesActual = requisitosDe(s.stage).filter((r) => !cumplido(r))
  const siguiente = CLAIM_STAGES[actual + 1]
  const anterior = CLAIM_STAGES[actual - 1]
  const plazo = plazoDeLaCompania(s, hoy)
  const espera = esperaDe(s.status)
  const responsable = s.assignedEmail === null ? undefined : equipo.find((i) => i.email === s.assignedEmail)
  const evento = s.eventType === null ? 'Siniestro' : TIPOS_DE_SINIESTRO[s.eventType]
  // Un siniestro traído de Zoho que nadie tocó todavía: su etapa salió de los tildes de Zoho.
  // Las notas traídas de Zoho tienen su fecha de Zoho, anterior a la importación.
  const sinRevisar =
    s.imported && abierto && s.case.events.every((e) => e.kind === 'ALTA' || (s.importedAt !== null && e.createdAt < s.importedAt))
  const delCliente = candidatos.filter((c) => c.category === null)
  const quien = (r: ServiceCaseRequirement): string | null => {
    if (r.doneAt === null) return cerrado ? 'Sin registrar' : null
    const deZoho = s.importedAt !== null && r.doneAt < s.importedAt
    return [r.notApplicable ? 'No aplica' : null, deZoho ? 'en Zoho' : (r.doneByEmail ?? 'integrante dado de baja'), deZoho ? fecha(r.doneAt) : fechaHora(r.doneAt)]
      .filter((x) => x !== null)
      .join(' · ')
  }
  const claseDeEtapa = (i: number): string => {
    if (cerrado && s.stage === 'CIERRE') return 'paso paso--hecho'
    if (i < actual) return 'paso paso--hecho'
    if (i === actual) return cerrado ? 'paso paso--cerrado' : 'paso paso--actual'
    return cerrado ? 'paso paso--omitido' : 'paso'
  }
  const textoAviso = aviso === null ? null : `${aviso.charAt(0).toUpperCase()}${aviso.slice(1)}.`

  return (
    <main className="envoltorio envoltorio--ancho">
      <Cabecera lote={lote} email={principal.email} />
      <nav className="migas" aria-label="Migas de pan">
        <Link href={cerrado ? '/siniestros?historial=1' : '/siniestros'}>Siniestros</Link>
        <span aria-hidden="true">›</span>
        <span>
          {evento} · {s.partyName ?? 'sin nombre'}
        </span>
      </nav>

      <header className="encabezado">
        <div>
          <p className="antetitulo">
            Siniestro{s.insurerName === null ? null : ` · ${s.insurerName}`}
            {s.claimNumber === null ? ' · sin n.º de la compañía' : ` n.º ${s.claimNumber}`}
          </p>
          <h1>
            {evento} — {s.partyName ?? 'sin nombre'}
          </h1>
          <p className="meta">
            <Link href={`/parte/${s.partyId}?seccion=siniestros`}>Ficha del cliente</Link>
            {s.policyNumber === null ? null : (
              <>
                {' · Póliza '}
                {s.policyId === null ? (
                  <span title="Esta póliza no está en Broker OS">{s.policyNumber}</span>
                ) : (
                  <Link href={`/poliza/${s.policyId}`}>{s.policyNumber}</Link>
                )}
              </>
            )}
            {s.occurredOn === null ? null : ` · ${fecha(s.occurredOn)}${s.occurredTime === null ? '' : ` ${s.occurredTime}`}`}
            {s.location === null ? null : ` · ${s.location}`}
            {s.driveFolderUrl === null ? null : (
              <>
                {' · '}
                <a href={s.driveFolderUrl} target="_blank" rel="noreferrer">
                  Carpeta de Drive
                </a>
              </>
            )}
          </p>
          <div className="chips">
            {cerrado ? <span className="chip">Cerrado</span> : <span className="chip chip--activo">{ETAPAS_DE_SINIESTRO[s.stage]}</span>}
            {s.imported ? <span className="chip">De Zoho</span> : null}
          </div>
        </div>
        <div className="responsable-siniestro">
          {responsable === undefined ? (
            <span className="meta">{s.assignedEmail ?? 'Sin responsable'}</span>
          ) : (
            <span className="persona">
              <Retrato usuario={responsable.userId} nombre={responsable.name} conFoto={responsable.hasPhoto} tamano={32} />
              <span>{s.assignedToMe ? 'Vos' : responsable.name}</span>
            </span>
          )}
          {s.assignedToMe ? null : (
            <form action={tomar}>
              <input type="hidden" name="id" value={s.id} />
              <BotonEnviar className="boton--secundario boton--chico">Tomarlo yo</BotonEnviar>
            </form>
          )}
        </div>
      </header>

      {textoAviso === null ? null : (
        <p className="estado estado--aviso" role="alert">
          {textoAviso}
        </p>
      )}
      {sinRevisar ? (
        <p className="estado estado--aviso">
          Este siniestro vino abierto de Zoho y su etapa salió de los tildes que tenía allá. Revisá la etapa y los requisitos.
        </p>
      ) : null}

      <div className="ficha-siniestro">
        <div className="ficha-siniestro__principal">
          <section className="tarjeta" aria-labelledby="etapas">
            <div className="encabezado-tarjeta">
              <h2 id="etapas">Etapas</h2>
              {abierto ? (
                <form action={esperar} className="espera" aria-label="Quién tiene que mover">
                  <input type="hidden" name="id" value={s.id} />
                  {ESPERAS.map(([valor, etiqueta]) => (
                    <button
                      key={valor}
                      type="submit"
                      name="espera"
                      value={valor}
                      className={valor === espera ? 'espera__opcion espera__opcion--activa' : 'espera__opcion'}
                      aria-pressed={valor === espera}
                    >
                      {etiqueta}
                    </button>
                  ))}
                </form>
              ) : null}
            </div>

            <ol className="pasos" aria-label="Etapas del siniestro">
              {CLAIM_STAGES.map((etapa, i) => {
                const reqs = requisitosDe(etapa)
                const hechos = reqs.filter(cumplido).length
                return (
                  <li key={etapa} className={`${claseDeEtapa(i)}${etapa === etapaVista ? ' paso--visto' : ''}`}>
                    <Link
                      href={etapa === s.stage ? `/siniestros/${s.id}` : `/siniestros/${s.id}?etapa=${etapa}`}
                      aria-current={i === actual && abierto ? 'step' : undefined}
                      scroll={false}
                    >
                      <span className="paso__nombre">{ETAPAS_DE_SINIESTRO[etapa]}</span>
                      <span className="paso__cuenta">{reqs.length === 0 ? '—' : `${String(hechos)}/${String(reqs.length)}`}</span>
                      {etapa === etapaVista ? <span className="sr">, se muestran sus requisitos</span> : null}
                    </Link>
                  </li>
                )
              })}
            </ol>

            {plazo === null ? null : (
              <p className={plazo.faltan < 0 ? 'plazo plazo--vencido' : 'plazo'}>
                {plazo.faltan < 0
                  ? `Venció el plazo de la compañía hace ${String(-plazo.faltan)} ${plazo.faltan === -1 ? 'día' : 'días'} (art. 56, Ley 17.418).`
                  : `La compañía tiene hasta el ${fecha(plazo.vence)} para pronunciarse (${plazo.faltan === 0 ? 'vence hoy' : `faltan ${String(plazo.faltan)} ${plazo.faltan === 1 ? 'día' : 'días'}`}).`}
              </p>
            )}

            <div className="etapa-vista">
              <h3>
                {ETAPAS_DE_SINIESTRO[etapaVista]}
                {etapaVista === s.stage && abierto ? <span className="meta"> · etapa actual</span> : null}
              </h3>
              {requisitosDe(etapaVista).length === 0 ? (
                <p className="meta">{etapaVista === 'CIERRE' ? 'Sin requisitos: al cerrar se anota cómo terminó.' : 'Sin requisitos.'}</p>
              ) : (
                <ul className="requisitos">
                  {requisitosDe(etapaVista).map((r) => (
                    <li key={r.id} className={r.notApplicable ? 'requisito requisito--no-aplica' : 'requisito'}>
                      {r.notApplicable ? (
                        <span className="requisito__casilla">
                          <input type="checkbox" checked disabled aria-label={`${r.name}: no aplica`} />
                          <span className="requisito__nombre">{r.name}</span>
                        </span>
                      ) : (
                        <CasillaDeRequisito siniestro={s.id} requisito={r.id} nombre={r.name} cumplido={cumplido(r)} bloqueada={cerrado} />
                      )}
                      <span className="requisito__detalle">
                        {quien(r) === null ? null : <span className="meta">{quien(r)}</span>}
                        {cerrado || (cumplido(r) && !r.notApplicable) ? null : (
                          <form action={noAplica}>
                            <input type="hidden" name="id" value={s.id} />
                            <input type="hidden" name="requisito" value={r.id} />
                            <input type="hidden" name="valor" value={r.notApplicable ? '0' : '1'} />
                            <BotonEnviar className="boton-texto">{r.notApplicable ? 'Deshacer' : 'No aplica'}</BotonEnviar>
                          </form>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              {abierto && etapaVista === s.stage ? (
                <>
                  <details className="agregar-requisito">
                    <summary>+ Agregar requisito a esta etapa</summary>
                    <form action={agregarRequisitoAEtapa} className="formulario-compacto formulario-compacto--dos">
                      <input type="hidden" name="id" value={s.id} />
                      <input type="hidden" name="etapa" value={s.stage} />
                      <label className="sr" htmlFor="requisito-nuevo">
                        Requisito
                      </label>
                      <input id="requisito-nuevo" name="nombre" maxLength={200} required placeholder="Por ejemplo: Copia de la denuncia policial" />
                      <BotonEnviar className="boton--secundario boton--chico">Agregar</BotonEnviar>
                    </form>
                  </details>

                  <div className="avance">
                    {s.stage === 'PAGO' || s.stage === 'CIERRE' ? null : pendientesActual.length > 0 ? (
                      <>
                        <button type="button" className="boton" disabled>
                          Avanzar a {siguiente === undefined ? '' : ETAPAS_DE_SINIESTRO[siguiente]}
                        </button>
                        <span className="meta">Para avanzar falta: {pendientesActual.map((r) => r.name).join(', ')}.</span>
                      </>
                    ) : (
                      <form action={moverEtapa}>
                        <input type="hidden" name="id" value={s.id} />
                        <input type="hidden" name="sentido" value="NEXT" />
                        <BotonEnviar>Avanzar a {siguiente === undefined ? '' : ETAPAS_DE_SINIESTRO[siguiente]} →</BotonEnviar>
                      </form>
                    )}
                    {anterior === undefined ? null : (
                      <form action={moverEtapa}>
                        <input type="hidden" name="id" value={s.id} />
                        <input type="hidden" name="sentido" value="BACK" />
                        <BotonEnviar className="boton-texto">← Volver a {ETAPAS_DE_SINIESTRO[anterior]}</BotonEnviar>
                      </form>
                    )}
                  </div>

                  {s.stage === 'PAGO' || s.stage === 'CIERRE' ? (
                    <form action={cerrar} className="cerrar-siniestro" id="cerrar">
                      <input type="hidden" name="id" value={s.id} />
                      <h3>Cerrar siniestro</h3>
                      {pendientesActual.length > 0 ? (
                        <p className="meta">Para cerrar falta: {pendientesActual.map((r) => r.name).join(', ')}.</p>
                      ) : null}
                      <div className="campo">
                        <label htmlFor="resultado">Cómo terminó</label>
                        <input id="resultado" name="resultado" required maxLength={2000} placeholder="Por ejemplo: la compañía pagó por transferencia" />
                      </div>
                      <div className="campo">
                        <label htmlFor="monto">Monto liquidado (opcional)</label>
                        <input id="monto" name="monto" inputMode="decimal" placeholder="850.000,50" defaultValue={importeEditable(s.settledAmount)} />
                      </div>
                      <BotonEnviar disabled={pendientesActual.length > 0}>Cerrar siniestro</BotonEnviar>
                    </form>
                  ) : null}
                </>
              ) : null}
            </div>

            {abierto ? (
              <details className="cerrar-sin-terminar">
                <summary>Cerrar sin terminar…</summary>
                <form action={cerrarSinTerminar} className="formulario-compacto">
                  <input type="hidden" name="id" value={s.id} />
                  <label htmlFor="motivo">¿Por qué se cierra?</label>
                  <input id="motivo" name="motivo" required maxLength={2000} placeholder="Por ejemplo: el cliente desistió" />
                  <BotonEnviar className="boton--secundario boton--chico">Cerrar</BotonEnviar>
                </form>
              </details>
            ) : (
              <div className="cierre">
                <p>
                  <strong>
                    Cerrado{s.closedAt === null ? '' : ` el ${fecha(s.closedAt)}`}
                    {s.stage === 'CIERRE' ? '' : ` en ${ETAPAS_DE_SINIESTRO[s.stage]}`}.
                  </strong>{' '}
                  {s.outcome ?? ''}
                  {s.settledAmount === null ? null : ` · Liquidado: ${importe(s.settledAmount, s.currency)}`}
                </p>
                <form action={reabrir}>
                  <input type="hidden" name="id" value={s.id} />
                  <input type="hidden" name="motivo" value="Reabierto" />
                  <BotonEnviar className="boton--secundario boton--chico">Reabrir</BotonEnviar>
                </form>
              </div>
            )}

            {abierto && plazo !== null ? (
              <AgendarEnCalendar
                que="PLAZO_DE_SINIESTRO"
                id={s.id}
                fecha={plazo.vence}
                aviso="3"
                avisos={['', ...AVISOS_DE_AGENDA.map(String)].map((valor) => ({ valor, etiqueta: ETIQUETAS_DE_AVISO[valor] ?? valor }))}
                boton="Agendar el plazo de la compañía"
                ayuda="La compañía tiene 30 días desde que recibió la documentación completa para pronunciarse (art. 56, Ley 17.418). Cuenta desde que se cumplió el último requisito de Documentación."
              />
            ) : null}
          </section>

          <section className="tarjeta" aria-labelledby="actividad">
            <h2 id="actividad">Actividad</h2>
            <form action={anotar} className="formulario-compacto formulario-compacto--dos">
              <input type="hidden" name="id" value={s.id} />
              <label className="sr" htmlFor="nota">
                Nota
              </label>
              <textarea id="nota" name="nota" rows={2} required placeholder="Anotá una novedad: qué dijo la compañía, qué mandó el cliente…" />
              <BotonEnviar className="boton--secundario boton--chico">Anotar</BotonEnviar>
            </form>
            <ol className="actividad">
              {[...s.case.events].reverse().map((e) => (
                <li key={e.id}>
                  <p className="meta">
                    {fechaHora(e.createdAt)} · {e.authorEmail ?? 'integrante dado de baja'}
                  </p>
                  <p className="actividad__que">{describir(e)}</p>
                  {e.body === null || SIN_CUERPO.has(e.kind) ? null : <p className="actividad__texto">{e.body}</p>}
                </li>
              ))}
            </ol>
          </section>

          <details className="tarjeta" id="correos">
            <summary>
              <h2 style={{ display: 'inline' }}>Correos</h2>{' '}
              <span className="meta">{correos.hilos.length === 0 ? 'ninguno' : `${String(correos.hilos.length)} ${correos.hilos.length === 1 ? 'hilo' : 'hilos'}`}</span>
            </summary>
            {correos.hilos.length === 0 ? (
              <p className="meta">
                Para sumar uno, abrilo desde la pestaña Comunicación de la ficha del cliente y elegí este siniestro como tema.
              </p>
            ) : (
              <Conversacion correos={correos.correos} hilos={new Map(correos.hilos.map((h) => [h.id, h.titulo]))} cuenta={principal.email} />
            )}
          </details>
        </div>

        <aside className="ficha-siniestro__lateral">
          <section className="tarjeta" id="datos" aria-labelledby="titulo-datos">
            <h2 id="titulo-datos">Datos del siniestro</h2>
            <h3 className="meta">Descripción del siniestro</h3>
            {s.narrative === null ? <p className="meta">Sin descripción.</p> : <p className="texto-largo">{s.narrative}</p>}
            <h3 className="meta">Relato del asegurado</h3>
            {s.insuredStatement === null ? <p className="meta">Sin relato del asegurado.</p> : <p className="texto-largo">{s.insuredStatement}</p>}
            <dl className="kv">
              <dt>Compañía</dt>
              <dd>{s.insurerName ?? '—'}</dd>
              <dt>N.º de siniestro</dt>
              <dd>{s.claimNumber ?? <span className="pendiente">Sin cargar</span>}</dd>
              <dt>Tipo</dt>
              <dd>{evento}</dd>
              <dt>Riesgo</dt>
              <dd>{s.risk ?? '—'}</dd>
              <dt>Fecha y hora</dt>
              <dd>
                {fecha(s.occurredOn)}
                {s.occurredTime === null ? null : ` ${s.occurredTime}`}
              </dd>
              <dt>Lugar</dt>
              <dd>{s.location ?? '—'}</dd>
              {s.cause === null ? null : (
                <>
                  <dt>Causa</dt>
                  <dd>{s.cause}</dd>
                </>
              )}
              <dt>Estimado</dt>
              <dd>{importe(s.estimatedAmount, s.estimatedAmount === null ? null : s.currency)}</dd>
              <dt>Liquidado</dt>
              <dd>{importe(s.settledAmount, s.settledAmount === null ? null : s.currency)}</dd>
              <dt>Carpeta</dt>
              <dd>
                {s.driveFolderUrl === null ? (
                  <span className="pendiente">Sin carpeta de Drive</span>
                ) : (
                  <a href={s.driveFolderUrl} target="_blank" rel="noreferrer">
                    Abrir en Drive
                  </a>
                )}
              </dd>
            </dl>
            <details>
              <summary>Editar datos</summary>
              <form action={guardarDatos} className="formulario-lateral">
                <input type="hidden" name="id" value={s.id} />
                <label htmlFor="d-compania">Compañía</label>
                <select id="d-compania" name="compania" defaultValue={s.insurerId ?? ''}>
                  <option value="">Sin compañía</option>
                  {companias.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                  {s.insurerId !== null && !companias.some((c) => c.id === s.insurerId) ? (
                    <option value={s.insurerId}>{s.insurerName}</option>
                  ) : null}
                </select>
                <label htmlFor="d-numero">N.º de siniestro de la compañía</label>
                <input id="d-numero" name="numero" maxLength={60} defaultValue={s.claimNumber ?? ''} />
                <label htmlFor="d-tipo">Tipo</label>
                <select id="d-tipo" name="tipo" defaultValue={s.eventType ?? ''}>
                  <option value="">Sin tipo</option>
                  {CLAIM_EVENT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {TIPOS_DE_SINIESTRO[t]}
                    </option>
                  ))}
                </select>
                <label htmlFor="d-riesgo">Riesgo</label>
                <select id="d-riesgo" name="riesgo" defaultValue={s.risk ?? ''}>
                  <option value="">Sin riesgo</option>
                  {(s.risk === null || riesgos.includes(s.risk) ? riesgos : [s.risk, ...riesgos]).map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
                <div className="formulario-lateral__par">
                  <span>
                    <label htmlFor="d-fecha">Fecha</label>
                    <input id="d-fecha" name="fecha" type="date" defaultValue={s.occurredOn ?? ''} />
                  </span>
                  <span>
                    <label htmlFor="d-hora">Hora</label>
                    <input id="d-hora" name="hora" type="time" defaultValue={s.occurredTime ?? ''} />
                  </span>
                </div>
                <label htmlFor="d-lugar">Lugar</label>
                <input id="d-lugar" name="lugar" maxLength={300} defaultValue={s.location ?? ''} />
                <label htmlFor="d-relato">Descripción del siniestro</label>
                <textarea id="d-relato" name="relato" rows={4} maxLength={5000} defaultValue={s.narrative ?? ''} />
                <label htmlFor="d-relato-asegurado">Relato del asegurado</label>
                <textarea id="d-relato-asegurado" name="relatoAsegurado" rows={4} maxLength={5000} defaultValue={s.insuredStatement ?? ''} />
                <label htmlFor="d-causa">Causa</label>
                <input id="d-causa" name="causa" maxLength={500} defaultValue={s.cause ?? ''} />
                <div className="formulario-lateral__par">
                  <span>
                    <label htmlFor="d-estimado">Monto estimado</label>
                    <input id="d-estimado" name="estimado" inputMode="decimal" defaultValue={importeEditable(s.estimatedAmount)} />
                  </span>
                  <span>
                    <label htmlFor="d-liquidado">Monto liquidado</label>
                    <input id="d-liquidado" name="liquidado" inputMode="decimal" defaultValue={importeEditable(s.settledAmount)} />
                  </span>
                </div>
                <label htmlFor="d-moneda">Moneda</label>
                <select id="d-moneda" name="moneda" defaultValue={s.currency}>
                  <option value="ARS">Pesos</option>
                  <option value="USD">Dólares</option>
                </select>
                <label htmlFor="d-carpeta">Carpeta de Google Drive</label>
                <input
                  id="d-carpeta"
                  name="carpeta"
                  type="url"
                  maxLength={500}
                  placeholder="https://drive.google.com/drive/folders/…"
                  defaultValue={s.driveFolderUrl ?? ''}
                />
                <BotonEnviar>Guardar datos</BotonEnviar>
              </form>
            </details>
          </section>

          <section className="tarjeta" id="interlocutores" aria-labelledby="titulo-interlocutores">
            <h2 id="titulo-interlocutores">Interlocutores</h2>
            {contactos.length === 0 ? <p className="meta">Todavía no hay interlocutores.</p> : null}
            <ul className="interlocutores">
              {contactos.map((k) => (
                <li key={k.id} className="interlocutor">
                  <p className="interlocutor__quien">
                    <span className="meta">{ROLES_DE_INTERLOCUTOR[k.role]}</span>{' '}
                    {k.partyId === null ? k.name : <Link href={`/parte/${k.partyId}`}>{k.name}</Link>}
                  </p>
                  {k.phones.length + k.emails.length === 0 ? null : (
                    <p className="meta">
                      {[
                        ...k.phones.map((t) => (
                          <a key={t} href={`tel:${t.replace(/[^\d+]/g, '')}`}>
                            {t}
                          </a>
                        )),
                        ...k.emails.map((e) => (
                          <a key={e} href={`mailto:${e}`}>
                            {e}
                          </a>
                        )),
                      ].flatMap((enlace, i) => (i === 0 ? [enlace] : [' · ', enlace]))}
                    </p>
                  )}
                  {contactoSuelto(k) === null ? null : (
                    <p className="meta">
                      {/^[+\d][\d\s()-]{5,}$/.test(contactoSuelto(k) ?? '') ? (
                        <a href={`tel:${(contactoSuelto(k) ?? '').replace(/[^\d+]/g, '')}`}>{contactoSuelto(k)}</a>
                      ) : (
                        contactoSuelto(k)
                      )}
                    </p>
                  )}
                  <p className={k.pending === null ? 'meta' : 'pendiente'}>{k.pending ?? 'Sin intervención'}</p>
                  <p className="meta">
                    {k.lastContactOn === null ? 'Sin contacto registrado' : `Último contacto: ${fecha(k.lastContactOn)}`}
                    {k.assignedEmail === null ? null : ` · lo atiende ${k.assignedToMe ? 'vos' : k.assignedEmail}`}
                  </p>
                  {abierto ? (
                    <>
                      <form action={contactoDeHoy} className="formulario-compacto formulario-compacto--dos">
                        <input type="hidden" name="id" value={s.id} />
                        <input type="hidden" name="interlocutor" value={k.id} />
                        <label className="sr" htmlFor={`hable-${k.id}`}>
                          Qué se habló con {k.name}
                        </label>
                        <input id={`hable-${k.id}`} name="comentario" maxLength={500} placeholder="Qué se habló (opcional)" />
                        <BotonEnviar className="boton--secundario boton--chico">Hablé hoy</BotonEnviar>
                      </form>
                      <details>
                        <summary>Cambiar pendiente o responsable</summary>
                        <form action={cambiarDeInterlocutor} className="formulario-lateral">
                          <input type="hidden" name="id" value={s.id} />
                          <input type="hidden" name="interlocutor" value={k.id} />
                          <label htmlFor={`pendiente-${k.id}`}>Pendiente (vacío: sin intervención)</label>
                          <input id={`pendiente-${k.id}`} name="pendiente" maxLength={300} defaultValue={k.pending ?? ''} />
                          <label htmlFor={`responsable-${k.id}`}>Lo atiende</label>
                          <select id={`responsable-${k.id}`} name="responsable" defaultValue={k.assignedUserId ?? ''}>
                            <option value="">Nadie</option>
                            {asignables.map((i) => (
                              <option key={i.userId} value={i.userId}>
                                {i.email}
                              </option>
                            ))}
                          </select>
                          <BotonEnviar className="boton--secundario boton--chico">Guardar</BotonEnviar>
                        </form>
                      </details>
                    </>
                  ) : null}
                </li>
              ))}
            </ul>
            {abierto ? (
              <details>
                <summary>+ Sumar interlocutor</summary>
                <form action={sumarAlSiniestro} className="formulario-lateral">
                  <input type="hidden" name="id" value={s.id} />
                  <label htmlFor="i-rol">Rol</label>
                  <select id="i-rol" name="rol" defaultValue="LIQUIDADOR">
                    {CLAIM_CONTACT_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {ROLES_DE_INTERLOCUTOR[r]}
                      </option>
                    ))}
                  </select>
                  <label htmlFor="i-parte">De la base</label>
                  <select id="i-parte" name="parte" defaultValue="">
                    <option value="">Nadie de la base: escribo el nombre</option>
                    {delCliente.length === 0 ? null : (
                      <optgroup label="Del cliente">
                        {delCliente.map((c) => (
                          <option key={c.partyId} value={c.partyId}>
                            {c.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {PROVIDER_CATEGORIES.map((categoria) => {
                      const deEsta = candidatos.filter((c) => c.category === categoria)
                      return deEsta.length === 0 ? null : (
                        <optgroup key={categoria} label={CATEGORIAS_DE_PROVEEDOR[categoria]}>
                          {deEsta.map((c) => (
                            <option key={c.partyId} value={c.partyId}>
                              {c.name}
                            </option>
                          ))}
                        </optgroup>
                      )
                    })}
                  </select>
                  <label htmlFor="i-nombre">Nombre (si no está en la base, o para nombrar a la persona)</label>
                  <input id="i-nombre" name="nombre" maxLength={200} />
                  <label htmlFor="i-contacto">Otro teléfono o correo</label>
                  <input id="i-contacto" name="contacto" maxLength={200} />
                  <p className="meta">
                    ¿Un estudio o taller que no está? <Link href="/clientes/proveedores/nuevo">Cargalo como proveedor</Link>.
                  </p>
                  <label htmlFor="i-pendiente">Pendiente</label>
                  <input id="i-pendiente" name="pendiente" maxLength={300} />
                  <label htmlFor="i-responsable">Lo atiende</label>
                  <select id="i-responsable" name="responsable" defaultValue="">
                    <option value="">Nadie</option>
                    {asignables.map((i) => (
                      <option key={i.userId} value={i.userId}>
                        {i.email}
                      </option>
                    ))}
                  </select>
                  <BotonEnviar className="boton--secundario boton--chico">Sumar</BotonEnviar>
                </form>
              </details>
            ) : null}
          </section>

          {abierto ? (
            <section className="tarjeta" aria-labelledby="titulo-novedades">
              <h2 id="titulo-novedades">Novedades para el cliente</h2>
              <CopiarTexto
                boton="Copiar para WhatsApp"
                texto={novedadesParaElCliente({
                  nombre: s.partyFirstName,
                  insurerName: s.insurerName,
                  claimNumber: s.claimNumber,
                  etapa: ETAPAS_DE_SINIESTRO[s.stage],
                  espera,
                })}
              />
            </section>
          ) : null}

          <section className="tarjeta" aria-labelledby="titulo-tareas">
            <h2 id="titulo-tareas">Tareas</h2>
            {susTareas.length === 0 ? (
              <p className="meta">Sin tareas.</p>
            ) : (
              <ul className="lista">
                {susTareas.map((t) => (
                  <li key={t.id}>
                    <Link href={`/tareas/${t.id}`}>{t.title}</Link>
                    <span className="meta">
                      {' '}
                      · {ESTADOS_DE_TAREA[t.status]} · {t.assignedToMe ? 'vos' : (t.assignedEmail ?? 'sin responsable')}
                      {t.dueDate === null ? null : ` · vence ${fecha(t.dueDate)}`}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="meta">
              <Link href={`/tareas/nueva?gestion=${s.id}`}>Nueva tarea para este siniestro</Link>
            </p>
          </section>

          <section className="tarjeta" aria-labelledby="titulo-responsable">
            <h2 id="titulo-responsable">Responsable</h2>
            <form action={asignar} className="formulario-lateral">
              <input type="hidden" name="id" value={s.id} />
              <label className="sr" htmlFor="responsable">
                Responsable
              </label>
              <select id="responsable" name="responsable" defaultValue={asignables.find((i) => i.email === s.assignedEmail)?.userId ?? ''}>
                <option value="">Sin responsable</option>
                {asignables.map((i) => (
                  <option key={i.userId} value={i.userId}>
                    {equipo.find((e) => e.userId === i.userId)?.name ?? i.email}
                  </option>
                ))}
              </select>
              <BotonEnviar className="boton--secundario boton--chico">Asignar</BotonEnviar>
            </form>
          </section>
        </aside>
      </div>
    </main>
  )
}
