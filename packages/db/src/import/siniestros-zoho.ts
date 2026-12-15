// Importa el módulo Siniestros de Zoho a la sección Siniestros de Broker OS (0053). Zoho deja
// de usarse para siniestros: lo que trae el export queda como historia del cliente y los
// abiertos siguen en el tablero.
//
// Cada siniestro de Zoho se vuelve una gestión SINIESTRO con su fila de `claim`, que guarda
// el «ID de registro»: correrlo dos veces no duplica nada. El cliente se encuentra por el
// vínculo con Zoho de la Cuenta y, si no, del Contacto (`party_source_link`, que puede venir
// de otra base); si no hay vínculo, por el tomador de la póliza encontrada. La póliza, por
// compañía y número, y sólo si es del cliente: si el número es de una póliza de otro cliente,
// queda como referencia sin enlazar.
//
// Siempre carga: la prueba la hace quien llama, en una transacción que después revierte, así
// la prueba pasa por los mismos controles de la base que la carga de verdad.
//
// Etapa: «Cierre» entra cerrado, en Cierre; «Apertura», en Denuncia; «Seguimiento», en la
// etapa más avanzada que tenga un tilde de Zoho, como mínimo Documentación. Los tildes de
// Zoho marcan cumplidos los requisitos equivalentes, con la fecha de la última modificación
// en Zoho.

import { randomUUID } from 'node:crypto'

import { CLAIM_EVENT_TYPE_LABELS, claimTitle } from '../claim.ts'
import type { ClaimEventType } from '../claim.ts'
import type { ClaimStage } from '../service-case.ts'
import { CLAIM_STAGES } from '../service-case.ts'
import { companiaCanonica } from '../valores-canonicos.ts'
import type { Ejecutor } from './db.ts'

type Fila = Readonly<Record<string, string | undefined>>

export const CAMPOS_SINIESTRO = {
  idDeRegistro: 'ID de registro',
  propietario: 'Siniestro Propietario',
  creado: 'Hora de creación',
  modificado: 'Hora de modificación',
  moneda: 'Moneda',
  etiqueta: 'Etiqueta',
  valorEstimado: 'Valor Estimado',
  ubicacion: 'Ubicación',
  idSiniestro: 'Id siniestro',
  contactoId: 'Contacto.id',
  estado: 'Estado',
  fechaYHora: 'Fecha y hora',
  tipoDeEvento: 'Tipo de evento',
  relato: 'Relato',
  causa: 'Causa',
  cuentaId: 'Cuenta.id',
  estudioLiquidador: 'Estudio Liquidador',
  emailLiquidador: 'Email Liquidador',
  telLiquidador: 'Tel Liquidador',
  numeroDePoliza: 'Número de Poliza',
  compania: 'Compañía',
  gestor: 'Gestor del siniestro',
  montoLiquidacion: 'Monto liquidacion',
  numeroDeSiniestro: 'Número de siniestro',
  verificacionDeContacto: 'Verificación de contacto',
  coberturaFinanciera: 'Verificar cobertura financiera',
  informeCompania: 'Informe compañia',
  informeACompaniaRealizado: 'Informe a compañia realizado',
  informeAAsegurado: 'Informe a asegurado realizado',
  documentacionALiquidador: 'Asegurado envio documentacion a liquidador',
  liquidacionRealizada: 'Liquidación realizada',
  indemnizacionTransferida: 'Indemnizacion transferida por la compañia',
  clienteRecibio: 'Cliente recibio trnasferencia de indemnizacion',
} as const

