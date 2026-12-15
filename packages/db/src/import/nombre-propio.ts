// Pasa a nombre propio lo que quedó cargado todo en mayúsculas (casi todo lo que vino de
// Zoho): nombres de personas y empresas, marcas y modelos de vehículos, y lugar, causa,
// descripción, relato e interlocutores de los siniestros. Sólo toca valores enteros en
// mayúsculas: lo que alguien escribió con minúsculas queda como está. Correrlo dos veces
// no cambia nada. Cada cambio deja un `audit_event` con quién lo corrió.

import { esTodoMayusculas, properName, sentenceCase, sentenceCaseByLine, vehicleModel } from '../text-format.ts'
import type { Ejecutor } from './db.ts'

export interface ResultadoNombrePropio {
  readonly personas: number
  readonly empresas: number
  readonly vehiculos: number
  readonly siniestros: number
  readonly interlocutores: number
  /** Algunos cambios de empresas y vehículos, para revisar antes de aplicar. */
  readonly ejemplos: readonly string[]
}

/** El valor nuevo si estaba todo en mayúsculas; si no, el mismo. */
const formatear = (valor: string | null, formato: (t: string) => string): string | null =>
  valor === null || !esTodoMayusculas(valor) || /@|https?:/i.test(valor) ? valor : formato(valor)

const MOTIVO = 'MAYUSCULAS_A_NOMBRE_PROPIO'

const auditar = async (sql: Ejecutor, usuario: string, accion: string, tipo: string, ids: readonly string[]): Promise<void> => {
  if (ids.length === 0) return
  await sql`
    insert into audit_event (actor_user_id, origin, action, object_type, object_id, outcome, reason_code)
    select ${usuario}::uuid, 'cli', ${accion}, ${tipo}, id, 'ok', ${MOTIVO} from unnest(${sql.array([...ids])}::text[]) as id`
}

const completo = (nombre: string, apellido: string): string => [nombre.trim(), apellido.trim()].filter((p) => p !== '').join(' ')

