// Agrega a una base que ya está en uso (producción) lo que Zoho tiene y Broker OS todavía
// no: clientes, pólizas con sus endosos y renovaciones, teléfonos, mails, carpetas de
// Drive y automotores. Sirve para un export parcial (por ejemplo, lo creado en Zoho en
// los últimos dos meses) y no reemplaza ni pisa nada de lo que el equipo cargó.
//
// - Un cliente se reconoce por su ID de Zoho (`party_source_link`, de la base de destino
//   o de otra base con los mismos clientes) y, si no lo tiene, por CUIT o DNI: así no se
//   duplica un cliente que el equipo cargó a mano. Si lo era, deja de ser prospecto.
// - Una póliza se reconoce por su ID de Zoho y, si no, por compañía y número: si el equipo
//   ya la cargó (por ejemplo, al renovar en Broker OS), no se crea otra; sus endosos y
//   automotores se agregan a la que ya está.
// - Una renovación queda vinculada a la póliza que renueva, como al renovar en Broker OS:
//   la anterior pasa a Renovada si estaba Vigente.
// - Lo que no se puede cargar (compañía desconocida, sin número, sin tomador) va a la
//   lista para revisar, con el ID de Zoho y el motivo.
//
// Corre en la transacción del llamador: el CLI la revierte si no se pide `--aplicar`.

import { POLICY_STATUS } from '../policy-edit.ts'
import { claimPolicyNumber } from '../policy-number.ts'
import { companiaCanonica, riesgoCanonico } from '../valores-canonicos.ts'
import { formatCuit, formatDni, properName } from '../text-format.ts'
import { classifyDriveUrl } from '../zoho-links/drive-url.ts'
import { COLUMNAS_AUTOMOTOR, aplicar as aplicarAutomotores, planificar as planificarAutomotores } from './automotores-zoho.ts'
import type { AutomotorZoho, PolizaDestino } from './automotores-zoho.ts'
import { completarCarpetas } from './completar-desde-zoho.ts'
import { aplicar as aplicarContactos, planificar as planificarContactos } from './contactos-zoho.ts'
import type { Canal, Entidad, Existente, ValorZoho } from './contactos-zoho.ts'
import { datosDePoliza } from './datos-de-poliza.ts'
import type { Ejecutor } from './db.ts'
import { CAMPOS_CONTACTO, CAMPOS_CUENTA, CAMPOS_ENDOSO, CAMPOS_POLIZA, facturaDeEndoso, pagoDeEndoso } from './zoho-fields.ts'

export type Fila = Readonly<Record<string, string | undefined>>

export interface LoteZoho {
  readonly cuentas: readonly Fila[]
  readonly contactos: readonly Fila[]
  readonly polizas: readonly Fila[]
  readonly endosos: readonly Fila[]
  readonly automotores: readonly Fila[]
}

export type MotivoRevision =
  | 'cliente_sin_id'
  | 'cliente_identificador_repetido'
  | 'poliza_sin_id'
  | 'poliza_compania_desconocida'
  | 'poliza_sin_numero'
  | 'poliza_numero_repetido_en_zoho'
  | 'poliza_repetida_descartada'
  | 'poliza_sin_tomador'
  | 'poliza_sin_vigencia'
  | 'renovacion_sin_anterior'
  | 'renovacion_anterior_ya_renovada'

export interface Revision {
  readonly modulo: 'Cuentas' | 'Contactos' | 'Polizas'
  readonly zohoId: string
  readonly motivo: MotivoRevision
}

export interface Resumen {
  readonly clientes: {
    readonly yaEstaban: number
    readonly reconocidosPorIdentificador: number
    readonly prospectosConvertidos: number
    readonly nuevos: { readonly empresas: number; readonly personas: number }
    readonly membresias: number
  }
  readonly polizas: {
    readonly leidas: number
    readonly yaEstaban: number
    readonly yaCargadasEnBrokerOs: number
    readonly nuevas: number
    readonly renovacionesVinculadas: number
    readonly anterioresMarcadasRenovadas: number
    readonly conDocumento: number
  }
  /** `sinPoliza`: endosos de pólizas que no están en Broker OS (por ejemplo, vencidas antes de 2026). */
  readonly endosos: { readonly leidos: number; readonly nuevos: number; readonly yaEstaban: number; readonly sinPoliza: number }
  readonly contactos: { readonly altas: number; readonly aFormato: number; readonly bajasPorRepetidos: number; readonly aRevisar: number }
  readonly carpetas: { readonly nuevas: number; readonly yaTenian: number }
  readonly automotores: { readonly nuevos: number; readonly vinculos: number; readonly yaCargados: number; readonly aRevisar: number }
  readonly revisar: readonly Revision[]
}