/** Los requisitos de fábrica (0053) que cumple cada tilde de Zoho, con la etapa de cada uno. */
const REQUISITOS: readonly (readonly [ClaimStage, string, (f: Fila) => boolean])[] = [
  ['DENUNCIA', 'Contacto del asegurado verificado', (f) => si(f, CAMPOS_SINIESTRO.verificacionDeContacto)],
  ['DENUNCIA', 'Cobertura financiera verificada', (f) => si(f, CAMPOS_SINIESTRO.coberturaFinanciera)],
  // Un número de siniestro de la compañía sólo existe si la denuncia se presentó.
  [
    'DENUNCIA',
    'Denuncia presentada a la compañía',
    (f) =>
      si(f, CAMPOS_SINIESTRO.informeCompania) ||
      si(f, CAMPOS_SINIESTRO.informeACompaniaRealizado) ||
      numeroDeSiniestro(f) !== null,
  ],
  ['DOCUMENTACION', 'Pedido de documentación enviado al asegurado', (f) => si(f, CAMPOS_SINIESTRO.informeAAsegurado)],
  [
    'DOCUMENTACION',
    'Documentación completa entregada a la compañía o al liquidador',
    (f) => si(f, CAMPOS_SINIESTRO.documentacionALiquidador),
  ],
  ['LIQUIDACION', 'Liquidación o rechazo de la compañía', (f) => si(f, CAMPOS_SINIESTRO.liquidacionRealizada)],
  ['PAGO', 'Indemnización transferida por la compañía', (f) => si(f, CAMPOS_SINIESTRO.indemnizacionTransferida)],
  ['PAGO', 'Asegurado recibió la indemnización', (f) => si(f, CAMPOS_SINIESTRO.clienteRecibio)],
]

const texto = (f: Fila, campo: string): string | null => {
  const v = (f[campo] ?? '').trim()
  return v === '' ? null : v
}

const si = (f: Fila, campo: string): boolean => (f[campo] ?? '').trim().toLowerCase() === 'true'

const corto = (v: string | null, max: number): string | null => (v === null ? null : v.slice(0, max))

const numeroDeSiniestro = (f: Fila): string | null =>
  corto(texto(f, CAMPOS_SINIESTRO.numeroDeSiniestro) ?? texto(f, CAMPOS_SINIESTRO.idSiniestro), 60)

/** Sin mayúsculas, tildes ni espacios de más. */
export const clave = (t: string): string =>
  t.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()

const TIPOS: ReadonlyMap<string, ClaimEventType> = new Map([
  ...Object.entries(CLAIM_EVENT_TYPE_LABELS).map(([k, v]) => [clave(v), k as ClaimEventType] as const),
  ['granizo automotor', 'GRANIZO'],
  ['incendio1', 'INCENDIO'],
])

/** El «Tipo de evento» de Zoho como tipo de Broker OS; uno desconocido es «Otros». */
export const tipoDeZoho = (valor: string | undefined): ClaimEventType | null => {
  const v = clave(valor ?? '')
  if (v === '') return null
  return TIPOS.get(v) ?? TIPOS.get(v.replace(/\d+$/, '')) ?? 'OTROS'
}

/** «2018-01-08 14:30:00» → fecha y hora; la hora 00:00 es «sin hora». */
export const fechaYHoraDeZoho = (valor: string | undefined): { readonly fecha: string | null; readonly hora: string | null } => {
  const m = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec((valor ?? '').trim())
  if (m === null) return { fecha: null, hora: null }
  const fecha = m[1] ?? null
  if (fecha === null || Number.isNaN(new Date(`${fecha}T00:00:00Z`).getTime())) return { fecha: null, hora: null }
  const hora = m[2] === undefined || m[3] === undefined || (m[2] === '00' && m[3] === '00') ? null : `${m[2]}:${m[3]}`
  return { fecha, hora }
}

/** Un monto de Zoho («45000», «41867.5»); vacío, cero o ilegible es `null`. */
export const montoDeZoho = (valor: string | undefined): string | null => {
  const v = (valor ?? '').trim()
  if (!/^\d+(\.\d+)?$/.test(v)) return null
  return Number(v) > 0 ? Number(v).toFixed(2) : null
}

/** Momento de Zoho («2026-09-15 15:06:33», hora de Argentina) para Postgres. */
const momento = (valor: string | undefined): string | null => {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/.exec((valor ?? '').trim())
  return m === null ? null : `${m[1] ?? ''}T${m[2] ?? ''}-03:00`
}

export interface PlanDeSiniestro {
  readonly zohoId: string
  readonly cerrado: boolean
  readonly etapa: ClaimStage
  readonly creado: string | null
  readonly modificado: string | null
  readonly cuentaId: string | null
  readonly contactoId: string | null
  readonly compania: string | null
  readonly numeroDePoliza: string | null
  readonly numeroDeSiniestro: string | null
  readonly tipo: ClaimEventType | null
  readonly fecha: string | null
  readonly hora: string | null
  readonly lugar: string | null
  readonly relato: string | null
  readonly causa: string | null
  readonly estimado: string | null
  readonly liquidado: string | null
  readonly moneda: 'ARS' | 'USD'
  readonly liquidador: { readonly nombre: string; readonly contacto: string | null } | null
  /** Lo de Zoho que no tiene campo propio en Broker OS; va a la nota de alta. */
  readonly nota: string
  /** Nombres de los requisitos de fábrica que Zoho tenía tildados. */
  readonly cumplidos: readonly string[]
  /** El «Estado» de Zoho si no es Apertura, Seguimiento ni Cierre (entra abierto, en Denuncia). */
  readonly estadoDesconocido: string | null
  /** La «Moneda» de Zoho si no es ARS ni USD (entra en pesos). */
  readonly monedaDesconocida: string | null
  /** Campos con valor en Zoho que no se pudieron leer y entran vacíos. */
  readonly ilegibles: readonly string[]
}