export const pasarANombrePropio = async (sql: Ejecutor, usuario: string): Promise<ResultadoNombrePropio> => {
  const deEmpresas: string[] = []
  const deVehiculos: string[] = []
  const anotar = (lista: string[], antes: string | null, despues: string | null): void => {
    if (antes !== null && despues !== null && antes !== despues && lista.length < 10) lista.push(`${antes} → ${despues}`)
  }

  // Personas: nombre y apellido; el nombre visible se arma de nuevo si salía de ellos.
  const personas = await sql<{ id: string; nombre: string; apellido: string; visible: string | null }[]>`
    select pp.party_id as id, pp.first_name as nombre, pp.last_name as apellido, p.display_name_cache as visible
    from person_profile pp join party p on p.id = pp.party_id`
  const cambiosDePersonas = personas.flatMap((p) => {
    const nombre = formatear(p.nombre, properName) ?? ''
    const apellido = formatear(p.apellido, properName) ?? ''
    const visible =
      p.visible !== null && p.visible === completo(p.nombre, p.apellido) ? completo(nombre, apellido) : formatear(p.visible, properName)
    return nombre === p.nombre && apellido === p.apellido && visible === p.visible ? [] : [{ id: p.id, nombre, apellido, visible }]
  })
  if (cambiosDePersonas.length > 0) {
    const json = sql.json(cambiosDePersonas)
    await sql`
      update person_profile pp set first_name = z.nombre, last_name = z.apellido
      from jsonb_to_recordset(${json}) as z(id uuid, nombre text, apellido text)
      where pp.party_id = z.id`
    await sql`
      update party p set display_name_cache = z.visible
      from jsonb_to_recordset(${json}) as z(id uuid, visible text)
      where p.id = z.id`
  }
  await auditar(sql, usuario, 'party.update_name', 'party', cambiosDePersonas.map((c) => c.id))

  // Empresas: razón social, nombre de fantasía y nombre visible.
  const empresas = await sql<{ id: string; razon: string; fantasia: string | null; visible: string | null }[]>`
    select op.party_id as id, op.legal_name as razon, op.trade_name as fantasia, p.display_name_cache as visible
    from organization_profile op join party p on p.id = op.party_id`
  const cambiosDeEmpresas = empresas.flatMap((e) => {
    const razon = formatear(e.razon, properName) ?? e.razon
    const fantasia = formatear(e.fantasia, properName)
    const visible = formatear(e.visible, properName)
    anotar(deEmpresas, e.razon, razon)
    return razon === e.razon && fantasia === e.fantasia && visible === e.visible ? [] : [{ id: e.id, razon, fantasia, visible }]
  })
  if (cambiosDeEmpresas.length > 0) {
    const json = sql.json(cambiosDeEmpresas)
    await sql`
      update organization_profile op set legal_name = z.razon, trade_name = z.fantasia
      from jsonb_to_recordset(${json}) as z(id uuid, razon text, fantasia text)
      where op.party_id = z.id`
    await sql`
      update party p set display_name_cache = z.visible
      from jsonb_to_recordset(${json}) as z(id uuid, visible text)
      where p.id = z.id`
  }
  await auditar(sql, usuario, 'party.update_name', 'party', cambiosDeEmpresas.map((c) => c.id))

  // Vehículos: marca y modelo.
  const vehiculos = await sql<{ id: string; marca: string | null; modelo: string | null }[]>`
    select id, brand as marca, model as modelo from vehicle`
  const cambiosDeVehiculos = vehiculos.flatMap((v) => {
    const marca = formatear(v.marca, properName)
    const modelo = formatear(v.modelo, vehicleModel)
    anotar(deVehiculos, v.modelo, modelo)
    return marca === v.marca && modelo === v.modelo ? [] : [{ id: v.id, marca, modelo }]
  })
  if (cambiosDeVehiculos.length > 0) {
    await sql`
      update vehicle v set brand = z.marca, model = z.modelo
      from jsonb_to_recordset(${sql.json(cambiosDeVehiculos)}) as z(id uuid, marca text, modelo text)
      where v.id = z.id`
  }
  await auditar(sql, usuario, 'vehicle.update', 'vehicle', cambiosDeVehiculos.map((c) => c.id))

  // Siniestros: lugar, causa, descripción y relato del asegurado.
  const siniestros = await sql<{ id: string; lugar: string | null; causa: string | null; descripcion: string | null; relato: string | null }[]>`
    select service_case_id as id, location as lugar, cause as causa, narrative as descripcion, insured_statement as relato from claim`
  const cambiosDeSiniestros = siniestros.flatMap((s) => {
    const lugar = formatear(s.lugar, properName)
    const causa = formatear(s.causa, sentenceCase)
    const descripcion = formatear(s.descripcion, sentenceCaseByLine)
    const relato = formatear(s.relato, sentenceCaseByLine)
    return lugar === s.lugar && causa === s.causa && descripcion === s.descripcion && relato === s.relato
      ? []
      : [{ id: s.id, lugar, causa, descripcion, relato }]
  })
  if (cambiosDeSiniestros.length > 0) {
    await sql`
      update claim c set location = z.lugar, cause = z.causa, narrative = z.descripcion, insured_statement = z.relato
      from jsonb_to_recordset(${sql.json(cambiosDeSiniestros)}) as z(id uuid, lugar text, causa text, descripcion text, relato text)
      where c.service_case_id = z.id`
  }
  await auditar(sql, usuario, 'claim.update', 'service_case', cambiosDeSiniestros.map((c) => c.id))

  // Interlocutores de gestiones y siniestros: el nombre.
  const interlocutores = await sql<{ id: string; nombre: string }[]>`select id, name as nombre from service_case_contact`
  const cambiosDeInterlocutores = interlocutores.flatMap((i) => {
    const nombre = formatear(i.nombre, properName) ?? i.nombre
    return nombre === i.nombre ? [] : [{ id: i.id, nombre }]
  })
  if (cambiosDeInterlocutores.length > 0) {
    await sql`
      update service_case_contact c set name = z.nombre
      from jsonb_to_recordset(${sql.json(cambiosDeInterlocutores)}) as z(id uuid, nombre text)
      where c.id = z.id`
  }
  await auditar(sql, usuario, 'service_case_contact.update', 'service_case_contact', cambiosDeInterlocutores.map((c) => c.id))

  return {
    personas: cambiosDePersonas.length,
    empresas: cambiosDeEmpresas.length,
    vehiculos: cambiosDeVehiculos.length,
    siniestros: cambiosDeSiniestros.length,
    interlocutores: cambiosDeInterlocutores.length,
    ejemplos: [...deEmpresas, ...deVehiculos],
  }
}