const FECHA = /^\d{4}-\d{2}-\d{2}$/

const valor = (fila: Fila, columna: string): string | null => {
  const limpio = fila[columna]?.trim() ?? ''
  return limpio === '' ? null : limpio
}

const digitos = (texto: string | null): string => (texto ?? '').replace(/\D/g, '')

const fecha = (texto: string | null): string | null => (texto !== null && FECHA.test(texto) ? texto : null)

/** La misma fecha un año antes; el 29/02 pasa al 28/02. */
export const unAnioAntes = (iso: string): string => {
  const [a, m, d] = iso.split('-').map(Number) as [number, number, number]
  const dia = m === 2 && d === 29 ? 28 : d
  return `${String(a - 1).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(dia).padStart(2, '0')}`
}

/** Ante un empate de datos completos, el riesgo más específico o más probable (Emiliano, 2026-12-11). */
const RIESGOS_PREFERIDOS = ['responsabilidad civil maquinaria', 'vida obligatorio']

/** De varias pólizas de Zoho con la misma compañía y número, la que queda; `null` si no se puede decidir. */
export const elegirRepetida = (grupo: readonly Fila[]): Fila | null => {
  const completos = (f: Fila): number => Object.values(f).filter((v) => (v?.trim() ?? '') !== '').length
  const max = Math.max(...grupo.map(completos))
  const mejores = grupo.filter((f) => completos(f) === max)
  if (mejores.length === 1) return mejores[0] ?? null
  for (const riesgo of RIESGOS_PREFERIDOS) {
    const preferidas = mejores.filter((f) => (valor(f, CAMPOS_POLIZA.riesgo) ?? '').toLowerCase() === riesgo)
    if (preferidas.length === 1) return preferidas[0] ?? null
  }
  return null
}

/** Las columnas que el script lee de cada módulo. Si el export no trae alguna, se detiene. */
export const COLUMNAS_REQUERIDAS: Readonly<Record<keyof LoteZoho, readonly string[]>> = {
  cuentas: [CAMPOS_CUENTA.idDeRegistro, CAMPOS_CUENTA.nombreDeCuenta, CAMPOS_CUENTA.cuit, CAMPOS_CUENTA.telefono, CAMPOS_CUENTA.driveUrl],
  contactos: [
    CAMPOS_CONTACTO.idDeRegistro, CAMPOS_CONTACTO.nombre, CAMPOS_CONTACTO.apellidos, CAMPOS_CONTACTO.nombreDeCuentaId,
    CAMPOS_CONTACTO.dni, CAMPOS_CONTACTO.cuil, CAMPOS_CONTACTO.fechaDeNacimiento, CAMPOS_CONTACTO.correoElectronico,
    CAMPOS_CONTACTO.correoElectronicoSecundario, CAMPOS_CONTACTO.telefono, CAMPOS_CONTACTO.otroTelefono, CAMPOS_CONTACTO.movil,
    CAMPOS_CONTACTO.driveUrl,
  ],
  polizas: [
    CAMPOS_POLIZA.idDeRegistro, CAMPOS_POLIZA.numeroDePoliza, CAMPOS_POLIZA.contactoId, CAMPOS_POLIZA.cuentaId,
    CAMPOS_POLIZA.vigenciaInicio, CAMPOS_POLIZA.vigenciaFin, CAMPOS_POLIZA.companiaId, CAMPOS_POLIZA.compania,
    CAMPOS_POLIZA.estado, CAMPOS_POLIZA.riesgo, CAMPOS_POLIZA.renovadaDePolizaN, CAMPOS_POLIZA.tipoDeRenovacion,
    CAMPOS_POLIZA.prima, CAMPOS_POLIZA.moneda,
  ],
  endosos: [
    CAMPOS_ENDOSO.idDeRegistro, CAMPOS_ENDOSO.numeroDeEndoso, CAMPOS_ENDOSO.perteneceAPolizaNId,
    CAMPOS_ENDOSO.inicioVigencia, CAMPOS_ENDOSO.finVigencia, CAMPOS_ENDOSO.tipoEndoso,
  ],
  automotores: Object.values(COLUMNAS_AUTOMOTOR),
}

