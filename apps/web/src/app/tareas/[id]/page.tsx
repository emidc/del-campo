import {
  AVISOS_DE_AGENDA,
  ETIQUETAS_DE_AVISO,
  ESTADOS_DE_TAREA,
  PRIORIDADES_DE_TAREA,
  SEGUIMIENTOS_DE_TAREA,
  TASK_FOLLOW_UPS,
  TASK_PRIORITIES,
  TASK_STATUSES,
  gestiones,
  latestBatch,
  origenDeTarea,
  responsablesPosibles,
  tarea,
} from '@del-campo/api'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { AgendarEnCalendar } from '@/app/_componentes/AgendarEnCalendar'
import { errorDeAgenda } from '@/app/agenda/errores'
import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import { Cabecera } from '@/app/_componentes/Cabecera'
import { CargaDeAgente } from '@/app/_componentes/CargaDeAgente'
import { CampoEditable, EliminarConDialogo, TituloEditable } from '@/app/_componentes/Edicion'
import { Retrato, etiquetasDeIntegrantes } from '@/app/_componentes/Retrato'
import { comentar, editarCampo, eliminar, pasar, renombrar } from '@/app/tareas/acciones'
import { CasillaSemanal } from '@/app/tareas/CasillaSemanal'
import { renglonesDeHistoria } from '@/app/tareas/historia'
import { fecha, fechaHora } from '@/lib/formato'
import { consultar, requireAdmitted } from '@/lib/sesion'

import { AccionesDelEquipo } from './AccionesDelEquipo'
import { Historia } from './Historia'

export const dynamic = 'force-dynamic'