const ESTADOS_CONOCIDOS = new Set(['apertura', 'seguimiento', 'cierre'])

/** Un monto escrito como cero no se pierde: se descarta a propósito. */
const esCero = (valor: string | undefined): boolean => /^0+(\.0+)?$/.test((valor ?? '').trim())

/** Lo que se carga de una fila del export; `null` si la fila no tiene «ID de registro». */
export const planDeSiniestro = (f: Fila): PlanDeSiniestro | null => {
  const zohoId = texto(f, CAMPOS_SINIESTRO.idDeRegistro)
  if (zohoId === null) return null
  const estado = clave(f[CAMPOS_SINIESTRO.estado] ?? '')
  const cumplidos = REQUISITOS.filter(([, , tilde]) => tilde(f))
  const posicion = (e: ClaimStage): number => CLAIM_STAGES.indexOf(e)
  const masAvanzada = Math.max(posicion('DOCUMENTACION'), ...cumplidos.map(([e]) => posicion(e)))
  const etapa: ClaimStage =
    estado === 'cierre' ? 'CIERRE' : estado === 'seguimiento' ? (CLAIM_STAGES[masAvanzada] ?? 'DOCUMENTACION') : 'DENUNCIA'
  const { fecha, hora } = fechaYHoraDeZoho(f[CAMPOS_SINIESTRO.fechaYHora])
  const estudio = corto(texto(f, CAMPOS_SINIESTRO.estudioLiquidador), 200)
  const contactoLiquidador = [texto(f, CAMPOS_SINIESTRO.emailLiquidador), texto(f, CAMPOS_SINIESTRO.telLiquidador)]
    .filter((x) => x !== null)
    .join(' · ')
  const nota = [
    'Importado del módulo Siniestros de Zoho.',
    texto(f, CAMPOS_SINIESTRO.propietario) === null ? null : `Responsable en Zoho: ${texto(f, CAMPOS_SINIESTRO.propietario) ?? ''}.`,
    texto(f, CAMPOS_SINIESTRO.gestor) === null ? null : `Gestor del siniestro en Zoho: ${texto(f, CAMPOS_SINIESTRO.gestor) ?? ''}.`,
    texto(f, CAMPOS_SINIESTRO.etiqueta) === null ? null : `Etiqueta en Zoho: ${texto(f, CAMPOS_SINIESTRO.etiqueta) ?? ''}.`,
  ]
    .filter((x) => x !== null)
    .join('\n')
  const estimado = montoDeZoho(f[CAMPOS_SINIESTRO.valorEstimado])
  const liquidado = montoDeZoho(f[CAMPOS_SINIESTRO.montoLiquidacion])
  const lecturas: readonly (readonly [string, string | null])[] = [
    [CAMPOS_SINIESTRO.valorEstimado, estimado],
    [CAMPOS_SINIESTRO.montoLiquidacion, liquidado],
    [CAMPOS_SINIESTRO.fechaYHora, fecha],
  ]
  const ilegibles = lecturas
    .filter(([campo, leido]) => leido === null && texto(f, campo) !== null && !esCero(f[campo]))
    .map(([campo]) => campo)
  const moneda = (f[CAMPOS_SINIESTRO.moneda] ?? '').trim().toUpperCase()
  return {
    zohoId,
    cerrado: estado === 'cierre',
    etapa,
    creado: momento(f[CAMPOS_SINIESTRO.creado]),
    modificado: momento(f[CAMPOS_SINIESTRO.modificado]),
    cuentaId: texto(f, CAMPOS_SINIESTRO.cuentaId),
    contactoId: texto(f, CAMPOS_SINIESTRO.contactoId),
    compania: texto(f, CAMPOS_SINIESTRO.compania),
    numeroDePoliza: corto(texto(f, CAMPOS_SINIESTRO.numeroDePoliza), 60),
    numeroDeSiniestro: numeroDeSiniestro(f),
    tipo: tipoDeZoho(f[CAMPOS_SINIESTRO.tipoDeEvento]),
    fecha,
    hora,
    lugar: corto(texto(f, CAMPOS_SINIESTRO.ubicacion), 300),
    relato: corto(texto(f, CAMPOS_SINIESTRO.relato), 5000),
    causa: corto(texto(f, CAMPOS_SINIESTRO.causa), 500),
    estimado,
    liquidado,
    moneda: moneda === 'USD' ? 'USD' : 'ARS',
    liquidador: estudio === null ? null : { nombre: estudio, contacto: contactoLiquidador === '' ? null : contactoLiquidador.slice(0, 200) },
    nota,
    cumplidos: cumplidos.map(([, nombre]) => nombre),
    estadoDesconocido: ESTADOS_CONOCIDOS.has(estado) ? null : (texto(f, CAMPOS_SINIESTRO.estado) ?? '(vacío)'),
    monedaDesconocida: moneda === '' || moneda === 'ARS' || moneda === 'USD' ? null : moneda,
    ilegibles,
  }
}

