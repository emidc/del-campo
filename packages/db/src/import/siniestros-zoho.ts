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
// etapa más avanzada que tenga un tilde de Zoho, como mínimo Documentación; un estado con el
// nombre de una etapa («Liquidacion»), en esa etapa. Los tildes de
// Zoho marcan cumplidos los requisitos equivalentes, con la fecha de la última modificación
// en Zoho.
//
// Interlocutores (0054): el contacto del cliente, vinculado a su Party si está en la base; el
// gestor de la compañía, con su nombre; y el estudio liquidador, vinculado a la aseguradora o
// al proveedor con ese nombre. En Zoho el estudio es texto libre («Scan Loss S.R.L.», «SCAN
// LOSS»): se compara sin mayúsculas, signos, «Estudio», «S.A.» ni «S.R.L.». Uno que no está y
// aparece en dos siniestros o más se crea como proveedor (liquidador, o taller si el nombre lo
// dice); el resto queda como texto en el interlocutor, como venía.

import { randomUUID } from 'node:crypto'

import { CLAIM_EVENT_TYPE_LABELS, claimTitle } from '../claim.ts'
import type { ClaimEventType } from '../claim.ts'
import { policyNumberKey } from '../policy-number.ts'
import { partyNameSql } from '../provider.ts'
import type { ClaimStage } from '../service-case.ts'
import { CLAIM_STAGES } from '../service-case.ts'
import { properName, sentenceCase, sentenceCaseByLine } from '../text-format.ts'
import { companiaCanonica, riesgoCanonico } from '../valores-canonicos.ts'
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
  contacto: 'Contacto',
  nombreYApellido: 'Nombre y apellido',
  correo: 'Correo electrónico',
  correoSecundario: 'Correo electrónico secundario',
  riesgo: 'Riesgo',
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
  companiaId: 'Compañía.id',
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
/** Un texto de Zoho con el formato de Broker OS (casi todo vino en mayúsculas). Un correo o un enlace queda como vino. */
const conFormato = (v: string | null, formato: (t: string) => string): string | null =>
  v === null || /@|https?:/i.test(v) ? v : formato(v)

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
  /** El nombre del Contacto de Zoho. */
  readonly contacto: string | null
  /** «Nombre y apellido» de Zoho: quien hizo la denuncia, si no es el Contacto. */
  readonly denunciante: string | null
  /** Los correos de Zoho del contacto, juntos. */
  readonly correos: string | null
  readonly compania: string | null
  /** El «ID de registro» del proveedor de Zoho que es la compañía. */
  readonly companiaId: string | null
  readonly riesgo: string | null
  readonly gestor: string | null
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

/** Un «Estado» de Zoho con el nombre de una etapa («Liquidacion») entra en esa etapa. */
const ETAPA_POR_ESTADO: ReadonlyMap<string, ClaimStage> = new Map([
  ['denuncia', 'DENUNCIA'],
  ['documentacion', 'DOCUMENTACION'],
  ['inspeccion', 'INSPECCION'],
  ['peritaje', 'INSPECCION'],
  ['liquidacion', 'LIQUIDACION'],
  ['pago', 'PAGO'],
])

