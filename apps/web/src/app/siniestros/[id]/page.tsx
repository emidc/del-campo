import type { ClaimContact, ClaimStage, ServiceCaseEvent, ServiceCaseRequirement, TeamMember } from '@del-campo/api'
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
  TIPOS_DE_SINIESTRO,
  candidatosAInterlocutor,
  gestoresDelSiniestro,
  companiasActivas,
  correosDeGestion,
  integrantesAsignables,
  integrantesDelEquipo,
  interlocutores,
  latestBatch,
  NOMBRES_DE_DESTINATARIO,
  NOMBRES_DE_MAIL_APARTE,
  mailsAparte,
  proximoPaso,
  riesgosDeSiniestro,
  siniestro,
  tareas,
} from '@del-campo/api'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { AgendarEnCalendar } from '@/app/_componentes/AgendarEnCalendar'
import { Anotador } from '@/app/_componentes/Anotador'
import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import { Cabecera } from '@/app/_componentes/Cabecera'
import { Conversacion } from '@/app/_componentes/Conversacion'
import { Desplegable, type OpcionDesplegable } from '@/app/_componentes/Desplegable'
import { CampoEditable } from '@/app/_componentes/Edicion'
import { IconoCheck, IconoCopiar, IconoCorreo, IconoReloj, IconoTelefono, IconoWhatsapp } from '@/app/_componentes/Iconos'
import { Retrato, etiquetasDeIntegrantes } from '@/app/_componentes/Retrato'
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
  editarDato,
  esperar,
  moverEtapa,
  noAplica,
  pasarAJuicio,
  reabrir,
  sacarDeJuicio,
  tomar,
} from '../acciones'
import { CasillaDeRequisito } from '../CasillaDeRequisito'
import { CopiarTexto } from '../CopiarTexto'
import { MailDelPaso } from '../MailDelPaso'
import {
  DIAS_POR_VENCER,
  ESPERAS,
  cuandoFue,
  diasEntre,
  esperaDe,
  novedadesParaElCliente,
  numeroDeWhatsapp,
  plazoDeLaCompania,
} from '../senales'
import { SumarInterlocutor } from '../SumarInterlocutor'
import { TextoPlegable } from '../TextoPlegable'

export const dynamic = 'force-dynamic'

const hoyEnMendoza = (): string => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Mendoza' })

/** Quién mueve el siniestro, con palabras cortas para la barra de estado. */
const MUEVE = [
  ['NOS_TOCA', 'Nosotros'],
  ['COMPANIA', 'Compañía'],
  ['CLIENTE', 'Cliente'],
] as const

/** Eventos cuyo texto ya va en la línea: no se repite en un globo. */
const SIN_CUERPO = new Set(['ASIGNACION', 'ETAPA', 'REQUISITO', 'PROPUESTA', 'INTERLOCUTOR'])

/** La etapa a la que llevó un evento de etapa («Documentación → Inspección»). */
const etapaDelEvento = (evento: ServiceCaseEvent): ClaimStage | undefined => {
  const destino = evento.body?.split('→').pop()?.trim()
  // «Pago» se llamaba «Pago o rechazo» hasta el 24/12/2026: la historia vieja lo dice así.
  return CLAIM_STAGES.find((e) => ETAPAS_DE_SINIESTRO[e] === (destino === 'Pago o rechazo' ? 'Pago' : destino))
}

const cumplido = (r: ServiceCaseRequirement): boolean => r.doneAt !== null

const ES_TELEFONO = /^[+\d][\d\s()-]{5,}$/

/** El teléfono o correo escrito en el interlocutor, si no es uno de los que ya tiene en la base. */
const contactoSuelto = (k: ClaimContact): string | null => {
  if (k.contact === null) return null
  const conocidos = new Set([...k.emails.map((e) => e.toLowerCase()), ...k.phones.map((t) => t.replace(/\D/g, ''))])
  const partes = k.contact.split(' · ').filter((p) => !conocidos.has(p.toLowerCase()) && !conocidos.has(p.replace(/\D/g, '')))
  return partes.length === 0 ? null : partes.join(' · ')
}

