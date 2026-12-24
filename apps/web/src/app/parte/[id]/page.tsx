import {
  ACTIVITY_MAX,
  CATEGORIAS_DE_PROVEEDOR,
  MANUAL_PROVIDER_CATEGORIES,
  ESTADOS_DE_TAREA,
  ORIGENES_DE_PROSPECTO,
  PROSPECT_ORIGINS,
  DESCRIPTION_MAX,
  RATINGS,
  DIAS_DE_COMUNICACION,
  bloqueosDeContacto,
  comunicacionDeCliente,
  temasDeCliente,
  contactosDeCliente,
  describirBloqueos,
  enVigencia,
  estadoDeProspecto,
  estadoDeProveedor,
  gestiones,
  integrantesDelEquipo,
  notasDeCliente,
  latestBatch,
  party,
  responsableDeMensajes,
  resumenDeSiniestralidad,
  siniestralidad,
  siniestros,
  tareas,
  todayInMendoza,
  automotoresDeCliente,
  ubicacionesDeCliente,
  accesosDeCompania,
  gestoresDeCompania,
  portalesConClave,
  CARD_BRAND_LABELS,
  CARD_BRANDS,
  SUGGESTED_BANKS,
  mediosDePago,
  mediosDePagoConClave,
} from '@del-campo/api'
import type { Principal } from '@del-campo/api'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'

import { Cabecera } from '@/app/_componentes/Cabecera'
import { CampoEditable, EliminarConDialogo, NombreEditable } from '@/app/_componentes/Edicion'
import { Retrato, etiquetasDeIntegrantes } from '@/app/_componentes/Retrato'
import { fechaDeHoy } from '@/lib/criterios'
import { cambiarCategoria } from '@/app/clientes/proveedores/acciones'
import { FilaDeGestion } from '@/app/gestiones/FilaDeGestion'
import { ordenDeGestiones } from '@/app/gestiones/senales'
import { TablaDeSiniestros } from '@/app/siniestros/TablaDeSiniestros'
import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import { fecha, importe, instante } from '@/lib/formato'
import { consultar, requireAdmitted } from '@/lib/sesion'

import {
  eliminar,
  guardarActividad,
  guardarCalificacion,
  guardarCarpeta,
  guardarCuit,
  guardarDescripcion,
  guardarCuil,
  guardarDni,
  guardarNacimiento,
  guardarNombre,
  guardarOrigen,
  guardarRazonSocial,
  guardarResponsableDeMensajes,
} from './acciones'
import type { NotaDeFicha } from './Notas'
import { NuevaNota, TarjetaDeNota } from './Notas'
import { TarjetaDePortal } from './PortalDeCompania'
import { TarjetaDeGestores } from './GestoresDeCompania'
import { TarjetaDeMediosDePago } from './MediosDePago'
import { FilaDeAutomotor, NuevoAutomotor } from '@/app/_automotores/Automotores'
import { DireccionEditable, FilaDeUbicacion, NuevaUbicacion } from './Direccion'

import { CANALES, Comunicacion, desdeDeLaVentana, temaDeLaUrl, type Canal } from './Comunicacion'
import { SeccionRiesgos } from './SeccionRiesgos'
import type { FiltrosDeRiesgos } from './riesgos'
import { esBanda, esSubseccion } from './riesgos'
import { AsociarContacto, AsociarEmpresa, ConvertirEnCliente, FilaDeContacto, NuevoContacto, QuitarDeEmpresa } from './Contactos'

export const dynamic = 'force-dynamic'

const SECCIONES = ['resumen', 'polizas', 'riesgos', 'gestiones', 'siniestros', 'tareas', 'comunicacion', 'notas'] as const

/** La siniestralidad del resumen cuenta los últimos tres años. */
const ANIOS_DE_SINIESTRALIDAD = 3
type Seccion = (typeof SECCIONES)[number]

const esSeccion = (valor: string | undefined): valor is Seccion =>
  valor !== undefined && (SECCIONES as readonly string[]).includes(valor)

const esCanal = (valor: string | undefined): valor is Canal => valor !== undefined && (CANALES as readonly string[]).includes(valor)

/** Hasta cuántos días atrás se puede pedir con «Ver anteriores». */
const DIAS_MAXIMOS = 3650