/** Número de póliza para comparar: sin espacios, puntos ni guiones, en minúsculas. */
const numero = (n: string): string => n.replace(/[\s.\-/]/g, '').toLowerCase()

export interface ResumenDeSiniestros {
  readonly leidos: number
  readonly yaImportados: number
  readonly aImportar: number
  readonly cerrados: number
  readonly abiertosPorEtapa: Readonly<Partial<Record<ClaimStage, number>>>
  readonly clientePorVinculo: number
  readonly clientePorPoliza: number
  readonly sinCliente: number
  readonly conPoliza: number
  readonly polizaSinEncontrar: number
  /** El número es de una póliza de otro cliente: no se enlaza, queda el número. */
  readonly polizaDeOtroCliente: number
  readonly companiasSinEncontrar: readonly string[]
  /** «ID de registro» de Zoho de los que no se importan por no tener cliente en la base. */
  readonly sinClienteIds: readonly string[]
  readonly estadosDesconocidos: readonly string[]
  readonly monedasDesconocidas: readonly string[]
  /** «ID de registro: campo» de lo que tenía valor en Zoho y entra vacío. */
  readonly ilegibles: readonly string[]
}

interface Destino {
  readonly plan: PlanDeSiniestro
  readonly id: string
  readonly partyId: string
  readonly policyId: string | null
  readonly insurerId: string | null
}

/**
 * Carga los siniestros de Zoho y cuenta qué hizo con cada uno. `usuario` es el integrante a
 * cuyo nombre quedan el alta y los tildes importados. Para probar sin cargar, llamarla dentro
 * de una transacción y revertirla.
 */