const ESTADOS_CONOCIDOS = new Set(['apertura', 'seguimiento', 'cierre', ...ETAPA_POR_ESTADO.keys()])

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
    estado === 'cierre'
      ? 'CIERRE'
      : estado === 'seguimiento'
        ? (CLAIM_STAGES[masAvanzada] ?? 'DOCUMENTACION')
        : (ETAPA_POR_ESTADO.get(estado) ?? 'DENUNCIA')
  const { fecha, hora } = fechaYHoraDeZoho(f[CAMPOS_SINIESTRO.fechaYHora])
  const estudio = corto(conFormato(texto(f, CAMPOS_SINIESTRO.estudioLiquidador), properName), 200)
  const contactoLiquidador = [texto(f, CAMPOS_SINIESTRO.emailLiquidador), texto(f, CAMPOS_SINIESTRO.telLiquidador)]
    .filter((x) => x !== null)
    .join(' · ')
  const nota = [
    'Importado del módulo Siniestros de Zoho.',
    texto(f, CAMPOS_SINIESTRO.propietario) === null ? null : `Responsable en Zoho: ${texto(f, CAMPOS_SINIESTRO.propietario) ?? ''}.`,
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
    contacto: corto(conFormato(texto(f, CAMPOS_SINIESTRO.contacto), properName), 200),
    denunciante: corto(conFormato(texto(f, CAMPOS_SINIESTRO.nombreYApellido), properName), 200),
    correos: corto(
      [...new Set([texto(f, CAMPOS_SINIESTRO.correo), texto(f, CAMPOS_SINIESTRO.correoSecundario)].filter((c) => c !== null).map((c) => c.toLowerCase()))].join(' · ') ||
        null,
      200,
    ),
    compania: texto(f, CAMPOS_SINIESTRO.compania),
    companiaId: texto(f, CAMPOS_SINIESTRO.companiaId),
    riesgo: corto(riesgoCanonico(texto(f, CAMPOS_SINIESTRO.riesgo)), 100),
    gestor: corto(conFormato(texto(f, CAMPOS_SINIESTRO.gestor), properName), 200),
    numeroDePoliza: corto(texto(f, CAMPOS_SINIESTRO.numeroDePoliza), 60),
    numeroDeSiniestro: numeroDeSiniestro(f),
    tipo: tipoDeZoho(f[CAMPOS_SINIESTRO.tipoDeEvento]),
    fecha,
    hora,
    lugar: corto(conFormato(texto(f, CAMPOS_SINIESTRO.ubicacion), properName), 300),
    relato: corto(conFormato(texto(f, CAMPOS_SINIESTRO.relato), sentenceCaseByLine), 5000),
    causa: corto(conFormato(texto(f, CAMPOS_SINIESTRO.causa), sentenceCase), 500),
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
  /** Estudios liquidadores que no estaban en la base y se crean como proveedores. */
  readonly liquidadoresNuevos: readonly string[]
  /** Liquidadores que aparecen una sola vez y no están en la base: quedan como texto. */
  readonly liquidadoresComoTexto: number
  readonly estadosDesconocidos: readonly string[]
  readonly monedasDesconocidas: readonly string[]
  /** «ID de registro: campo» de lo que tenía valor en Zoho y entra vacío. */
  readonly ilegibles: readonly string[]
}

interface Interlocutor {
  readonly rol: 'CLIENTE' | 'GESTOR' | 'LIQUIDADOR'
  readonly partyId: string | null
  readonly nombre: string
  readonly contacto: string | null
}

interface Destino {
  readonly plan: PlanDeSiniestro
  readonly id: string
  readonly partyId: string
  readonly policyId: string | null
  readonly insurerId: string | null
  readonly interlocutores: readonly Interlocutor[]
}

/** Un estudio liquidador que no está en la base: se crea como proveedor. */
interface ProveedorNuevo {
  readonly id: string
  readonly nombre: string
  readonly categoria: 'LIQUIDADOR' | 'TALLER'
}

const PALABRAS_DE_RELLENO = new Set(['la', 'el', 'los', 'las', 'de', 'del', 'y', 'estudio', 'sa', 'srl', 's', 'r', 'l', 'a', 'seguros', 'cia'])

/** El nombre de un proveedor para compararlo: «Estudio RVL S.R.L.» y «rvl» dan lo mismo. */
export const claveDeProveedor = (nombre: string): string =>
  clave(nombre)
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((p) => p !== '' && !PALABRAS_DE_RELLENO.has(p))
    .join('')