/** La ficha de un cliente, persona o empresa, con sus secciones en pestañas como en el prototipo. */
export default async function PartePage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ readonly id: string }>
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const principal = await requireAdmitted()
  const { id } = await params
  const parametros = await searchParams
  const crudo = parametros.seccion
  const pedida = Array.isArray(crudo) ? crudo[0] : crudo
  const unico = (clave: string): string | undefined => {
    const valor = parametros[clave]
    return Array.isArray(valor) ? valor[0] : valor
  }
  const listaPedida = unico('lista')
  const subRiesgos = esSubseccion(listaPedida) ? listaPedida : 'resumen'
  const itemRiesgo = unico('item') ?? null
  const bandaPedida = unico('banda')
  const filtrosRiesgos: FiltrosDeRiesgos = {
    banda: esBanda(bandaPedida) ? bandaPedida : null,
    tratamiento: unico('tratamiento') ?? null,
    celda: /^[1-5]-[0-4]$/.test(unico('celda') ?? '') ? (unico('celda') ?? null) : null,
    buscar: (unico('q') ?? '').slice(0, 120),
  }
  const asOf = fechaDeHoy()
  // La pestaña Correos pasó a ser parte de Comunicación: sus enlaces viejos llevan ahí, filtrados.
  const pideComunicacion = pedida === 'comunicacion' || pedida === 'correos'
  const canalPedido = unico('canal')
  const canal: Canal = pedida === 'correos' ? 'correo' : esCanal(canalPedido) ? canalPedido : 'todo'
  const diasPedidos = Number(unico('dias') ?? DIAS_DE_COMUNICACION)
  const dias = Number.isInteger(diasPedidos) && diasPedidos > 0 ? Math.min(diasPedidos, DIAS_MAXIMOS) : DIAS_DE_COMUNICACION
  const tema = temaDeLaUrl(unico('tema'))
  const desdeSiniestralidad = new Date(`${asOf}T12:00:00Z`)
  desdeSiniestralidad.setUTCFullYear(desdeSiniestralidad.getUTCFullYear() - ANIOS_DE_SINIESTRALIDAD)
  const [lote, vista, susGestiones, susTareas, comunicacion, susTemas, susContactos, bloqueos, prospecto, integrantes, responsableId, susNotas, susAutomotores, susSiniestros, registro, proveedor, susUbicaciones] = await consultar(
    Promise.all([
      latestBatch(principal),
      party(principal, id, asOf, new Date().toISOString()),
      gestiones(principal, { onlyMine: false, includeClosed: true, partyId: id, excludeClaims: true }),
      tareas(principal, { onlyMine: false, includeDone: true, partyId: id }),
      // WhatsApp y los correos sólo se leen para la pestaña Comunicación.
      pideComunicacion ? comunicacionDeCliente(principal, id, desdeDeLaVentana(dias), tema) : Promise.resolve(null),
      pideComunicacion ? temasDeCliente(principal, id) : Promise.resolve([]),
      contactosDeCliente(principal, id),
      bloqueosDeContacto(principal, id),
      estadoDeProspecto(principal, id),
      integrantesDelEquipo(principal),
      responsableDeMensajes(principal, id),
      notasDeCliente(principal, id),
      automotoresDeCliente(principal, id),
      // La lista sólo para su pestaña: el resto de la ficha usa los conteos de `siniestralidad`.
      pedida === 'siniestros' ? siniestros(principal, { scope: 'TODOS', partyId: id, limit: 500 }) : Promise.resolve(null),
      siniestralidad(principal, { partyId: id }, desdeSiniestralidad.toISOString().slice(0, 10)),
      estadoDeProveedor(principal, id),
      ubicacionesDeCliente(principal, id),
    ]),
  )
  if (vista === null) notFound()
  const etiquetasEquipo = etiquetasDeIntegrantes(integrantes)
  const responsable = integrantes.find((i) => i.userId === responsableId)

  const esEmpresa = vista.kind === 'ORGANIZATION'
  const esProspecto = prospecto?.active === true
  const origen = prospecto?.origin ?? null
  const seccion: Seccion = pideComunicacion ? 'comunicacion' : esSeccion(pedida) && (pedida !== 'riesgos' || esEmpresa) ? pedida : 'resumen'
  const gestionesAbiertas = susGestiones.filter((g) => g.status !== 'CERRADA').length
  const tareasPendientes = susTareas.filter((t) => t.status !== 'HECHA').length
  const siniestrosEnCurso = registro.open
  const lineaDeSiniestralidad = resumenDeSiniestralidad(registro, ANIOS_DE_SINIESTRALIDAD)
  const verArchivadas = unico('archivadas') === '1'
  const notas: NotaDeFicha[] = susNotas.map((n) => ({
    id: n.id,
    titulo: n.title,
    texto: n.body,
    archivada: n.archived,
    meta: [
      n.author ?? 'Sin autor',
      instante(n.createdAt),
      n.source === 'Zoho' ? 'Zoho' : null,
      n.updatedAt === null ? null : `Modificada por ${n.updatedBy ?? 'el equipo'} el ${instante(n.updatedAt)}`,
    ]
      .filter((dato) => dato !== null)
      .join(' · '),
  }))
  const notasActivas = notas.filter((n) => !n.archivada)
  const notasArchivadas = notas.filter((n) => n.archivada)
  const hoyEnMendoza = todayInMendoza()
  const polizasVigentes = enVigencia(vista.policies, hoyEnMendoza)

  const pestanas: readonly (readonly [Seccion, string])[] = [
    ['resumen', 'Resumen'],
    ['polizas', `Pólizas (${String(polizasVigentes.length)})`],
    ...(esEmpresa ? ([['riesgos', 'Riesgos']] as const) : []),
    ['gestiones', `Gestiones (${String(gestionesAbiertas)})`],
    ['siniestros', `Siniestros (${String(siniestrosEnCurso)})`],
    ['tareas', `Tareas (${String(tareasPendientes)})`],
    ['comunicacion', 'Comunicación'],
    ['notas', `Notas (${String(notasActivas.length)})`],
  ]

  return (
    <main className="envoltorio">
      <Cabecera lote={lote} email={principal.email} />

      <nav className="migas" aria-label="Migas de pan">
        {proveedor !== null ? (
          <Link href="/clientes?tipo=proveedores">Proveedores</Link>
        ) : esProspecto ? (
          <Link href="/clientes?tipo=prospectos">Prospectos</Link>
        ) : (
          <Link href={esEmpresa ? '/clientes' : '/clientes?tipo=personas'}>Clientes</Link>
        )}
        <span aria-hidden="true">›</span>
        <span>{vista.displayName}</span>
      </nav>
      <header className="encabezado">
        <div>
          <p className="antetitulo">
            {esProspecto ? 'Prospecto · ' : ''}
            {proveedor === null ? (esEmpresa ? 'Empresa' : 'Persona') : `Proveedor · ${CATEGORIAS_DE_PROVEEDOR[proveedor.category]}`}
          </p>
          <h1>{vista.displayName}</h1>
          <div className="chips">
            {vista.cuit === null ? null : <span className="chip">CUIT {vista.cuit}</span>}
            {vista.dni === null ? null : <span className="chip">DNI {vista.dni}</span>}
          </div>
          {proveedor === null || proveedor.insurer ? null : (
            <form action={cambiarCategoria} className="formulario-compacto formulario-compacto--dos">
              <input type="hidden" name="parte" value={vista.partyId} />
              <label className="sr" htmlFor="categoria-proveedor">
                Categoría del proveedor
              </label>
              <select id="categoria-proveedor" name="categoria" defaultValue={proveedor.category}>
                {MANUAL_PROVIDER_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {CATEGORIAS_DE_PROVEEDOR[c]}
                  </option>
                ))}
              </select>
              <BotonEnviar className="boton--secundario boton--chico">Cambiar categoría</BotonEnviar>
            </form>
          )}
        </div>
        <div className="fila">
          {esProspecto ? <ConvertirEnCliente parte={vista.partyId} /> : null}
          <Link className="boton boton--secundario" href={`/tareas/nueva?parte=${id}`}>
            Nueva tarea
          </Link>
          {proveedor === null ? (
            <>
              <Link className="boton boton--secundario" href={`/siniestros/nuevo?parte=${id}`}>
                Denunciar siniestro
              </Link>
              <Link className="boton" href={`/gestiones/nueva?parte=${id}`}>
                Nueva gestión
              </Link>
            </>
          ) : null}
          <EliminarConDialogo
            boton={esEmpresa ? 'Eliminar cliente' : 'Eliminar contacto'}
            titulo={
              bloqueos.length > 0
                ? `No se puede eliminar ${esEmpresa ? 'este cliente' : 'este contacto'}`
                : `¿Eliminar a ${vista.displayName}?`
            }
            accion={eliminar}
            ocultos={{ parte: vista.partyId, tipo: esEmpresa ? 'empresa' : 'persona' }}
            bloqueo={bloqueos.length > 0 ? `${describirBloqueos(bloqueos)} Para eliminarlo no tiene que tener pólizas, gestiones ni tareas, en ningún estado.` : null}
          >
            <p>
              {esEmpresa
                ? `Se borran ${vista.displayName}, sus teléfonos, mails y vínculos con contactos. Las fichas de sus contactos siguen en Clientes.`
                : `Se borran ${vista.displayName}, sus teléfonos, mails y vínculos con empresas.`}{' '}
              La eliminación es definitiva y no se puede deshacer.
            </p>
          </EliminarConDialogo>
        </div>
      </header>

      {parametros.convertido === '1' && !esProspecto ? (
        <p className="estado" role="status">
          Ahora es cliente: aparece en {esEmpresa ? 'Empresas' : 'Personas'}.
        </p>
      ) : null}

      <nav className="pestanas" aria-label="Secciones de la ficha">
        {pestanas.map(([clave, texto]) => (
          <Link
            key={clave}
            href={clave === 'resumen' ? `/parte/${id}` : `/parte/${id}?seccion=${clave}`}
            aria-current={clave === seccion ? 'page' : undefined}
          >
            {texto}
          </Link>
        ))}
      </nav>

      {seccion === 'resumen' ? (
        <div className="grid-2">
          <div>
          <section className="tarjeta">
            <h2>Datos</h2>
            <dl className="kv">
              {esEmpresa ? (
                <CampoEditable
                  etiqueta="Razón social"
                  valor={vista.displayName}
                  accion={guardarRazonSocial}
                  ocultos={{ parte: vista.partyId }}
                >
                  <span className="nombre">{vista.displayName}</span>
                </CampoEditable>
              ) : (
                <NombreEditable
                  nombre={vista.firstName ?? ''}
                  apellido={vista.lastName ?? ''}
                  accion={guardarNombre}
                  ocultos={{ parte: vista.partyId }}
                >
                  {vista.displayName}
                </NombreEditable>
              )}
              {esEmpresa ? (
                <CampoEditable etiqueta="CUIT" valor={vista.cuit ?? ''} accion={guardarCuit} ocultos={{ parte: vista.partyId }}>
                  {vista.cuit ?? '—'}
                </CampoEditable>
              ) : (
                <>
                  <CampoEditable etiqueta="DNI" valor={vista.dni ?? ''} accion={guardarDni} ocultos={{ parte: vista.partyId }}>
                    {vista.dni ?? '—'}
                  </CampoEditable>
                  <CampoEditable etiqueta="CUIT o CUIL" valor={vista.cuil ?? ''} accion={guardarCuil} ocultos={{ parte: vista.partyId }}>
                    {vista.cuil ?? '—'}
                  </CampoEditable>
                  <CampoEditable
                    etiqueta="Fecha de nacimiento"
                    tipo="date"
                    valor={vista.birthDate ?? ''}
                    accion={guardarNacimiento}
                    ocultos={{ parte: vista.partyId }}
                  >
                    {vista.birthDate === null ? '—' : fecha(vista.birthDate)}
                  </CampoEditable>
                </>
              )}
              <DireccionEditable parte={vista.partyId} direccion={vista.address} />
              <CampoEditable
                etiqueta="Descripción"
                valor={vista.description ?? ''}
                largo={DESCRIPTION_MAX}
                accion={guardarDescripcion}
                ocultos={{ parte: vista.partyId }}
              >
                {vista.description ?? '—'}
              </CampoEditable>
              {esEmpresa ? (
                <CampoEditable
                  etiqueta="Actividad"
                  valor={vista.activity ?? ''}
                  largo={ACTIVITY_MAX}
                  accion={guardarActividad}
                  ocultos={{ parte: vista.partyId }}
                >
                  {vista.activity ?? '—'}
                </CampoEditable>
              ) : null}
              <CampoEditable
                etiqueta="Calificación"
                tipo="select"
                valor={vista.rating ?? ''}
                opciones={[{ valor: '', etiqueta: 'Sin calificar' }, ...RATINGS.map((r) => ({ valor: r, etiqueta: r }))]}
                accion={guardarCalificacion}
                ocultos={{ parte: vista.partyId }}
              >
                {vista.rating ?? '—'}
              </CampoEditable>
              <CampoEditable
                etiqueta="Carpeta de Google Drive"
                tipo="url"
                valor={vista.driveFolderUrl ?? ''}
                accion={guardarCarpeta}
                ocultos={{ parte: vista.partyId }}
              >
                {vista.driveFolderUrl === null ? (
                  '—'
                ) : (
                  <a href={vista.driveFolderUrl} target="_blank" rel="noreferrer">
                    Abrir carpeta
                  </a>
                )}
              </CampoEditable>
              {esProspecto ? (
                <CampoEditable
                  etiqueta="Origen"
                  tipo="select"
                  valor={origen ?? ''}
                  opciones={PROSPECT_ORIGINS.map((o) => ({ valor: o, etiqueta: ORIGENES_DE_PROSPECTO[o] }))}
                  accion={guardarOrigen}
                  ocultos={{ parte: vista.partyId }}
                >
                  {origen === null ? '—' : ORIGENES_DE_PROSPECTO[origen]}
                </CampoEditable>
              ) : origen === null ? null : (
                <>
                  <dt>Origen</dt>
                  <dd>{ORIGENES_DE_PROSPECTO[origen]}</dd>
                </>
              )}
              <CampoEditable
                etiqueta="Responsable de mensajes"
                tipo="select"
                valor={responsable?.userId ?? ''}
                opciones={[
                  { valor: '', etiqueta: 'Sin asignar (avisa a Victoria)' },
                  ...integrantes.map((i) => ({ valor: i.userId, etiqueta: etiquetasEquipo.get(i) ?? i.name })),
                ]}
                accion={guardarResponsableDeMensajes}
                ocultos={{ parte: vista.partyId }}
              >
                {responsable === undefined ? (
                  <span className="meta">Sin asignar: los avisos de WhatsApp le llegan a Victoria</span>
                ) : (
                  <span className="persona">
                    <Retrato usuario={responsable.userId} nombre={responsable.name} conFoto={responsable.hasPhoto} />
                    <span>{responsable.name}</span>
                  </span>
                )}
              </CampoEditable>
              <dt>Pólizas</dt>
              <dd>
                <Link href={`/parte/${id}?seccion=polizas`}>{polizasVigentes.length}</Link>
              </dd>
              <dt>Gestiones abiertas</dt>
              <dd>
                <Link href={`/parte/${id}?seccion=gestiones`}>{gestionesAbiertas}</Link>
              </dd>
              <dt>Siniestros</dt>
              <dd>
                <Link href={`/parte/${id}?seccion=siniestros`}>
                  {siniestrosEnCurso === 1 ? '1 en curso' : `${String(siniestrosEnCurso)} en curso`}
                </Link>
                {lineaDeSiniestralidad === null ? null : <span className="meta"> · {lineaDeSiniestralidad}</span>}
              </dd>
              <dt>Tareas pendientes</dt>
              <dd>
                <Link href={`/parte/${id}?seccion=tareas`}>{tareasPendientes}</Link>
              </dd>
            </dl>
          </section>

          </div>

          {/* Navegación organizacional de §63: empresa → contactos y contacto → empresas. */}
          <div>
            {proveedor?.category === 'COMPANIA' ? (
              <Suspense
                fallback={
                  <section className="tarjeta">
                    <h2>Accesos al portal</h2>
                    <p className="meta">Cargando…</p>
                  </section>
                }
              >
                <AccesosAlPortal principal={principal} parte={vista.partyId} />
              </Suspense>
            ) : null}
            {proveedor?.category === 'COMPANIA' ? (
              <Suspense
                fallback={
                  <section className="tarjeta">
                    <h2>Gestores</h2>
                    <p className="meta">Cargando…</p>
                  </section>
                }
              >
                <GestoresDeLaCompania principal={principal} parte={vista.partyId} />
              </Suspense>
            ) : null}
            {esEmpresa || vista.contacts.length > 0 ? (
              <section className="tarjeta">
                <div className="encabezado-tarjeta">
                  <h2>Contactos</h2>
                  {esEmpresa ? <AsociarContacto parte={vista.partyId} /> : null}
                </div>
                {vista.contacts.length === 0 ? (
                  <p className="meta">Ninguno.</p>
                ) : (
                  <ul className="lista">
                    {vista.contacts.map((miembro) => (
                      <li key={miembro.partyId} className="editable">
                        <span className="editable__valor">
                          <Link href={`/parte/${miembro.partyId}`}>{miembro.displayName}</Link>
                          {esEmpresa ? (
                            <QuitarDeEmpresa
                              empresa={vista.partyId}
                              empresaNombre={vista.displayName}
                              persona={miembro.partyId}
                              personaNombre={miembro.displayName}
                            />
                          ) : null}
                        </span>
                        <p className="meta">
                          {[miembro.roleOrPosition, miembro.isPrimary === true ? 'principal' : null]
                            .filter((dato) => dato !== null)
                            .join(' · ')}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ) : null}
            {!esEmpresa || vista.organizations.length > 0 ? (
              <section className="tarjeta">
                <div className="encabezado-tarjeta">
                  <h2>Empresas</h2>
                  {esEmpresa ? null : <AsociarEmpresa parte={vista.partyId} />}
                </div>
                {vista.organizations.length === 0 ? (
                  <p className="meta">Ninguna.</p>
                ) : (
                  <ul className="lista">
                    {vista.organizations.map((miembro) => (
                      <li key={miembro.partyId}>
                        <Link className="nombre" href={`/parte/${miembro.partyId}`}>
                          {miembro.displayName}
                        </Link>
                        {miembro.roleOrPosition === null ? null : <p className="meta">{miembro.roleOrPosition}</p>}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ) : null}
            {esEmpresa ? (
              <section className="tarjeta" id="ubicaciones">
                <div className="encabezado-tarjeta">
                  <h2>Ubicaciones</h2>
                  <NuevaUbicacion parte={vista.partyId} />
                </div>
                {susUbicaciones.length === 0 ? (
                  <p className="meta">Ninguna cargada. Cargá cada planta, depósito u oficina con un nombre que la distinga.</p>
                ) : (
                  <ul className="lista">
                    {susUbicaciones.map((u) => (
                      <FilaDeUbicacion key={u.id} parte={vista.partyId} ubicacion={u} />
                    ))}
                  </ul>
                )}
              </section>
            ) : null}
          <section className="tarjeta" id="contactos">
            <div className="encabezado-tarjeta">
              <h2>Teléfonos y mails</h2>
              <NuevoContacto parte={vista.partyId} />
            </div>
            {susContactos.length === 0 ? (
              <p className="meta">Ninguno cargado. Con el teléfono cargado, sus conversaciones de WhatsApp aparecen en esta ficha.</p>
            ) : (
              <ul className="lista">
                {susContactos.map((c) => (
                  <FilaDeContacto key={c.id} parte={vista.partyId} contacto={c} />
                ))}
              </ul>
            )}
          </section>

          {proveedor === null ? (
            <Suspense
              fallback={
                <section className="tarjeta">
                  <h2>Medios de pago</h2>
                  <p className="meta">Cargando…</p>
                </section>
              }
            >
              <MediosDePagoDeCliente principal={principal} parte={vista.partyId} />
            </Suspense>
          ) : null}

          <section className="tarjeta" id="automotores">
            <div className="encabezado-tarjeta">
              <h2>Automotores</h2>
              <NuevoAutomotor parte={vista.partyId} />
            </div>
            {susAutomotores.length === 0 ? (
              <p className="meta">Ninguno cargado.</p>
            ) : (
              <ul className="lista">
                {susAutomotores.map((a) => (
                  <FilaDeAutomotor key={a.id} parte={vista.partyId} automotor={a} />
                ))}
              </ul>
            )}
          </section>
          </div>
        </div>
      ) : null}

      {seccion === 'polizas' ? (
        <section className="tarjeta">
          <h2>Pólizas</h2>
          {polizasVigentes.length === 0 ? (
            <p className="meta">Sin pólizas vigentes.</p>
          ) : (
            <div className="desborde">
              <table className="tabla-polizas-cliente">
                <thead>
                  <tr>
                    <th>Póliza</th>
                    <th>Aseguradora</th>
                    <th>Tipo de riesgo</th>
                    <th>Productor</th>
                    <th>Vigencia</th>
                    <th className="importe">Prima</th>
                    <th className="importe">Premio</th>
                  </tr>
                </thead>
                <tbody>
                  {polizasVigentes.map((candidato) => (
                    <tr key={candidato.policyId}>
                      <td>
                        <Link href={`/poliza/${candidato.policyId}`}>{candidato.policyNumber}</Link>
                      </td>
                      <td>{candidato.insurer.name}</td>
                      <td>{candidato.riskType ?? '—'}</td>
                      <td>{candidato.producer ?? '—'}</td>
                      <td className="vigencia">
                        {candidato.currentVersion === null
                          ? 'Sin versión vigente a la fecha consultada'
                          : `${fecha(candidato.currentVersion.termStartDate)} → ${fecha(candidato.currentVersion.termEndDate)}`}
                      </td>
                      <td className="importe">{importe(candidato.premium, candidato.currency)}</td>
                      <td className="importe">{importe(candidato.totalPremium, candidato.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {/* T-0061: las listas de riesgos de la empresa, desde la base de Broker OS. */}
      {seccion === 'riesgos' ? (
        <section className="tarjeta">
          <h2>Riesgos</h2>
          <Suspense fallback={<p className="meta">Cargando riesgos…</p>}>
            <SeccionRiesgos principal={principal} partyId={id} sub={subRiesgos} itemId={itemRiesgo} filtros={filtrosRiesgos} tablero={unico('vista') === 'tablero'} pregunta={(unico('cubierto') ?? '').slice(0, 200)} />
          </Suspense>
        </section>
      ) : null}

      {seccion === 'gestiones' ? (
        <section className="tarjeta gestiones">
          <h2>Gestiones</h2>
          {susGestiones.length === 0 ? (
            <p className="meta">Este cliente no tiene gestiones.</p>
          ) : (
            <>
              {gestionesAbiertas === 0 ? (
                <p className="meta">No tiene gestiones en curso.</p>
              ) : (
                <ul className="lista-gestiones">
                  {ordenDeGestiones(susGestiones.filter((g) => g.status !== 'CERRADA')).map((g) => (
                    <FilaDeGestion
                      key={g.id}
                      g={g}
                      hoy={hoyEnMendoza}
                      responsable={integrantes.find((i) => i.email === g.assignedEmail)}
                      conCliente={false}
                    />
                  ))}
                </ul>
              )}
              {susGestiones.length === gestionesAbiertas ? null : (
                <details className="gestiones-cerradas">
                  <summary>Cerradas ({susGestiones.length - gestionesAbiertas})</summary>
                  <ul className="lista-gestiones">
                    {susGestiones
                      .filter((g) => g.status === 'CERRADA')
                      .map((g) => (
                        <FilaDeGestion
                          key={g.id}
                          g={g}
                          hoy={hoyEnMendoza}
                          responsable={integrantes.find((i) => i.email === g.assignedEmail)}
                          conCliente={false}
                        />
                      ))}
                  </ul>
                </details>
              )}
            </>
          )}
        </section>
      ) : null}

      {seccion === 'siniestros' ? (
        <section className="tarjeta">
          <div className="encabezado-tarjeta">
            <h2>Siniestros</h2>
            <Link className="boton boton--secundario boton--chico" href={`/siniestros/nuevo?parte=${id}`}>
              Denunciar siniestro
            </Link>
          </div>
          {lineaDeSiniestralidad === null ? null : <p className="meta">{lineaDeSiniestralidad}.</p>}
          {susSiniestros === null || susSiniestros.claims.length === 0 ? (
            <p className="meta">Este cliente no tiene siniestros.</p>
          ) : (
            <TablaDeSiniestros siniestros={susSiniestros.claims} conCliente={false} />
          )}
        </section>
      ) : null}

      {seccion === 'tareas' ? (
        <section className="tarjeta">
          <h2>Tareas</h2>
          {susTareas.length === 0 ? (
            <p className="meta">Este cliente no tiene tareas.</p>
          ) : (
            <div className="desborde">
              <table>
                <thead>
                  <tr>
                    <th>Tarea</th>
                    <th>Estado</th>
                    <th>Vence</th>
                  </tr>
                </thead>
                <tbody>
                  {susTareas.map((t) => (
                    <tr key={t.id}>
                      <td>
                        <Link href={`/tareas/${t.id}`}>{t.title}</Link>
                      </td>
                      <td className={t.status === 'TRABADA' ? 'pendiente' : undefined}>{ESTADOS_DE_TAREA[t.status]}</td>
                      <td className={t.dueDate !== null && t.dueDate < asOf && t.status !== 'HECHA' ? 'pendiente' : undefined}>
                        {fecha(t.dueDate)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {seccion === 'comunicacion' && comunicacion !== null ? (
        <Comunicacion
          parte={vista.partyId}
          comunicacion={comunicacion}
          canal={canal}
          dias={dias}
          diasMaximos={DIAS_MAXIMOS}
          mail={susContactos.find((c) => c.channel === 'EMAIL')?.value ?? null}
          quitado={parametros.quitado === '1'}
          temas={susTemas}
          tema={tema}
        />
      ) : null}

      {seccion === 'notas' ? (
        <section className="tarjeta">
          <div className="encabezado-tarjeta">
            <h2>Notas</h2>
            <NuevaNota parte={vista.partyId} />
          </div>
          {notasActivas.length === 0 ? (
            <p className="meta">No hay notas activas.</p>
          ) : (
            <ul className="lista">
              {notasActivas.map((n) => (
                <TarjetaDeNota key={n.id} parte={vista.partyId} nota={n} />
              ))}
            </ul>
          )}
          {notasArchivadas.length === 0 ? null : verArchivadas ? (
            <>
              <div className="encabezado-tarjeta notas-archivadas">
                <h3>Archivadas ({notasArchivadas.length})</h3>
                <Link href={`/parte/${id}?seccion=notas`}>Ocultar notas archivadas</Link>
              </div>
              <ul className="lista">
                {notasArchivadas.map((n) => (
                  <TarjetaDeNota key={n.id} parte={vista.partyId} nota={n} />
                ))}
              </ul>
            </>
          ) : (
            <p className="notas-archivadas">
              <Link href={`/parte/${id}?seccion=notas&archivadas=1`}>Ver notas archivadas ({notasArchivadas.length})</Link>
            </p>
          )}
        </section>
      ) : null}
    </main>
  )
}

/** «Accesos al portal» de una compañía: se lee aparte, sólo en la ficha de una compañía. Sin contraseñas: se piden al tocar Ver o Copiar. */
async function AccesosAlPortal({ principal, parte }: { readonly principal: Principal; readonly parte: string }) {
  const { accesos, productores } = await consultar(accesosDeCompania(principal, parte))
  return (
    <TarjetaDePortal
      parte={parte}
      productores={productores}
      conClave={portalesConClave()}
      accesos={accesos.map((a) => ({
        id: a.id,
        productor: a.producer,
        usuario: a.username,
        codigo: a.producerCode,
        portal: a.portalUrl,
        conContrasena: a.hasPassword,
        cambio:
          a.passwordChangedAt === null
            ? null
            : `Contraseña cambiada el ${instante(a.passwordChangedAt)}${a.passwordChangedBy === null ? '' : ` por ${a.passwordChangedBy}`}`,
      }))}
    />
  )
}

/** «Gestores» de una compañía, con los que aparecen en sus siniestros y todavía no están cargados. */
async function GestoresDeLaCompania({ principal, parte }: { readonly principal: Principal; readonly parte: string }) {
  const { gestores, sugeridos } = await consultar(gestoresDeCompania(principal, parte))
  return (
    <TarjetaDeGestores
      parte={parte}
      gestores={gestores.map((g) => ({ id: g.id, nombre: g.name, telefono: g.phone, mail: g.email }))}
      sugeridos={sugeridos.map((s) => ({
        nombre: s.name,
        telefono: s.phone,
        mail: s.email,
        detalle: [
          s.claims === 1 ? 'En 1 siniestro' : `En ${String(s.claims)} siniestros`,
          `último el ${fecha(s.lastSeen.toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Mendoza' }))}`,
        ].join(' · '),
      }))}
    />
  )
}

/** «Medios de pago» de un cliente: se leen aparte. Del número, sólo los cuatro últimos: el resto se pide al tocar Ver o Copiar. */
async function MediosDePagoDeCliente({ principal, parte }: { readonly principal: Principal; readonly parte: string }) {
  const medios = await consultar(mediosDePago(principal, parte))
  const mes = todayInMendoza().slice(0, 7)
  return (
    <TarjetaDeMediosDePago
      parte={parte}
      conClave={mediosDePagoConClave()}
      bancos={SUGGESTED_BANKS}
      marcas={CARD_BRANDS.map((clave) => ({ clave, nombre: CARD_BRAND_LABELS[clave] }))}
      medios={medios.map((m) => ({
        id: m.id,
        tipo: m.kind,
        marca: m.cardBrand,
        nombreDeMarca: m.cardBrand === null ? null : CARD_BRAND_LABELS[m.cardBrand],
        titular: m.holderName,
        vencimiento: m.cardExpiry === null ? null : `${m.cardExpiry.slice(5, 7)}/${m.cardExpiry.slice(2, 4)}`,
        vencida: m.cardExpiry !== null && m.cardExpiry.slice(0, 7) < mes,
        banco: m.bank,
        ultimos: m.last4,
        cambio: `Actualizado el ${instante(m.updatedAt)}${m.updatedBy === null ? '' : ` por ${m.updatedBy}`}`,
      }))}
    />
  )
}