export const importarSiniestros = async (
  sql: Ejecutor,
  filas: readonly Fila[],
  vinculos: ReadonlyMap<string, string>,
  usuario: string,
): Promise<ResumenDeSiniestros> => {
  const planes = filas.map(planDeSiniestro).filter((p): p is PlanDeSiniestro => p !== null)
  const yaEstan = new Set(
    (await sql<{ id: string }[]>`select source_record_id as id from claim where source_system = 'Zoho'`).map((r) => r.id),
  )
  const nuevos = planes.filter((p) => !yaEstan.has(p.zohoId))

  const companias = new Map<string, string>()
  for (const r of await sql<{ id: string; nombre: string }[]>`
    select i.id::text as id, i.canonical_name as nombre from insurer i
    union all
    select a.insurer_id::text, a.alias from insurer_alias a`) {
    if (!companias.has(clave(r.nombre))) companias.set(clave(r.nombre), r.id)
  }
  const companiaDe = (nombre: string | null): string | null => (nombre === null ? null : (companias.get(clave(companiaCanonica(nombre))) ?? null))

  const numeros = [...new Set(nuevos.map((p) => p.numeroDePoliza).filter((n) => n !== null).map(numero))]
  const polizas = await sql<{ id: string; insurer_id: string; numero: string; tomador: string | null }[]>`
    select p.id::text as id, p.insurer_id::text as insurer_id,
      lower(regexp_replace(p.policy_number, '[\\s.\\-/]', '', 'g')) as numero,
      (select pv.holder_party_id::text from policy_version pv
        where pv.policy_id = p.id order by pv.effective_to is null desc, pv.version_number desc limit 1) as tomador
    from policy p
    where lower(regexp_replace(p.policy_number, '[\\s.\\-/]', '', 'g')) = any(${numeros}::text[])
  `
  const candidatos = [...new Set([...vinculos.values()])]
  const existentes = new Set(
    (await sql<{ id: string }[]>`select id::text as id from party where id = any(${candidatos}::uuid[])`).map((r) => r.id),
  )
  const vinculo = (modulo: string, id: string | null): string | undefined => {
    if (id === null) return undefined
    const party = vinculos.get(`${modulo}:${id}`)
    return party !== undefined && existentes.has(party) ? party : undefined
  }

  const destinos: Destino[] = []
  const companiasSinEncontrar = new Set<string>()
  let clientePorVinculo = 0
  let clientePorPoliza = 0
  const sinClienteIds: string[] = []
  let conPoliza = 0
  let polizaSinEncontrar = 0
  let polizaDeOtroCliente = 0
  for (const plan of nuevos) {
    const insurerId = companiaDe(plan.compania)
    if (plan.compania !== null && insurerId === null) companiasSinEncontrar.add(plan.compania)
    const porVinculo = vinculo('Cuentas', plan.cuentaId) ?? vinculo('Contactos', plan.contactoId)
    const mismas = plan.numeroDePoliza === null ? [] : polizas.filter((p) => p.numero === numero(plan.numeroDePoliza ?? ''))
    // Con cliente por vínculo, sólo sus pólizas: nunca se cuelga un siniestro de la póliza de otro.
    const delCliente = porVinculo === undefined ? mismas : mismas.filter((p) => p.tomador === porVinculo)
    const poliza =
      delCliente.find((p) => insurerId !== null && p.insurer_id === insurerId) ??
      (porVinculo === undefined ? undefined : delCliente[0])
    const partyId = porVinculo ?? poliza?.tomador ?? null
    if (partyId === null) {
      sinClienteIds.push(plan.zohoId)
      continue
    }
    if (porVinculo === undefined) clientePorPoliza += 1
    else clientePorVinculo += 1
    if (poliza !== undefined) conPoliza += 1
    else if (delCliente.length < mismas.length) polizaDeOtroCliente += 1
    else if (plan.numeroDePoliza !== null) polizaSinEncontrar += 1
    destinos.push({ plan, id: randomUUID(), partyId, policyId: poliza?.id ?? null, insurerId: insurerId ?? (poliza?.insurer_id ?? null) })
  }

  const abiertosPorEtapa: Partial<Record<ClaimStage, number>> = {}
  for (const d of destinos.filter((x) => !x.plan.cerrado)) abiertosPorEtapa[d.plan.etapa] = (abiertosPorEtapa[d.plan.etapa] ?? 0) + 1

  if (destinos.length > 0) await cargar(sql, destinos, usuario)
  const importados = destinos.map((d) => d.plan)

  return {
    leidos: planes.length,
    yaImportados: planes.length - nuevos.length,
    aImportar: destinos.length,
    cerrados: destinos.filter((d) => d.plan.cerrado).length,
    abiertosPorEtapa,
    clientePorVinculo,
    clientePorPoliza,
    sinCliente: sinClienteIds.length,
    conPoliza,
    polizaSinEncontrar,
    polizaDeOtroCliente,
    companiasSinEncontrar: [...companiasSinEncontrar].sort(),
    sinClienteIds,
    estadosDesconocidos: [...new Set(importados.map((p) => p.estadoDesconocido).filter((e) => e !== null))].sort(),
    monedasDesconocidas: [...new Set(importados.map((p) => p.monedaDesconocida).filter((m) => m !== null))].sort(),
    ilegibles: importados.flatMap((p) => p.ilegibles.map((campo) => `${p.zohoId}: ${campo}`)),
  }
}