/**
 * @param vinculosExternos «Contactos:<id>» o «Cuentas:<id>» → party_id, leídos de otra
 *   base con los mismos clientes. Sólo se usan los de clientes que existen en el destino.
 */
export const cargarNuevos = async (sql: Ejecutor, lote: LoteZoho, vinculosExternos: ReadonlyMap<string, string>): Promise<Resumen> => {
  const revisar: Revision[] = []
  const aRevision = (modulo: Revision['modulo'], zohoId: string, motivo: MotivoRevision): void => {
    revisar.push({ modulo, zohoId, motivo })
  }

  // ── 1. Clientes ────────────────────────────────────────────────────────────────────
  const propios = await sql<{ k: string; party_id: string }[]>`
    select source_entity_type || ':' || source_record_id as k, party_id::text as party_id
    from party_source_link where source_system = 'Zoho'`
  const externos = [...vinculosExternos.values()]
  const existentesExternos = new Set(
    (await sql<{ id: string }[]>`select id::text as id from party where id = any(${externos}::uuid[])`).map((r) => r.id),
  )
  const vinculos = new Map<string, string>()
  for (const [k, id] of vinculosExternos) if (existentesExternos.has(id)) vinculos.set(k, id)
  for (const r of propios) vinculos.set(r.k, r.party_id)

  const porCuit = new Map<string, string[]>()
  const porDni = new Map<string, string[]>()
  const agregar = (m: Map<string, string[]>, k: string, id: string): void => {
    if (k === '') return
    const ids = m.get(k) ?? []
    if (!ids.includes(id)) m.set(k, [...ids, id])
  }
  for (const r of await sql<{ id: string; cuit: string | null }[]>`
    select p.id::text as id, op.cuit from party p join organization_profile op on op.party_id = p.id
    where p.status = 'ACTIVE' and p.id not in (select organization_party_id from insurer)`) {
    const d = digitos(r.cuit)
    if (d.length === 11) agregar(porCuit, d, r.id)
  }
  for (const r of await sql<{ id: string; dni: string | null; cuil: string | null }[]>`
    select p.id::text as id, pp.dni, pp.cuil from party p join person_profile pp on pp.party_id = p.id where p.status = 'ACTIVE'`) {
    const dni = digitos(r.dni)
    if (dni.length >= 6) agregar(porDni, `dni:${dni}`, r.id)
    const cuil = digitos(r.cuil)
    if (cuil.length === 11) {
      agregar(porDni, `cuil:${cuil}`, r.id)
      agregar(porDni, `dni:${cuil.slice(2, 10).replace(/^0+/, '')}`, r.id)
    }
  }

  let yaEstaban = 0
  let reconocidos = 0
  let prospectos = 0
  let empresas = 0
  let personas = 0

  const vincular = async (entidad: Entidad, zohoId: string, partyId: string): Promise<void> => {
    await sql`
      insert into party_source_link (source_system, source_entity_type, source_record_id, party_id)
      values ('Zoho', ${entidad}, ${zohoId}, ${partyId})
      on conflict (source_system, source_entity_type, source_record_id) do nothing`
    vinculos.set(`${entidad}:${zohoId}`, partyId)
  }

  /** El cliente ya cargado con ese identificador, `null` si no hay, `false` si hay más de uno (va a revisar). */
  const reconocer = async (entidad: Entidad, zohoId: string, candidatos: readonly string[]): Promise<string | null | false> => {
    const unicos = [...new Set(candidatos)]
    if (unicos.length === 0) return null
    if (unicos.length > 1) {
      aRevision(entidad, zohoId, 'cliente_identificador_repetido')
      return false
    }
    const [id] = unicos as [string]
    const cerrados = await sql`
      update party_role set valid_to = clock_timestamp()
      where party_id = ${id} and role = 'PROSPECT' and valid_to is null
      returning id`
    prospectos += cerrados.length > 0 ? 1 : 0
    reconocidos += 1
    return id
  }

  for (const fila of lote.cuentas) {
    const zohoId = valor(fila, CAMPOS_CUENTA.idDeRegistro)
    if (zohoId === null) {
      aRevision('Cuentas', '', 'cliente_sin_id')
      continue
    }
    if (vinculos.has(`Cuentas:${zohoId}`)) {
      yaEstaban += 1
      continue
    }
    const cuit = digitos(valor(fila, CAMPOS_CUENTA.cuit))
    const conocido = await reconocer('Cuentas', zohoId, cuit.length === 11 ? (porCuit.get(cuit) ?? []) : [])
    if (conocido === false) continue
    if (conocido !== null) {
      await vincular('Cuentas', zohoId, conocido)
      continue
    }
    const nombre = properName(valor(fila, CAMPOS_CUENTA.nombreDeCuenta) ?? zohoId).slice(0, 160)
    const [party] = await sql<{ id: string }[]>`insert into party (kind, display_name_cache) values ('ORGANIZATION', ${nombre}) returning id::text as id`
    if (party === undefined) throw new Error('no se pudo crear el cliente')
    const cuitGuardado = valor(fila, CAMPOS_CUENTA.cuit) === null ? null : formatCuit(valor(fila, CAMPOS_CUENTA.cuit))
    await sql`insert into organization_profile (party_id, legal_name, cuit) values (${party.id}, ${nombre}, ${cuitGuardado})`
    await vincular('Cuentas', zohoId, party.id)
    if (cuit.length === 11) agregar(porCuit, cuit, party.id)
    empresas += 1
  }

  for (const fila of lote.contactos) {
    const zohoId = valor(fila, CAMPOS_CONTACTO.idDeRegistro)
    if (zohoId === null) {
      aRevision('Contactos', '', 'cliente_sin_id')
      continue
    }
    if (vinculos.has(`Contactos:${zohoId}`)) {
      yaEstaban += 1
      continue
    }
    const dni = digitos(valor(fila, CAMPOS_CONTACTO.dni))
    const cuil = digitos(valor(fila, CAMPOS_CONTACTO.cuil))
    const candidatos = [
      ...(dni.length >= 6 ? (porDni.get(`dni:${dni}`) ?? []) : []),
      ...(cuil.length === 11 ? (porDni.get(`cuil:${cuil}`) ?? []) : []),
    ]
    const conocido = await reconocer('Contactos', zohoId, candidatos)
    if (conocido === false) continue
    if (conocido !== null) {
      await vincular('Contactos', zohoId, conocido)
      continue
    }
    const nombre = properName(valor(fila, CAMPOS_CONTACTO.nombre) ?? '')
    const apellido = properName(valor(fila, CAMPOS_CONTACTO.apellidos) ?? '')
    const visible = [nombre, apellido].filter((p) => p !== '').join(' ') || zohoId
    const [party] = await sql<{ id: string }[]>`insert into party (kind, display_name_cache) values ('PERSON', ${visible}) returning id::text as id`
    if (party === undefined) throw new Error('no se pudo crear el cliente')
    const dniGuardado = valor(fila, CAMPOS_CONTACTO.dni) === null ? null : formatDni(valor(fila, CAMPOS_CONTACTO.dni))
    await sql`
      insert into person_profile (party_id, first_name, last_name, dni, cuil, birth_date)
      values (${party.id}, ${nombre}, ${apellido}, ${dniGuardado}, ${valor(fila, CAMPOS_CONTACTO.cuil)},
        ${fecha(valor(fila, CAMPOS_CONTACTO.fechaDeNacimiento))}::date)`
    await vincular('Contactos', zohoId, party.id)
    if (dni.length >= 6) agregar(porDni, `dni:${dni}`, party.id)
    personas += 1
  }

  // Persona ↔ empresa, como el importador original (§17).
  let membresias = 0
  for (const fila of lote.contactos) {
    const persona = vinculos.get(`Contactos:${valor(fila, CAMPOS_CONTACTO.idDeRegistro) ?? ''}`)
    const empresa = vinculos.get(`Cuentas:${valor(fila, CAMPOS_CONTACTO.nombreDeCuentaId) ?? ''}`)
    if (persona === undefined || empresa === undefined) continue
    const creada = await sql`
      insert into organization_membership (organization_party_id, person_party_id)
      select ${empresa}, ${persona}
      where not exists (
        select 1 from organization_membership
        where organization_party_id = ${empresa} and person_party_id = ${persona} and valid_to is null)
      returning id`
    membresias += creada.length
  }

  // ── 2. Pólizas ─────────────────────────────────────────────────────────────────────
  const aliases = new Map(
    (await sql<{ alias: string; insurer_id: string }[]>`
      select alias, insurer_id::text as insurer_id from insurer_alias where source_system = 'Zoho:Proveedores.id'`).map((r) => [r.alias, r.insurer_id]),
  )
  const porNombre = new Map<string, string>()
  for (const r of await sql<{ id: string; canonical_name: string }[]>`select id::text as id, canonical_name from insurer`) {
    porNombre.set(r.canonical_name.trim().toLowerCase(), r.id)
  }
  const compania = (fila: Fila): string | undefined => {
    const id = valor(fila, CAMPOS_POLIZA.companiaId)
    const porAlias = id === null ? undefined : aliases.get(id)
    if (porAlias !== undefined) return porAlias
    const nombre = valor(fila, CAMPOS_POLIZA.compania)
    return nombre === null ? undefined : porNombre.get(companiaCanonica(nombre).trim().toLowerCase())
  }

  // El número como lo guarda Broker OS: Zoho lo trae con ceros, puntos o guiones.
  const conNumero = lote.polizas.flatMap((fila) => {
    const insurerId = compania(fila)
    const escrito = valor(fila, CAMPOS_POLIZA.numeroDePoliza)?.slice(0, 60) ?? null
    return insurerId === undefined || escrito === null ? [] : [{ fila, insurerId, escrito }]
  })
  const unificados = await sql<{ numero: string }[]>`
    select policy_number_canonical(i.canonical_name, z.escrito) as numero
    from unnest(${conNumero.map((c) => c.insurerId)}::uuid[], ${conNumero.map((c) => c.escrito)}::text[]) with ordinality as z (insurer_id, escrito, orden)
    join insurer i on i.id = z.insurer_id
    order by z.orden`
  const numeroDe = new Map(conNumero.map((c, n) => [c.fila, unificados[n]?.numero ?? c.escrito]))

  const zohoIds = lote.polizas.map((f) => valor(f, CAMPOS_POLIZA.idDeRegistro)).filter((v): v is string => v !== null)
  const yaImportadas = new Map(
    (await sql<{ zoho: string; policy_id: string }[]>`
      select distinct on (source_event_id) source_event_id as zoho, policy_id::text as policy_id
      from policy_version where source_event_type = 'Polizas' and source_event_id = any(${zohoIds}::text[])`).map((r) => [r.zoho, r.policy_id]),
  )
  /** ID de registro de Zoho → póliza de Broker OS, para endosos y automotores. */
  const polizaDeZoho = new Map(yaImportadas)

  // Zoho tiene a veces dos pólizas con la misma compañía y número. Queda la que tiene más
  // datos completos; si empatan, la del riesgo preferido. Si sigue el empate, van a revisar.
  const porNumero = new Map<string, Fila[]>()
  for (const fila of lote.polizas) {
    const aseguradora = compania(fila)
    const numero = numeroDe.get(fila) ?? null
    if (aseguradora !== undefined && numero !== null) porNumero.set(`${aseguradora}::${numero}`, [...(porNumero.get(`${aseguradora}::${numero}`) ?? []), fila])
  }
  const descartadas = new Set<Fila>()
  const empatadas = new Set<Fila>()
  for (const grupo of porNumero.values()) {
    if (grupo.length < 2) continue
    const elegida = elegirRepetida(grupo)
    for (const f of grupo) if (f !== elegida) (elegida === null ? empatadas : descartadas).add(f)
  }

  let polizasYaEstaban = 0
  let yaEnBrokerOs = 0
  let nuevas = 0
  let conDocumento = 0
  const creadas: { readonly policyId: string; readonly fila: Fila; readonly insurerId: string; readonly numero: string }[] = []

  for (const fila of lote.polizas) {
    const zohoId = valor(fila, CAMPOS_POLIZA.idDeRegistro)
    if (zohoId === null) {
      aRevision('Polizas', '', 'poliza_sin_id')
      continue
    }
    if (yaImportadas.has(zohoId)) {
      polizasYaEstaban += 1
      continue
    }
    const insurerId = compania(fila)
    if (insurerId === undefined) {
      aRevision('Polizas', zohoId, 'poliza_compania_desconocida')
      continue
    }
    const numero = numeroDe.get(fila) ?? null
    if (numero === null) {
      aRevision('Polizas', zohoId, 'poliza_sin_numero')
      continue
    }
    if (empatadas.has(fila)) {
      aRevision('Polizas', zohoId, 'poliza_numero_repetido_en_zoho')
      continue
    }
    if (descartadas.has(fila)) {
      aRevision('Polizas', zohoId, 'poliza_repetida_descartada')
      continue
    }
    const cargada = await claimPolicyNumber(sql, insurerId, numero)
    if (cargada !== null) {
      yaEnBrokerOs += 1
      polizaDeZoho.set(zohoId, cargada.id)
      continue
    }

    const tomador =
      vinculos.get(`Cuentas:${valor(fila, CAMPOS_POLIZA.cuentaId) ?? ''}`) ?? vinculos.get(`Contactos:${valor(fila, CAMPOS_POLIZA.contactoId) ?? ''}`)
    if (tomador === undefined) {
      aRevision('Polizas', zohoId, 'poliza_sin_tomador')
      continue
    }
    const fin = fecha(valor(fila, CAMPOS_POLIZA.vigenciaFin))
    // Sin inicio en Zoho, se toma un año antes del fin (Emiliano, 2026-12-11).
    const inicio = fecha(valor(fila, CAMPOS_POLIZA.vigenciaInicio)) ?? (fin === null ? null : unAnioAntes(fin))
    if (inicio === null || fin === null || fin < inicio) {
      aRevision('Polizas', zohoId, 'poliza_sin_vigencia')
      continue
    }

    const drive = classifyDriveUrl(valor(fila, CAMPOS_POLIZA.urlDriveDocPoliza) ?? '')
    const driveUrl = drive.ok && drive.target === 'FILE' && drive.url.length <= 500 ? drive.url : null
    const [policy] = await sql<{ id: string }[]>`
      insert into policy (insurer_id, policy_number, drive_url) values (${insurerId}, ${numero}, ${driveUrl}) returning id::text as id`
    if (policy === undefined) throw new Error('no se pudo crear la póliza')
    const datos = datosDePoliza(fila)
    await sql`
      insert into policy_version (
        policy_id, version_number, effective_from, effective_to, holder_party_id,
        product_reference, term_start_date, term_end_date, renewal_mode, premium, currency,
        status, producer, total_premium, sum_insured, payment_method,
        source_event_type, source_event_id
      ) values (
        ${policy.id}, 1, ${inicio}::date, null, ${tomador},
        ${riesgoCanonico(valor(fila, CAMPOS_POLIZA.riesgo))}, ${inicio}::date, ${fin}::date,
        ${valor(fila, CAMPOS_POLIZA.tipoDeRenovacion) === 'Automática' ? 'AUTOMATIC' : 'MANUAL'},
        ${valor(fila, CAMPOS_POLIZA.prima)}::numeric, ${valor(fila, CAMPOS_POLIZA.moneda)},
        ${datos.status}, ${datos.producer}, ${datos.totalPremium}::numeric, ${datos.sumInsured}::numeric, ${datos.paymentMethod},
        'Polizas', ${zohoId}
      )`
    polizaDeZoho.set(zohoId, policy.id)
    creadas.push({ policyId: policy.id, fila, insurerId, numero })
    if (driveUrl !== null) conDocumento += 1
    nuevas += 1
  }

  // Renovaciones: la nueva apunta a la que renueva; la anterior pasa a Renovada.
  let renovaciones = 0
  let marcadas = 0
  for (const c of creadas) {
    const anterior = valor(c.fila, CAMPOS_POLIZA.renovadaDePolizaN)
    if (anterior === null) continue
    const zohoId = valor(c.fila, CAMPOS_POLIZA.idDeRegistro) ?? ''
    const previa = await claimPolicyNumber(sql, c.insurerId, anterior.slice(0, 60))
    if (previa?.id === c.policyId) continue
    if (previa === null) {
      aRevision('Polizas', zohoId, 'renovacion_sin_anterior')
      continue
    }
    const [sucesora] = await sql`select 1 from policy where renewed_from_policy_id = ${previa.id} and id <> ${c.policyId} limit 1`
    if (sucesora !== undefined) {
      aRevision('Polizas', zohoId, 'renovacion_anterior_ya_renovada')
      continue
    }
    await sql`update policy set renewed_from_policy_id = ${previa.id} where id = ${c.policyId}`
    renovaciones += 1
    const cambiadas = await sql`
      update policy_version set status = ${POLICY_STATUS.renovada}
      where policy_id = ${previa.id} and effective_to is null and (status is null or status = ${POLICY_STATUS.vigente})
      returning id`
    marcadas += cambiadas.length > 0 ? 1 : 0
  }

  // ── 3. Endosos ─────────────────────────────────────────────────────────────────────
  const padres = [...new Set(lote.endosos.map((f) => valor(f, CAMPOS_ENDOSO.perteneceAPolizaNId)).filter((v): v is string => v !== null && !polizaDeZoho.has(v)))]
  for (const r of await sql<{ zoho: string; policy_id: string }[]>`
    select distinct on (source_event_id) source_event_id as zoho, policy_id::text as policy_id
    from policy_version where source_event_type = 'Polizas' and source_event_id = any(${padres}::text[])`) {
    polizaDeZoho.set(r.zoho, r.policy_id)
  }
  let endososNuevos = 0
  let endososYaEstaban = 0
  let sinPoliza = 0
  for (const fila of lote.endosos) {
    const zohoId = valor(fila, CAMPOS_ENDOSO.idDeRegistro)
    const policyId = polizaDeZoho.get(valor(fila, CAMPOS_ENDOSO.perteneceAPolizaNId) ?? '')
    if (zohoId === null || policyId === undefined) {
      sinPoliza += 1
      continue
    }
    const creado = await sql`
      insert into endorsement (policy_id, number, kind, effective_from, effective_to, source_reference, invoice_number, payment_status)
      values (
        ${policyId}, ${valor(fila, CAMPOS_ENDOSO.numeroDeEndoso)}, ${valor(fila, CAMPOS_ENDOSO.tipoEndoso) ?? 'DESCONOCIDO'},
        ${fecha(valor(fila, CAMPOS_ENDOSO.inicioVigencia))}::date, ${fecha(valor(fila, CAMPOS_ENDOSO.finVigencia))}::date, ${zohoId},
        ${facturaDeEndoso(valor(fila, CAMPOS_ENDOSO.nroDeFactura))}, ${pagoDeEndoso(valor(fila, CAMPOS_ENDOSO.pago))}
      )
      on conflict (source_reference) do nothing
      returning id`
    if (creado.length > 0) endososNuevos += 1
    else endososYaEstaban += 1
  }

  // ── 4. Teléfonos y mails, con las reglas de `contactos-zoho.ts` ────────────────────────
  const columnasContacto: readonly { entidad: Entidad; canal: Canal; columna: string }[] = [
    { entidad: 'Contactos', canal: 'EMAIL', columna: CAMPOS_CONTACTO.correoElectronico },
    { entidad: 'Contactos', canal: 'EMAIL', columna: CAMPOS_CONTACTO.correoElectronicoSecundario },
    { entidad: 'Contactos', canal: 'PHONE', columna: CAMPOS_CONTACTO.telefono },
    { entidad: 'Contactos', canal: 'PHONE', columna: CAMPOS_CONTACTO.otroTelefono },
    { entidad: 'Contactos', canal: 'PHONE', columna: CAMPOS_CONTACTO.movil },
    { entidad: 'Cuentas', canal: 'PHONE', columna: CAMPOS_CUENTA.telefono },
    { entidad: 'Cuentas', canal: 'EMAIL', columna: CAMPOS_CUENTA.emailEncargado },
  ]
  const valores: ValorZoho[] = []
  for (const [entidad, filas] of [['Contactos', lote.contactos], ['Cuentas', lote.cuentas]] as const) {
    for (const fila of filas) {
      const zohoId = valor(fila, 'ID de registro') ?? ''
      for (const c of columnasContacto) {
        const v = c.entidad === entidad ? valor(fila, c.columna) : null
        if (v !== null) valores.push({ entidad, zohoId, canal: c.canal, columna: c.columna, valor: v })
      }
    }
  }
  const existentes = await sql<Existente[]>`
    select id, party_id as "partyId", channel, value, normalized_value as "normalizedValue", source
    from contact_point
    where status = 'ACTIVE' and (valid_to is null or valid_to > now())`
  const planContactos = planificarContactos(valores, vinculos, existentes)
  await aplicarContactos(sql, planContactos)

  // ── 5. Carpetas de Drive del cliente ─────────────────────────────────────────────────
  const carpetas = await completarCarpetas(sql, lote.contactos, lote.cuentas, vinculos, true)

  // ── 6. Automotores, con las reglas de `automotores-zoho.ts` ──────────────────────────
  let automotores: Resumen['automotores'] = { nuevos: 0, vinculos: 0, yaCargados: 0, aRevisar: 0 }
  if (lote.automotores.length > 0) {
    const filas: AutomotorZoho[] = lote.automotores.map((f) => ({
      zohoId: f[COLUMNAS_AUTOMOTOR.id] ?? '',
      patente: f[COLUMNAS_AUTOMOTOR.patente] ?? '',
      marca: f[COLUMNAS_AUTOMOTOR.marca] ?? '',
      modelo: f[COLUMNAS_AUTOMOTOR.modelo] ?? '',
      anio: f[COLUMNAS_AUTOMOTOR.anio] ?? '',
      polizaId: f[COLUMNAS_AUTOMOTOR.poliza] ?? '',
    }))
    const pedidas = [...new Set(filas.map((f) => f.polizaId.trim()).filter((v) => v !== ''))]
    const destinos = await sql<{ zoho: string; policy_id: string; tomador: string; inicio: string }[]>`
      select z.zoho, ultima.policy_id::text as policy_id, ultima.holder_party_id::text as tomador, ultima.term_start_date::text as inicio
      from jsonb_to_recordset(${sql.json(pedidas.flatMap((zoho) => { const id = polizaDeZoho.get(zoho); return id === undefined ? [] : [{ zoho, policy_id: id }] }))})
        as z (zoho text, policy_id uuid)
      join lateral (
        select x.policy_id, x.holder_party_id, x.term_start_date from policy_version x
        where x.policy_id = z.policy_id
        order by (x.effective_to is null) desc, x.version_number desc
        limit 1
      ) ultima on true`
    const polizas = new Map<string, PolizaDestino>(destinos.map((d) => [d.zoho, { policyId: d.policy_id, tomador: d.tomador, inicio: d.inicio }]))
    const patentes = new Set((await sql<{ plate: string }[]>`select plate from vehicle where plate is not null`).map((r) => r.plate))
    const plan = planificarAutomotores(filas, polizas, patentes)
    await aplicarAutomotores(sql, plan)
    automotores = { nuevos: plan.altas.length, vinculos: plan.vinculos.length, yaCargados: plan.yaCargadas, aRevisar: plan.revisar.length }
  }

  return {
    clientes: {
      yaEstaban,
      reconocidosPorIdentificador: reconocidos,
      prospectosConvertidos: prospectos,
      nuevos: { empresas, personas },
      membresias,
    },
    polizas: {
      leidas: lote.polizas.length,
      yaEstaban: polizasYaEstaban,
      yaCargadasEnBrokerOs: yaEnBrokerOs,
      nuevas,
      renovacionesVinculadas: renovaciones,
      anterioresMarcadasRenovadas: marcadas,
      conDocumento,
    },
    endosos: { leidos: lote.endosos.length, nuevos: endososNuevos, yaEstaban: endososYaEstaban, sinPoliza },
    contactos: {
      altas: planContactos.altas.length,
      aFormato: planContactos.actualizar.length,
      bajasPorRepetidos: planContactos.bajas.length,
      aRevisar: planContactos.revisar.length,
    },
    carpetas: { nuevas: carpetas.nuevas, yaTenian: carpetas.yaTenian },
    automotores,
    revisar,
  }
}