export default async function TareaPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ readonly id: string }>
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const principal = await requireAdmitted()
  const { id } = await params
  const sinAgendar = (await searchParams).agenda
  const [lote, t, origen] = await consultar(Promise.all([latestBatch(principal), tarea(principal, id), origenDeTarea(principal, id)]))
  if (t === null) notFound()
  const [integrantes, gestionesDelCliente] = await consultar(
    Promise.all([
      responsablesPosibles(principal, t.partyId),
      t.partyId === null ? Promise.resolve([]) : gestiones(principal, { partyId: t.partyId, includeClosed: true }),
    ]),
  )
  const etiquetas = etiquetasDeIntegrantes(integrantes)
  const responsable = integrantes.find((i) => i.userId === t.assignedUserId)
  const opcionesDeIntegrantes = integrantes.map((i) => ({ userId: i.userId, etiqueta: etiquetas.get(i) ?? i.name }))
  const campo = (nombre: string) => ({ id: t.id, campo: nombre })

  return (
    <main className="envoltorio envoltorio--ancho">
      <Cabecera lote={lote} email={principal.email} />
      <nav className="migas" aria-label="Migas de pan">
        <Link href="/tareas">Tareas</Link>
        <span aria-hidden="true">›</span>
        <span>{t.title}</span>
      </nav>
      <header className="encabezado">
        <div>
          <p className="antetitulo">Tarea</p>
          <TituloEditable titulo={t.title} etiqueta="Nombre de la tarea" accion={renombrar} ocultos={{ id: t.id }} />
          <div className="chips">
            <span className="chip">{ESTADOS_DE_TAREA[t.status]}</span>
            {t.priority === null ? null : <span className="chip">Prioridad {PRIORIDADES_DE_TAREA[t.priority].toLowerCase()}</span>}
            {t.followUp === null ? null : <span className="chip">{SEGUIMIENTOS_DE_TAREA[t.followUp]}</span>}
            {t.dueDate === null ? null : <span className="chip">Vence {fecha(t.dueDate)}</span>}
          </div>
          {origen === null ? null : <CargaDeAgente carga={origen} verbo="Creada" />}
        </div>
        <div className="fila">
          <EliminarConDialogo boton="Eliminar tarea" titulo={`¿Eliminar la tarea «${t.title}»?`} accion={eliminar} ocultos={{ id: t.id }}>
            <p>Se borran la tarea, sus acciones y su historia. La eliminación es definitiva y no se puede deshacer.</p>
          </EliminarConDialogo>
        </div>
      </header>

      {typeof sinAgendar === 'string' ? (
        <p className="estado estado--aviso" role="alert">
          La tarea se creó, pero no se pudo agendar en Google Calendar. {errorDeAgenda(sinAgendar)}
        </p>
      ) : null}

      <section className="tarjeta ficha-datos">
        <div className="datos-tarea">
          <dl className="kv">
            <dt>Cliente</dt>
            <dd className="nombre">
              {t.partyId === null ? 'Sin cliente' : <Link href={`/parte/${t.partyId}`}>{t.partyName ?? 'sin nombre'}</Link>}
            </dd>
            <CampoEditable
              etiqueta="Estado"
              valor={t.status}
              tipo="select"
              opciones={TASK_STATUSES.map((e) => ({ valor: e, etiqueta: ESTADOS_DE_TAREA[e] }))}
              accion={editarCampo}
              ocultos={campo('estado')}
            >
              {ESTADOS_DE_TAREA[t.status]}
            </CampoEditable>
            <CampoEditable etiqueta="Vencimiento" valor={t.dueDate ?? ''} tipo="date" accion={editarCampo} ocultos={campo('vencimiento')}>
              {t.dueDate === null ? 'Sin fecha' : fecha(t.dueDate)}
            </CampoEditable>
            <CampoEditable
              etiqueta="Prioridad"
              valor={t.priority ?? ''}
              tipo="select"
              opciones={[
                { valor: '', etiqueta: 'Sin prioridad' },
                ...TASK_PRIORITIES.map((p) => ({ valor: p, etiqueta: PRIORIDADES_DE_TAREA[p] })),
              ]}
              accion={editarCampo}
              ocultos={campo('prioridad')}
            >
              {t.priority === null ? '—' : PRIORIDADES_DE_TAREA[t.priority]}
            </CampoEditable>
          </dl>
          <dl className="kv">
            <CampoEditable
              etiqueta="Seguimiento"
              valor={t.followUp ?? ''}
              tipo="select"
              opciones={[
                { valor: '', etiqueta: 'Sin seguimiento' },
                ...TASK_FOLLOW_UPS.map((s) => ({ valor: s, etiqueta: SEGUIMIENTOS_DE_TAREA[s] })),
              ]}
              accion={editarCampo}
              ocultos={campo('seguimiento')}
            >
              {t.followUp === null ? '—' : SEGUIMIENTOS_DE_TAREA[t.followUp]}
            </CampoEditable>
            <CampoEditable
              etiqueta="Responsable"
              valor={t.assignedUserId ?? ''}
              tipo="select"
              opciones={[{ valor: '', etiqueta: 'Sin responsable' }, ...integrantes.map((i) => ({ valor: i.userId, etiqueta: etiquetas.get(i) ?? i.name }))]}
              accion={editarCampo}
              ocultos={campo('responsable')}
            >
              {t.assignedUserId === null ? (
                'Nadie'
              ) : (
                <span className="persona">
                  <Retrato usuario={t.assignedUserId} nombre={t.assignedName ?? ''} conFoto={responsable?.hasPhoto ?? false} />
                  <span>{t.assignedName ?? 'integrante dado de baja'}</span>
                </span>
              )}
            </CampoEditable>
            <dt>Tarea de la semana</dt>
            <dd>
              <CasillaSemanal key={String(t.weekly)} tarea={t.id} semanal={t.weekly} />
            </dd>
            <CampoEditable
              etiqueta="Gestión"
              valor={t.serviceCaseId ?? ''}
              tipo="select"
              opciones={[
                { valor: '', etiqueta: 'Sin gestión' },
                ...gestionesDelCliente.map((g) => ({ valor: g.id, etiqueta: g.title })),
              ]}
              accion={editarCampo}
              ocultos={campo('gestion')}
            >
              {t.serviceCaseId === null ? '—' : <Link href={`/gestiones/${t.serviceCaseId}`}>{t.serviceCaseTitle}</Link>}
            </CampoEditable>
          </dl>
          <dl className="kv">
            <dt>Póliza</dt>
            <dd>{t.policyId === null ? '—' : <Link href={`/poliza/${t.policyId}`}>{t.policyNumber}</Link>}</dd>
            <dt>Creada</dt>
            <dd>{fechaHora(t.createdAt)}</dd>
            <dt>Fecha de cierre</dt>
            <dd>{t.doneAt === null ? '—' : fechaHora(t.doneAt)}</dd>
          </dl>
        </div>
        {t.status === 'HECHA' ? null : (
          <AgendarEnCalendar
            que="TAREA"
            id={t.id}
            fecha={t.dueDate ?? ''}
            aviso="1"
            avisos={['', ...AVISOS_DE_AGENDA.map(String)].map((valor) => ({ valor, etiqueta: ETIQUETAS_DE_AVISO[valor] ?? valor }))}
          />
        )}
      </section>

      <div className="grid-2 grid-2--par">
        <div>
          <section className="tarjeta">
            <h2>Acciones del equipo</h2>
            <AccionesDelEquipo tarea={t.id} acciones={t.actions} integrantes={opcionesDeIntegrantes} />

            <h3>Pasar a otra persona</h3>
            <form action={pasar} className="formulario-compacto">
              <input type="hidden" name="id" value={t.id} />
              <div className="campo">
                <label htmlFor="responsable">Nuevo responsable</label>
                <select id="responsable" name="responsable" defaultValue={t.assignedUserId ?? ''}>
                  <option value="">Sin responsable</option>
                  {opcionesDeIntegrantes.map((i) => (
                    <option key={i.userId} value={i.userId}>
                      {i.etiqueta}
                    </option>
                  ))}
                </select>
              </div>
              <div className="campo campo--ancho">
                <label htmlFor="comentario-pase">Comentario (opcional)</label>
                <input id="comentario-pase" name="comentario" maxLength={2000} />
              </div>
              <div className="acciones">
                <BotonEnviar>Pasar</BotonEnviar>
              </div>
            </form>
          </section>

          <section className="tarjeta" style={{ marginTop: 18 }}>
            <h2>Comentar</h2>
            <form action={comentar}>
              <input type="hidden" name="id" value={t.id} />
              <div className="campo">
                <label htmlFor="comentario">Comentario</label>
                <textarea id="comentario" name="comentario" rows={3} required />
              </div>
              <div className="acciones" style={{ marginTop: 10 }}>
                <BotonEnviar>Comentar</BotonEnviar>
              </div>
            </form>
          </section>
        </div>

        <section className="tarjeta">
          <Historia
            eventos={renglonesDeHistoria(t.events)}
          />
        </section>
      </div>
    </main>
  )
}