const ES_TALLER = /taller|parabrisa|cristal|neumatic|chaper|motors|concesionari|gomeria/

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
  // La compañía de Zoho es un proveedor de Zoho: el catálogo de aseguradoras guarda su ID.
  const porProveedor = new Map(
    (
      await sql<{ id: string; alias: string }[]>`
        select insurer_id::text as id, alias from insurer_alias where source_system = 'Zoho:Proveedores.id'`
    ).map((r) => [r.alias, r.id]),
  )
  const companiaDe = (plan: PlanDeSiniestro): string | null =>
    (plan.companiaId === null ? undefined : porProveedor.get(plan.companiaId)) ??
    (plan.compania === null ? null : (companias.get(clave(companiaCanonica(plan.compania))) ?? null))

  const numeros = [...new Set(nuevos.map((p) => p.numeroDePoliza).filter((n) => n !== null))]
  const polizas = await sql<{ id: string; insurer_id: string; numero: string; tomador: string | null }[]>`
    with cargadas as materialized (
      select p.id, p.insurer_id, ${policyNumberKey(sql, sql`i.canonical_name`, sql`p.policy_number`)} as clave
      from policy p join insurer i on i.id = p.insurer_id
    ), pedidas as materialized (
      select i.id as insurer_id, z.numero, ${policyNumberKey(sql, sql`i.canonical_name`, sql`z.numero`)} as clave
      from insurer i cross join unnest(${numeros}::text[]) as z (numero)
    )
    select c.id::text as id, c.insurer_id::text as insurer_id, z.numero,
      (select pv.holder_party_id::text from policy_version pv
        where pv.policy_id = c.id order by pv.effective_to is null desc, pv.version_number desc limit 1) as tomador
    from cargadas c join pedidas z using (insurer_id, clave)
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
  const ubicados: Omit<Destino, 'interlocutores'>[] = []
  for (const plan of nuevos) {
    const insurerId = companiaDe(plan)
    if (plan.compania !== null && insurerId === null) companiasSinEncontrar.add(plan.compania)
    const porVinculo = vinculo('Cuentas', plan.cuentaId) ?? vinculo('Contactos', plan.contactoId)
    const mismas = plan.numeroDePoliza === null ? [] : polizas.filter((p) => p.numero === plan.numeroDePoliza)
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
    ubicados.push({ plan, id: randomUUID(), partyId, policyId: poliza?.id ?? null, insurerId: insurerId ?? (poliza?.insurer_id ?? null) })
  }

  // Interlocutores. El liquidador puede ser una aseguradora (liquida ella misma), un
  // proveedor que ya está o uno nuevo.
  const aseguradoras = new Map<string, { readonly partyId: string; readonly nombre: string }>()
  for (const r of await sql<{ nombre: string; party: string; canonico: string }[]>`
    select i.canonical_name as nombre, i.organization_party_id::text as party, i.canonical_name as canonico from insurer i
    union all
    select a.alias, i.organization_party_id::text, i.canonical_name from insurer_alias a join insurer i on i.id = a.insurer_id`) {
    for (const k of [clave(r.nombre), claveDeProveedor(r.nombre)])
      if (k !== '' && !aseguradoras.has(k)) aseguradoras.set(k, { partyId: r.party, nombre: r.canonico })
  }
  const proveedores = new Map<string, { readonly partyId: string; readonly nombre: string }>()
  for (const r of await sql<{ party: string; nombre: string }[]>`
    select p.id::text as party, ${partyNameSql(sql)} as nombre
    from party_role r
    join party p on p.id = r.party_id
    left join person_profile pp on pp.party_id = p.id
    left join organization_profile op on op.party_id = p.id
    where r.role = 'PROVEEDOR' and r.valid_to is null and p.status = 'ACTIVE'
    order by r.valid_from`) {
    const k = claveDeProveedor(r.nombre)
    if (k !== '' && !proveedores.has(k)) proveedores.set(k, { partyId: r.party, nombre: r.nombre })
  }
  // Los estudios que no están: cuántas veces aparece cada uno y cómo se escribe más seguido.
  const escrituras = new Map<string, Map<string, number>>()
  for (const u of ubicados) {
    const nombre = u.plan.liquidador?.nombre
    if (nombre === undefined || nombre.includes('@')) continue
    const k = claveDeProveedor(nombre)
    if (k.length < 3) continue
    const formas = escrituras.get(k) ?? new Map<string, number>()
    formas.set(nombre, (formas.get(nombre) ?? 0) + 1)
    escrituras.set(k, formas)
  }
  const proveedoresNuevos = new Map<string, ProveedorNuevo>()
  let liquidadoresComoTexto = 0
  const liquidadorDe = (nombre: string): { readonly partyId: string | null; readonly nombre: string } => {
    const k = claveDeProveedor(nombre)
    const existente = aseguradoras.get(clave(companiaCanonica(nombre))) ?? (k === '' ? undefined : (aseguradoras.get(k) ?? proveedores.get(k)))
    if (existente !== undefined) return existente
    const formas = [...(escrituras.get(k) ?? new Map<string, number>()).entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    if (formas.reduce((n, [, veces]) => n + veces, 0) < 2) {
      liquidadoresComoTexto += 1
      return { partyId: null, nombre }
    }
    const visible = properName(formas[0]?.[0] ?? nombre).slice(0, 160)
    const nuevo = proveedoresNuevos.get(k) ?? { id: randomUUID(), nombre: visible, categoria: ES_TALLER.test(clave(visible)) ? 'TALLER' : 'LIQUIDADOR' }
    proveedoresNuevos.set(k, nuevo)
    return { partyId: nuevo.id, nombre: nuevo.nombre }
  }
  const nombres = new Map(
    (
      await sql<{ id: string; nombre: string }[]>`
        select p.id::text as id, ${partyNameSql(sql)} as nombre
        from party p
        left join person_profile pp on pp.party_id = p.id
        left join organization_profile op on op.party_id = p.id
        where p.id = any(${[...new Set([...ubicados.map((u) => u.partyId), ...existentes])]}::uuid[])`
    ).map((r) => [r.id, r.nombre.slice(0, 200)]),
  )
  const interlocutoresDe = (u: Omit<Destino, 'interlocutores'>): Interlocutor[] => {
    const { plan } = u
    const lista: Interlocutor[] = []
    const vinculado = vinculo('Contactos', plan.contactoId)
    // «Nombre y apellido» distinto del Contacto es otra persona: quien denunció.
    const denunciante = plan.denunciante !== null && (plan.contacto === null || clave(plan.denunciante) !== clave(plan.contacto)) ? plan.denunciante : null
    if (vinculado !== undefined || plan.contacto !== null) {
      lista.push({
        rol: 'CLIENTE',
        partyId: vinculado ?? null,
        nombre: plan.contacto ?? (vinculado === undefined ? undefined : nombres.get(vinculado)) ?? 'Contacto',
        contacto: denunciante === null ? plan.correos : null,
      })
    }
    if (denunciante !== null) lista.push({ rol: 'CLIENTE', partyId: null, nombre: denunciante, contacto: plan.correos })
    if (lista.length === 0 && plan.correos !== null)
      lista.push({ rol: 'CLIENTE', partyId: null, nombre: nombres.get(u.partyId) ?? 'Cliente', contacto: plan.correos })
    if (plan.gestor !== null) lista.push({ rol: 'GESTOR', partyId: null, nombre: plan.gestor, contacto: null })
    if (plan.liquidador !== null) {
      const l = liquidadorDe(plan.liquidador.nombre)
      lista.push({ rol: 'LIQUIDADOR', partyId: l.partyId, nombre: l.nombre, contacto: plan.liquidador.contacto })
    }
    return lista
  }
  for (const u of ubicados) destinos.push({ ...u, interlocutores: interlocutoresDe(u) })

  const abiertosPorEtapa: Partial<Record<ClaimStage, number>> = {}
  for (const d of destinos.filter((x) => !x.plan.cerrado)) abiertosPorEtapa[d.plan.etapa] = (abiertosPorEtapa[d.plan.etapa] ?? 0) + 1

  if (destinos.length > 0) await cargar(sql, destinos, [...proveedoresNuevos.values()], usuario)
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
    liquidadoresNuevos: [...proveedoresNuevos.values()].map((p) => (p.categoria === 'TALLER' ? `${p.nombre} (taller)` : p.nombre)).sort(),
    liquidadoresComoTexto,
    estadosDesconocidos: [...new Set(importados.map((p) => p.estadoDesconocido).filter((e) => e !== null))].sort(),
    monedasDesconocidas: [...new Set(importados.map((p) => p.monedaDesconocida).filter((m) => m !== null))].sort(),
    ilegibles: importados.flatMap((p) => p.ilegibles.map((campo) => `${p.zohoId}: ${campo}`)),
  }
}

const cargar = async (sql: Ejecutor, destinos: readonly Destino[], proveedores: readonly ProveedorNuevo[], usuario: string): Promise<void> => {
  if (proveedores.length > 0) {
    const json = sql.json(proveedores.map((p) => ({ id: p.id, nombre: p.nombre, categoria: p.categoria })))
    await sql`
      insert into party (id, kind, display_name_cache)
      select z.id, 'ORGANIZATION', z.nombre from jsonb_to_recordset(${json}) as z(id uuid, nombre text)`
    await sql`
      insert into organization_profile (party_id, legal_name)
      select z.id, z.nombre from jsonb_to_recordset(${json}) as z(id uuid, nombre text)`
    await sql`
      insert into party_role (party_id, role, provider_category)
      select z.id, 'PROVEEDOR', z.categoria from jsonb_to_recordset(${json}) as z(id uuid, nombre text, categoria text)`
  }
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
    riesgo: d.plan.riesgo,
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
      risk = coalesce(z.riesgo, c.risk),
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
      id uuid, insurer_id uuid, numero text, tipo text, riesgo text, fecha date, hora time, lugar text, relato text, causa text,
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
  const interlocutores = destinos.flatMap((d) =>
    d.interlocutores.map((k, i) => ({ id: d.id, rol: k.rol, party: k.partyId, nombre: k.nombre, contacto: k.contacto, orden: i, en: d.plan.creado })),
  )
  if (interlocutores.length > 0) {
    await sql`
      insert into service_case_contact (service_case_id, role, name, party_id, contact, created_at, updated_at)
      select z.id, z.rol, z.nombre, z.party, z.contacto,
        coalesce(z.en, now()) + z.orden * interval '1 millisecond', coalesce(z.en, now()) + z.orden * interval '1 millisecond'
      from jsonb_to_recordset(${sql.json(interlocutores)}) as z(
        id uuid, rol text, party uuid, nombre text, contacto text, orden int, en timestamptz
      )
    `
  }
}