const cargar = async (sql: Ejecutor, destinos: readonly Destino[], usuario: string): Promise<void> => {
  const casos = destinos.map((d) => ({
    id: d.id,
    title: claimTitle(d.plan.tipo, d.plan.fecha),
    party_id: d.partyId,
    policy_id: d.policyId,
    status: d.plan.cerrado ? 'CERRADA' : 'EN_CURSO',
    claim_stage: d.plan.etapa,
    creado: d.plan.creado,
    modificado: d.plan.modificado ?? d.plan.creado,
  }))
  await sql`
    insert into service_case (
      id, kind, title, party_id, policy_id, status, claim_stage, created_by_user_id, created_at, updated_at, closed_at
    )
    select z.id, 'SINIESTRO', z.title, z.party_id, z.policy_id, z.status, z.claim_stage, ${usuario}::uuid,
      coalesce(z.creado, now()), coalesce(z.modificado, now()),
      case when z.status = 'CERRADA' then coalesce(z.modificado, now()) end
    from jsonb_to_recordset(${sql.json(casos)}) as z(
      id uuid, title text, party_id uuid, policy_id uuid, status text, claim_stage text, creado timestamptz, modificado timestamptz
    )
  `
  const datos = destinos.map((d) => ({
    id: d.id,
    insurer_id: d.insurerId,
    numero: d.plan.numeroDeSiniestro,
    tipo: d.plan.tipo,
    fecha: d.plan.fecha,
    hora: d.plan.hora,
    lugar: d.plan.lugar,
    relato: d.plan.relato,
    causa: d.plan.causa,
    poliza: d.policyId === null ? d.plan.numeroDePoliza : null,
    estimado: d.plan.estimado,
    liquidado: d.plan.liquidado,
    moneda: d.plan.moneda,
    zoho: d.plan.zohoId,
    modificado: d.plan.modificado ?? d.plan.creado,
  }))
  await sql`
    update claim c set
      insurer_id = z.insurer_id,
      insurer_claim_number = z.numero,
      event_type = z.tipo,
      occurred_on = z.fecha,
      occurred_time = z.hora,
      location = z.lugar,
      narrative = z.relato,
      cause = z.causa,
      policy_reference = z.poliza,
      estimated_amount = z.estimado,
      settled_amount = z.liquidado,
      currency = z.moneda,
      source_system = 'Zoho',
      source_record_id = z.zoho,
      updated_at = coalesce(z.modificado, now())
    from jsonb_to_recordset(${sql.json(datos)}) as z(
      id uuid, insurer_id uuid, numero text, tipo text, fecha date, hora time, lugar text, relato text, causa text,
      poliza text, estimado numeric, liquidado numeric, moneda text, zoho text, modificado timestamptz
    )
    where c.service_case_id = z.id
  `
  const tildes = destinos.flatMap((d) =>
    d.plan.cumplidos.map((nombre) => ({ id: d.id, nombre, en: d.plan.modificado ?? d.plan.creado })),
  )
  if (tildes.length > 0) {
    await sql`
      update service_case_requirement r set done_at = coalesce(z.en, now()), done_by_user_id = ${usuario}::uuid
      from jsonb_to_recordset(${sql.json(tildes)}) as z(id uuid, nombre text, en timestamptz)
      where r.service_case_id = z.id and r.name = z.nombre
    `
  }
  const eventos = destinos.flatMap((d) => [
    { id: d.id, kind: 'ALTA', body: d.plan.nota, desde: null, hacia: 'ABIERTA', en: d.plan.creado },
    ...(d.plan.cerrado
      ? [{ id: d.id, kind: 'CIERRE', body: 'Cerrado en Zoho.', desde: 'ABIERTA', hacia: 'CERRADA', en: d.plan.modificado ?? d.plan.creado }]
      : []),
  ])
  await sql`
    insert into service_case_event (service_case_id, kind, body, from_status, to_status, author_user_id, created_at)
    select z.id, z.kind, z.body, z.desde, z.hacia, ${usuario}::uuid, coalesce(z.en, clock_timestamp())
    from jsonb_to_recordset(${sql.json(eventos)}) as z(id uuid, kind text, body text, desde text, hacia text, en timestamptz)
  `
  const liquidadores = destinos.flatMap((d) =>
    d.plan.liquidador === null ? [] : [{ id: d.id, nombre: d.plan.liquidador.nombre, contacto: d.plan.liquidador.contacto }],
  )
  if (liquidadores.length > 0) {
    await sql`
      insert into service_case_contact (service_case_id, role, name, contact)
      select z.id, 'LIQUIDADOR', z.nombre, z.contacto
      from jsonb_to_recordset(${sql.json(liquidadores)}) as z(id uuid, nombre text, contacto text)
    `
  }
}