const haceDias = (dia: string, hoy: string): string => {
  const dias = diasEntre(dia, hoy)
  return dias <= 0 ? 'hoy' : dias === 1 ? 'ayer' : `hace ${String(dias)} d`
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
  const [lote, s, asignables, equipo, companias, contactos, susTareas, correos, riesgos, candidatos, deLaCompania] = await consultar(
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
      gestoresDelSiniestro(principal, id),
    ]),
  )
  if (s === null) notFound()
  const hoy = hoyEnMendoza()
  const cerrado = s.status === 'CERRADA'
  const abierto = !cerrado
  const actual = CLAIM_STAGES.indexOf(s.stage)
  const etapaVista: ClaimStage = (CLAIM_STAGES as readonly string[]).includes(etapaPedida ?? '') ? (etapaPedida as ClaimStage) : s.stage
  const requisitosDe = (e: ClaimStage) => s.case.requirements.filter((r) => r.stage === e)
  const requisitosVistos = requisitosDe(etapaVista)
  const pendientesActual = requisitosDe(s.stage).filter((r) => !cumplido(r))
  const siguiente = CLAIM_STAGES[actual + 1]
  const anterior = CLAIM_STAGES[actual - 1]
  const plazo = plazoDeLaCompania(s, hoy)
  const espera = esperaDe(s.status)
  const aparte = mailsAparte(s)
  const paso = proximoPaso(s, hoy, contactos.some((k) => k.role === 'LIQUIDADOR'))
  const evento = s.eventType === null ? 'Siniestro' : TIPOS_DE_SINIESTRO[s.eventType]
  // Un siniestro traído de Zoho que nadie tocó todavía: su etapa salió de los tildes de Zoho.
  // Las notas traídas de Zoho tienen su fecha de Zoho, anterior a la importación.
  const sinRevisar =
    s.imported && abierto && s.case.events.every((e) => e.kind === 'ALTA' || (s.importedAt !== null && e.createdAt < s.importedAt))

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
  const integrantes = asignables.map(opcionDe)
  const responsableActual = asignables.find((i) => i.email === s.assignedEmail)?.userId ?? ''

  const quien = (r: ServiceCaseRequirement): string | null => {
    if (r.doneAt === null) return cerrado ? 'Sin registrar' : null
    const deZoho = s.importedAt !== null && r.doneAt < s.importedAt
    return [deZoho ? 'En Zoho' : nombreDe(r.doneByEmail), deZoho ? fecha(r.doneAt) : cuandoFue(r.doneAt, hoy)].join(' · ')
  }
  const claseDeEtapa = (i: number): string => {
    if (cerrado && s.stage === 'CIERRE') return 'paso paso--hecho'
    if (i < actual) return 'paso paso--hecho'
    if (i === actual) return cerrado ? 'paso paso--cerrado' : 'paso paso--actual'
    return cerrado ? 'paso paso--omitido' : 'paso'
  }
  const textoAviso = aviso === null ? null : `${aviso.charAt(0).toUpperCase()}${aviso.slice(1)}.`

  /** Qué hizo, en minúscula después del nombre. */
  const describir = (e: ServiceCaseEvent): string => {
    switch (e.kind) {
      case 'ALTA':
        return 'denunció el siniestro'
      case 'NOTA':
        return 'anotó'
      case 'CIERRE':
        return 'cerró el siniestro'
      case 'ASIGNACION':
        return e.body === null || e.body === 'sin responsable' ? 'lo dejó sin responsable' : `se lo asignó a ${nombreDe(e.body)}`
      case 'ETAPA':
        return `lo movió de ${(e.body ?? '').replace('→', 'a')}`
      case 'REQUISITO':
      case 'PROPUESTA':
      case 'INTERLOCUTOR':
        return e.body ?? ''
      case 'ESTADO': {
        if (e.fromStatus === 'CERRADA') return 'reabrió el siniestro'
        const etiqueta = ESPERAS.find(([, , estado]) => estado === e.toStatus)?.[1] ?? ESTADOS_DE_GESTION[e.toStatus ?? 'ABIERTA']
        return `marcó «${etiqueta}»`
      }
    }
  }

  const companiasConLaActual =
    s.insurerId !== null && !companias.some((c) => c.id === s.insurerId)
      ? [...companias, { id: s.insurerId, name: s.insurerName ?? 'Compañía actual' }]
      : companias
  const sinCargar = <span className="sin-cargar">Sin cargar</span>
  const formularioDeJuicio = (
    <form action={pasarAJuicio} className="formulario-lateral">
      <input type="hidden" name="id" value={s.id} />
      <div className="formulario-lateral__par">
        <div className="formulario-lateral__campo">
          <label htmlFor="juicio-desde">Desde</label>
          <input id="juicio-desde" name="desde" type="date" required defaultValue={s.litigation?.since ?? hoy} />
        </div>
        <div className="formulario-lateral__campo">
          <label htmlFor="juicio-proxima">Próxima fecha (opcional)</label>
          <input id="juicio-proxima" name="proxima" type="date" defaultValue={s.litigation?.nextDate ?? ''} />
        </div>
      </div>
      <div className="formulario-lateral__campo">
        <label htmlFor="juicio-estudio">Estudio o abogado (opcional)</label>
        <input id="juicio-estudio" name="estudio" maxLength={200} defaultValue={s.litigation?.lawyer ?? ''} />
      </div>
      <div className="formulario-lateral__campo">
        <label htmlFor="juicio-expediente">Expediente (opcional)</label>
        <input id="juicio-expediente" name="expediente" maxLength={100} defaultValue={s.litigation?.fileNumber ?? ''} />
      </div>
      <BotonEnviar className="boton--secundario boton--chico">{s.litigation === null ? 'Pasar a juicio' : 'Guardar'}</BotonEnviar>
    </form>
  )
  const dato = (campo: string) => ({ accion: editarDato, ocultos: { id: s.id, campo } })

  return (
    <main className="envoltorio envoltorio--ancho siniestros">
      <Cabecera lote={lote} email={principal.email} />
      <nav className="migas" aria-label="Migas de pan">
        <Link href={cerrado ? '/siniestros?historial=1' : '/siniestros'}>Siniestros</Link>
        <span aria-hidden="true">›</span>
        <span>{s.partyName ?? 'Sin nombre'}</span>
      </nav>

      <header className="cabecera-siniestro">
        <div>
          <p className="antetitulo">
            <span>{s.insurerName ?? 'Sin compañía'}</span>
            {s.claimNumber === null ? (
              <a className="chip chip--sin-numero" href="#datos">
                Sin n.º de siniestro
              </a>
            ) : (
              <span>· n.º {s.claimNumber}</span>
            )}
          </p>
          <h1>
            {evento} — {s.partyName ?? 'sin nombre'}
          </h1>
          <p className="cabecera-siniestro__enlaces">
            {cerrado ? (
              <span className="chip">Cerrado</span>
            ) : (
              <span className={`chip chip--etapa etapa-${s.stage}`}>{ETAPAS_DE_SINIESTRO[s.stage]}</span>
            )}
            {s.litigation === null || cerrado ? null : <span className="chip chip--etapa etapa-JUICIO">En juicio</span>}
            <Link href={`/parte/${s.partyId}?seccion=siniestros`}>Ficha del cliente</Link>
            {s.policyNumber === null ? null : s.policyId === null ? (
              <span title="Esta póliza no está en Broker OS">Póliza {s.policyNumber}</span>
            ) : (
              <Link href={`/poliza/${s.policyId}`}>Póliza {s.policyNumber}</Link>
            )}
            {s.driveFolderUrl === null ? null : (
              <a href={s.driveFolderUrl} target="_blank" rel="noreferrer">
                Carpeta de Drive
              </a>
            )}
            {s.imported ? <span className="chip">De Zoho</span> : null}
          </p>
        </div>
        <div className="responsable-siniestro">
          <form action={asignar}>
            <input type="hidden" name="id" value={s.id} />
            <Desplegable
              name="responsable"
              etiqueta="Responsable"
              prefijo="Responsable"
              vacio="Sin responsable"
              valor={responsableActual}
              opciones={integrantes}
              enviarAlElegir
              variante="pastilla"
              alDerecha
            />
          </form>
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

      {abierto ? (
        <div className="barra-siniestro">
          <div className="barra-siniestro__grupo">
            <span className="barra-siniestro__rotulo" id="rotulo-mueve">
              Quién mueve
            </span>
            <form action={esperar} className="mueve" aria-labelledby="rotulo-mueve">
              <input type="hidden" name="id" value={s.id} />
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
          {plazo === null ? null : (
            <a
              href="#plazo"
              className={
                plazo.faltan < 0
                  ? 'chip chip--plazo chip--vencido'
                  : plazo.faltan <= DIAS_POR_VENCER
                    ? 'chip chip--plazo chip--por-vencer'
                    : 'chip chip--plazo'
              }
            >
              {plazo.faltan < 0
                ? `Plazo de la compañía vencido hace ${String(-plazo.faltan)} d`
                : plazo.faltan === 0
                  ? 'La compañía tiene hasta hoy'
                  : `La compañía tiene hasta el ${fecha(plazo.vence)}`}
            </a>
          )}
          <details className="globo barra-siniestro__fin">
            <summary className="boton boton--secundario boton--chico">
              <IconoCopiar />
              Novedades para el cliente
            </summary>
            <div className="globo__panel">
              <h2>Novedades para el cliente</h2>
              <CopiarTexto
                boton="Copiar para WhatsApp"
                texto={novedadesParaElCliente({
                  nombre: s.partyFirstName,
                  insurerName: s.insurerName,
                  claimNumber: s.claimNumber,
                  etapa: s.litigation === null ? ETAPAS_DE_SINIESTRO[s.stage] : 'juicio o mediación',
                  espera,
                })}
              />
            </div>
          </details>
        </div>
      ) : null}

      <div className="ficha-siniestro">
        <div className="ficha-siniestro__principal">
          {paso === null ? null : (
            <section className={paso.tema === 'RECLAMO_RESPUESTA' || paso.tema === 'RECLAMO_PAGO' ? 'tarjeta proximo-paso proximo-paso--urgente' : 'tarjeta proximo-paso'} aria-labelledby="titulo-paso">
              <div>
                <h2 id="titulo-paso" className="proximo-paso__rotulo">
                  Próximo paso
                </h2>
                <p className="proximo-paso__que">{paso.que}</p>
                <p className="meta">
                  {paso.interno ? 'Se resuelve en Del Campo, sin mail' : `Mail a ${NOMBRES_DE_DESTINATARIO[paso.para].toLocaleLowerCase('es')}`}
                  {paso.requisito === null ? null : ` · por «${paso.requisito.nombre}»`}
                </p>
              </div>
              {paso.interno ? null : <MailDelPaso siniestro={s.id} boton="Revisar y enviar el mail" />}
              {aparte.length === 0 ? null : (
                <div className="proximo-paso__aparte">
                  <span className="meta">Si no estás de acuerdo con la respuesta de la compañía:</span>
                  {aparte.map((tema) => (
                    <MailDelPaso key={tema} siniestro={s.id} aparte={tema} boton={NOMBRES_DE_MAIL_APARTE[tema]} />
                  ))}
                </div>
              )}
            </section>
          )}
          {s.litigation === null ? null : (
            <section className="tarjeta etapa-JUICIO juicio" aria-labelledby="titulo-juicio">
              <h2 id="titulo-juicio">{cerrado ? 'Estuvo en juicio' : 'En juicio'}</h2>
              <dl className="kv kv--siniestro">
                <dt>Desde</dt>
                <dd>{fecha(s.litigation.since)}</dd>
                <dt>Estudio o abogado</dt>
                <dd>{s.litigation.lawyer ?? sinCargar}</dd>
                <dt>Expediente</dt>
                <dd>{s.litigation.fileNumber ?? sinCargar}</dd>
                <dt>Próxima fecha</dt>
                <dd>{s.litigation.nextDate === null ? sinCargar : fecha(s.litigation.nextDate)}</dd>
              </dl>
              {abierto ? (
                <>
                  <details className="cerrar-sin-terminar">
                    <summary>Editar los datos del juicio</summary>
                    {formularioDeJuicio}
                  </details>
                  <form action={sacarDeJuicio} className="juicio__salir">
                    <input type="hidden" name="id" value={s.id} />
                    <BotonEnviar className="boton-texto">Sacar de juicio: vuelve a {ETAPAS_DE_SINIESTRO[s.stage]}</BotonEnviar>
                  </form>
                </>
              ) : null}
            </section>
          )}
          <section className="tarjeta" aria-labelledby="etapas">
            <h2 id="etapas">Etapas</h2>

            <ol className="pasos" aria-label="Etapas del siniestro">
              {CLAIM_STAGES.map((etapa, i) => {
                const reqs = requisitosDe(etapa)
                const hechos = reqs.filter(cumplido).length
                const clase = claseDeEtapa(i)
                const estado = clase.includes('hecho')
                  ? ', hecha'
                  : clase.includes('actual')
                    ? ', etapa actual'
                    : clase.includes('cerrado')
                      ? ', cerrado en esta etapa'
                      : ''
                return (
                  <li key={etapa} className={`${clase} etapa-${etapa}${etapa === etapaVista ? ' paso--visto' : ''}`}>
                    <Link
                      href={etapa === s.stage ? `/siniestros/${s.id}` : `/siniestros/${s.id}?etapa=${etapa}`}
                      aria-current={i === actual && abierto ? 'step' : undefined}
                      aria-label={`${ETAPAS_DE_SINIESTRO[etapa]}: ${reqs.length === 0 ? 'sin requisitos' : `${String(hechos)} de ${String(reqs.length)} requisitos`}${estado}${etapa === etapaVista ? ', se muestran sus requisitos' : ''}`}
                      scroll={false}
                    >
                      <span className="paso__punto" aria-hidden="true">
                        {clase.includes('hecho') ? <IconoCheck /> : i + 1}
                      </span>
                      <span className="paso__nombre">{ETAPAS_DE_SINIESTRO[etapa]}</span>
                      <span className="paso__cuenta">{reqs.length === 0 ? '—' : `${String(hechos)}/${String(reqs.length)}`}</span>
                    </Link>
                  </li>
                )
              })}
            </ol>
            <p className="pasos__resumen" aria-hidden="true">
              Etapa {actual + 1} de {CLAIM_STAGES.length} · {ETAPAS_DE_SINIESTRO[s.stage]}
              {requisitosDe(s.stage).length === 0
                ? null
                : ` · ${String(requisitosDe(s.stage).filter(cumplido).length)}/${String(requisitosDe(s.stage).length)}`}
            </p>

            {plazo === null ? null : (
              <div
                id="plazo"
                className={
                  plazo.faltan < 0 ? 'plazo plazo--vencido' : plazo.faltan <= DIAS_POR_VENCER ? 'plazo plazo--por-vencer' : 'plazo'
                }
              >
                <p>
                  {plazo.faltan < 0 ? (
                    <>
                      <strong>
                        Venció el plazo de la compañía hace {-plazo.faltan} {plazo.faltan === -1 ? 'día' : 'días'}.
                      </strong>{' '}
                      Tenía hasta el {fecha(plazo.vence)} para pronunciarse (art. 56, Ley 17.418).
                    </>
                  ) : (
                    <>
                      La compañía tiene hasta el <strong>{fecha(plazo.vence)}</strong> para pronunciarse (
                      {plazo.faltan === 0 ? 'vence hoy' : `faltan ${String(plazo.faltan)} ${plazo.faltan === 1 ? 'día' : 'días'}`}).
                    </>
                  )}
                </p>
                {abierto ? (
                  <AgendarEnCalendar
                    que="PLAZO_DE_SINIESTRO"
                    id={s.id}
                    fecha={plazo.vence}
                    aviso="3"
                    avisos={['', ...AVISOS_DE_AGENDA.map(String)].map((valor) => ({ valor, etiqueta: ETIQUETAS_DE_AVISO[valor] ?? valor }))}
                    boton="Agendar el plazo"
                    ayuda="La compañía tiene 30 días desde que recibió la documentación completa para pronunciarse (art. 56, Ley 17.418). Cuenta desde que se cumplió el último requisito de Documentación."
                  />
                ) : null}
              </div>
            )}

            <div className={`etapa-vista etapa-${etapaVista}`}>
              <h3>
                Requisitos de {ETAPAS_DE_SINIESTRO[etapaVista]}
                {etapaVista === s.stage && abierto ? <span className="chip chip--etapa">Etapa actual</span> : null}
              </h3>
              {requisitosVistos.length === 0 ? (
                <p className="meta">{etapaVista === 'CIERRE' ? 'Sin requisitos: al cerrar se anota cómo terminó.' : 'Sin requisitos.'}</p>
              ) : (
                <ul className="requisitos">
                  {requisitosVistos.map((r) => (
                    <li
                      key={r.id}
                      className={
                        r.notApplicable ? 'requisito requisito--no-aplica' : cumplido(r) ? 'requisito requisito--hecho' : 'requisito'
                      }
                    >
                      {r.notApplicable ? (
                        <span className="requisito__casilla">
                          <input type="checkbox" checked disabled aria-label={`${r.name}: no aplica`} />
                          <span className="requisito__nombre">{r.name}</span>
                        </span>
                      ) : (
                        <CasillaDeRequisito siniestro={s.id} requisito={r.id} nombre={r.name} cumplido={cumplido(r)} bloqueada={cerrado} />
                      )}
                      <span className="requisito__detalle">
                        {quien(r) === null ? null : (
                          <span className="meta">{r.notApplicable ? `No aplica · ${quien(r) ?? ''}` : quien(r)}</span>
                        )}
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
                      <input
                        id="requisito-nuevo"
                        name="nombre"
                        maxLength={200}
                        required
                        placeholder="Por ejemplo: Copia de la denuncia policial"
                      />
                      <BotonEnviar className="boton--secundario boton--chico">Agregar</BotonEnviar>
                    </form>
                  </details>

                  <div className="avance">
                    {s.stage === 'PAGO' || s.stage === 'CIERRE' ? null : pendientesActual.length > 0 ? (
                      <>
                        <button type="button" className="boton" aria-disabled="true" aria-describedby="falta-para-avanzar">
                          Avanzar a {siguiente === undefined ? '' : ETAPAS_DE_SINIESTRO[siguiente]} →
                        </button>
                        <span id="falta-para-avanzar" className="avance__falta">
                          Faltan {pendientesActual.length} de {requisitosDe(s.stage).length}:{' '}
                          {pendientesActual.map((r) => r.name).join(', ')}.
                        </span>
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
                        <p className="meta" id="falta-para-cerrar">
                          Para cerrar falta: {pendientesActual.map((r) => r.name).join(', ')}.
                        </p>
                      ) : null}
                      <div className="campo">
                        <label htmlFor="resultado">Cómo terminó</label>
                        <input
                          id="resultado"
                          name="resultado"
                          required
                          maxLength={2000}
                          placeholder="Por ejemplo: la compañía pagó por transferencia"
                        />
                      </div>
                      <div className="campo">
                        <label htmlFor="monto">Monto liquidado (opcional)</label>
                        <input
                          id="monto"
                          name="monto"
                          inputMode="decimal"
                          placeholder="850.000,50"
                          defaultValue={importeEditable(s.settledAmount)}
                        />
                      </div>
                      <BotonEnviar
                        disabled={pendientesActual.length > 0}
                        aria-describedby={pendientesActual.length > 0 ? 'falta-para-cerrar' : undefined}
                      >
                        Cerrar siniestro
                      </BotonEnviar>
                    </form>
                  ) : null}
                </>
              ) : null}
            </div>

            {abierto ? (
              <details className="cerrar-sin-terminar">
                <summary>Cerrar sin terminar…</summary>
                <form action={cerrarSinTerminar} className="formulario-compacto formulario-compacto--dos">
                  <input type="hidden" name="id" value={s.id} />
                  <label className="sr" htmlFor="motivo">
                    ¿Por qué se cierra?
                  </label>
                  <input
                    id="motivo"
                    name="motivo"
                    required
                    maxLength={2000}
                    placeholder="¿Por qué se cierra? Por ejemplo: el cliente desistió"
                  />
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
            {s.litigation !== null && abierto ? null : (
              <details className="cerrar-sin-terminar">
                <summary>{cerrado ? 'Reabrir y pasar a juicio…' : 'Pasar a juicio o mediación…'}</summary>
                {formularioDeJuicio}
              </details>
            )}
          </section>

          <section className="tarjeta" aria-labelledby="actividad">
            <h2 id="actividad">Actividad</h2>
            <Anotador accion={anotar} id={s.id} />
            <ol className="actividad">
              {[...s.case.events].reverse().map((e) => {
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
                        <p className="actividad__cuerpo">{cuerpo}</p>
                      </div>
                    </li>
                  )
                }
                const etapa = e.kind === 'ETAPA' ? etapaDelEvento(e) : undefined
                return (
                  <li
                    key={e.id}
                    className={etapa === undefined ? 'actividad__hecho' : `actividad__hecho actividad__hecho--etapa etapa-${etapa}`}
                  >
                    <span className="actividad__punto" aria-hidden="true" />
                    <p className="actividad__linea">
                      <strong>{nombre}</strong>
                      {SIN_CUERPO.has(e.kind) && e.kind !== 'ASIGNACION' && e.kind !== 'ETAPA' ? ' · ' : ' '}
                      {describir(e)} · {cuando}
                    </p>
                  </li>
                )
              })}
            </ol>
          </section>

          <details className="tarjeta" id="correos">
            <summary>
              <h2 style={{ display: 'inline' }}>Correos</h2>{' '}
              <span className="meta">
                {correos.hilos.length === 0
                  ? 'ninguno'
                  : `${String(correos.hilos.length)} ${correos.hilos.length === 1 ? 'hilo' : 'hilos'}`}
              </span>
            </summary>
            {correos.hilos.length === 0 ? (
              <p className="meta">
                Para sumar uno, abrilo desde la pestaña Comunicación de la ficha del cliente y elegí este siniestro como tema.
              </p>
            ) : (
              <Conversacion
                correos={correos.correos}
                hilos={new Map(correos.hilos.map((h) => [h.id, h.titulo]))}
                cuenta={principal.email}
              />
            )}
          </details>
        </div>

        <aside className="ficha-siniestro__lateral">
          <section className="tarjeta" id="datos" aria-labelledby="titulo-datos">
            <h2 id="titulo-datos">Datos del siniestro</h2>
            <dl className="kv kv--siniestro">
              <CampoEditable
                etiqueta="Compañía"
                valor={s.insurerId ?? ''}
                tipo="select"
                opciones={[
                  { valor: '', etiqueta: 'Sin compañía' },
                  ...companiasConLaActual.map((c) => ({ valor: c.id, etiqueta: c.name })),
                ]}
                {...dato('compania')}
              >
                {s.insurerName ?? sinCargar}
              </CampoEditable>
              <CampoEditable etiqueta="N.º de siniestro" valor={s.claimNumber ?? ''} largo={60} {...dato('numero')}>
                {s.claimNumber ?? sinCargar}
              </CampoEditable>
              <CampoEditable
                etiqueta="Tipo"
                valor={s.eventType ?? ''}
                tipo="select"
                opciones={[
                  { valor: '', etiqueta: 'Sin tipo' },
                  ...CLAIM_EVENT_TYPES.map((t) => ({ valor: t, etiqueta: TIPOS_DE_SINIESTRO[t] })),
                ]}
                {...dato('tipo')}
              >
                {s.eventType === null ? sinCargar : TIPOS_DE_SINIESTRO[s.eventType]}
              </CampoEditable>
              <CampoEditable
                etiqueta="Riesgo"
                valor={s.risk ?? ''}
                tipo="select"
                opciones={[
                  { valor: '', etiqueta: 'Sin riesgo' },
                  ...(s.risk === null || riesgos.includes(s.risk) ? riesgos : [s.risk, ...riesgos]).map((r) => ({ valor: r, etiqueta: r })),
                ]}
                {...dato('riesgo')}
              >
                {s.risk ?? sinCargar}
              </CampoEditable>
              <CampoEditable etiqueta="Fecha" valor={s.occurredOn ?? ''} tipo="date" {...dato('fecha')}>
                {s.occurredOn === null ? sinCargar : fecha(s.occurredOn)}
              </CampoEditable>
              <CampoEditable etiqueta="Hora" valor={s.occurredTime ?? ''} tipo="time" {...dato('hora')}>
                {s.occurredTime ?? sinCargar}
              </CampoEditable>
              <CampoEditable etiqueta="Lugar" valor={s.location ?? ''} largo={300} {...dato('lugar')}>
                {s.location ?? sinCargar}
              </CampoEditable>
              <CampoEditable etiqueta="Causa" valor={s.cause ?? ''} largo={500} {...dato('causa')}>
                {s.cause ?? sinCargar}
              </CampoEditable>
              <CampoEditable etiqueta="Estimado" valor={importeEditable(s.estimatedAmount)} tipo="importe" {...dato('estimado')}>
                {s.estimatedAmount === null ? sinCargar : importe(s.estimatedAmount, s.currency)}
              </CampoEditable>
              <CampoEditable etiqueta="Liquidado" valor={importeEditable(s.settledAmount)} tipo="importe" {...dato('liquidado')}>
                {s.settledAmount === null ? sinCargar : importe(s.settledAmount, s.currency)}
              </CampoEditable>
              <CampoEditable
                etiqueta="Moneda"
                valor={s.currency}
                tipo="select"
                opciones={[
                  { valor: 'ARS', etiqueta: 'Pesos' },
                  { valor: 'USD', etiqueta: 'Dólares' },
                ]}
                {...dato('moneda')}
              >
                {s.currency === 'USD' ? 'Dólares' : 'Pesos'}
              </CampoEditable>
              <CampoEditable etiqueta="Carpeta" valor={s.driveFolderUrl ?? ''} tipo="url" {...dato('carpeta')}>
                {s.driveFolderUrl === null ? (
                  sinCargar
                ) : (
                  <a href={s.driveFolderUrl} target="_blank" rel="noreferrer">
                    Abrir en Drive
                  </a>
                )}
              </CampoEditable>
            </dl>
            <dl className="kv kv--siniestro kv--apilado">
              <CampoEditable
                etiqueta="Descripción del siniestro"
                valor={s.narrative ?? ''}
                tipo="texto-largo"
                largo={5000}
                {...dato('relato')}
              >
                {s.narrative === null ? sinCargar : <TextoPlegable texto={s.narrative} />}
              </CampoEditable>
              <CampoEditable
                etiqueta="Relato del asegurado"
                valor={s.insuredStatement ?? ''}
                tipo="texto-largo"
                largo={5000}
                {...dato('relatoAsegurado')}
              >
                {s.insuredStatement === null ? sinCargar : <TextoPlegable texto={s.insuredStatement} />}
              </CampoEditable>
            </dl>
          </section>

          <section className="tarjeta" id="interlocutores" aria-labelledby="titulo-interlocutores">
            <h2 id="titulo-interlocutores">Interlocutores</h2>
            {contactos.length === 0 ? <p className="meta">Todavía no hay interlocutores.</p> : null}
            <ul className="interlocutores">
              {contactos.map((k) => {
                const suelto = contactoSuelto(k)
                const telefono = k.phones[0] ?? (suelto !== null && ES_TELEFONO.test(suelto) ? suelto : undefined)
                const whatsapp = telefono === undefined ? null : numeroDeWhatsapp(telefono)
                const correo = k.emails[0]
                const atiende =
                  k.assignedUserId === null
                    ? null
                    : k.assignedToMe
                      ? 'vos'
                      : (porUsuario.get(k.assignedUserId)?.name ?? k.assignedEmail ?? 'un integrante dado de baja')
                const datos = [...k.phones, ...k.emails, ...(suelto === null ? [] : [suelto])]
                return (
                  <li key={k.id} className="interlocutor">
                    <div className="interlocutor__cabeza">
                      <div className="interlocutor__quien">
                        <span className="chip">{ROLES_DE_INTERLOCUTOR[k.role]}</span>
                        <span className="interlocutor__nombre">
                          {k.partyId === null ? k.name : <Link href={`/parte/${k.partyId}`}>{k.name}</Link>}
                        </span>
                      </div>
                      <div className="interlocutor__medios">
                        {telefono === undefined ? null : (
                          <a
                            className="boton-medio"
                            href={`tel:${telefono.replace(/[^\d+]/g, '')}`}
                            aria-label={`Llamar a ${k.name}`}
                            title={`Llamar: ${telefono}`}
                          >
                            <IconoTelefono />
                          </a>
                        )}
                        {whatsapp === null ? null : (
                          <a
                            className="boton-medio boton-medio--whatsapp"
                            href={`https://wa.me/${whatsapp}`}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={`Escribirle a ${k.name} por WhatsApp`}
                            title="WhatsApp"
                          >
                            <IconoWhatsapp />
                          </a>
                        )}
                        {correo === undefined ? null : (
                          <a
                            className="boton-medio"
                            href={`mailto:${correo}`}
                            aria-label={`Escribirle a ${k.name} por correo`}
                            title={correo}
                          >
                            <IconoCorreo />
                          </a>
                        )}
                      </div>
                    </div>
                    {datos.length === 0 ? null : <p className="interlocutor__datos">{datos.join(' · ')}</p>}
                    {k.pending === null ? (
                      <p className="interlocutor__nada">Nada pendiente</p>
                    ) : (
                      <p className="interlocutor__pendiente">
                        <strong>Pendiente:</strong> {k.pending}
                      </p>
                    )}
                    <p className="interlocutor__meta">
                      {k.lastContactOn === null ? 'Sin contacto registrado' : `Último contacto ${haceDias(k.lastContactOn, hoy)}`}
                      {atiende === null ? null : ` · Lo atiende ${atiende}`}
                    </p>
                    {abierto ? (
                      <div className="interlocutor__acciones">
                        <details>
                          <summary>Hablé hoy</summary>
                          <form action={contactoDeHoy} className="formulario-compacto formulario-compacto--dos">
                            <input type="hidden" name="id" value={s.id} />
                            <input type="hidden" name="interlocutor" value={k.id} />
                            <label className="sr" htmlFor={`hable-${k.id}`}>
                              Qué se habló con {k.name}
                            </label>
                            <input id={`hable-${k.id}`} name="comentario" maxLength={500} placeholder="Qué se habló (opcional)" />
                            <BotonEnviar className="boton--chico">Anotar</BotonEnviar>
                          </form>
                        </details>
                        <details>
                          <summary>Cambiar pendiente o quién lo atiende</summary>
                          <form action={cambiarDeInterlocutor} className="formulario-lateral">
                            <input type="hidden" name="id" value={s.id} />
                            <input type="hidden" name="interlocutor" value={k.id} />
                            <div className="formulario-lateral__campo">
                              <label htmlFor={`pendiente-${k.id}`}>Pendiente</label>
                              <input
                                id={`pendiente-${k.id}`}
                                name="pendiente"
                                maxLength={300}
                                defaultValue={k.pending ?? ''}
                                placeholder="Vacío: nada pendiente"
                              />
                            </div>
                            <div className="formulario-lateral__campo">
                              <label htmlFor={`responsable-${k.id}`}>Lo atiende</label>
                              <Desplegable
                                id={`responsable-${k.id}`}
                                name="responsable"
                                etiqueta="Lo atiende"
                                vacio="Nadie"
                                valor={k.assignedUserId ?? ''}
                                opciones={integrantes}
                              />
                            </div>
                            <BotonEnviar className="boton--secundario boton--chico">Guardar</BotonEnviar>
                          </form>
                        </details>
                      </div>
                    ) : null}
                  </li>
                )
              })}
            </ul>
            {abierto ? (
              <details className="sumar-interlocutor">
                <summary>+ Sumar interlocutor</summary>
                <SumarInterlocutor
                  siniestro={s.id}
                  roles={CLAIM_CONTACT_ROLES.map((r) => ({ valor: r, etiqueta: ROLES_DE_INTERLOCUTOR[r] }))}
                  candidatos={candidatos}
                  grupos={{ CLIENTE: 'Del cliente', ...CATEGORIAS_DE_PROVEEDOR }}
                  integrantes={integrantes}
                  compania={deLaCompania.company === null ? null : { partyId: deLaCompania.company.partyId, nombre: deLaCompania.company.name }}
                  gestores={deLaCompania.handlers.map((g) => ({ id: g.id, nombre: g.name, telefono: g.phone, mail: g.email }))}
                />
              </details>
            ) : null}
          </section>

          <section className="tarjeta" aria-labelledby="titulo-tareas">
            <div className="encabezado-tarjeta">
              <h2 id="titulo-tareas">Tareas</h2>
              <Link className="encabezado-tarjeta__accion" href={`/tareas/nueva?gestion=${s.id}`}>
                + Nueva tarea
              </Link>
            </div>
            {susTareas.length === 0 ? (
              <p className="meta">Sin tareas.</p>
            ) : (
              <ul className="tareas-siniestro">
                {susTareas.map((t) => (
                  <li key={t.id}>
                    <Link href={`/tareas/${t.id}`}>{t.title}</Link>
                    <span className="meta">
                      {' '}
                      · {ESTADOS_DE_TAREA[t.status]} · {t.assignedToMe ? 'vos' : (t.assignedName ?? t.assignedEmail ?? 'sin responsable')}
                      {t.dueDate === null ? null : ` · vence ${fecha(t.dueDate)}`}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </main>
  )
}
