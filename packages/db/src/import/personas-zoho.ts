// Completa CUIT/CUIL y fecha de nacimiento de las personas ya cargadas con lo que trae el
// módulo Contactos de Zoho. Sólo llena lo vacío: lo que el equipo ya cargó en Broker OS no
// se pisa. Correrlo dos veces no cambia nada.
//
// La persona se encuentra por el vínculo con Zoho («Contactos:<ID de registro>» en
// `party_source_link`, que puede venir de otra base) y, si no hay vínculo, por un DNI que
// coincide con una sola persona.

import type { Ejecutor } from './db.ts'
import { CAMPOS_CONTACTO } from './zoho-fields.ts'

type Fila = Readonly<Record<string, string | undefined>>

const digitos = (texto: string | undefined): string => (texto ?? '').replace(/\D/g, '')

/** CUIT o CUIL de Zoho: 11 dígitos, o `null`. */
export const cuilDeZoho = (texto: string | undefined): string | null => {
  const d = digitos(texto)
  return d.length === 11 ? d : null
}

/** Fecha de nacimiento de Zoho (AAAA-MM-DD o DD/MM/AAAA) como AAAA-MM-DD, entre 1900 y hoy; si no, `null`. */
export const nacimientoDeZoho = (texto: string | undefined, hoy: string): string | null => {
  const t = (texto ?? '').trim()
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(t)
  const local = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t)
  const [a, m, d] = iso !== null ? [iso[1], iso[2], iso[3]] : local !== null ? [local[3], local[2], local[1]] : []
  if (a === undefined || m === undefined || d === undefined) return null
  const valor = `${a}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
  const fecha = new Date(`${valor}T00:00:00Z`)
  if (Number.isNaN(fecha.getTime()) || !fecha.toISOString().startsWith(valor)) return null
  return valor >= '1900-01-01' && valor <= hoy ? valor : null
}

export interface ConteoDeCampo {
  /** Personas encontradas que lo tienen en Zoho. */
  readonly enZoho: number
  /** Vacías en Broker OS: se completan. */
  readonly aCompletar: number
  /** Ya tenían otro valor en Broker OS: se deja el de Broker OS. */
  readonly distintas: number
}

export interface ResumenDePersonas {
  readonly leidas: number
  readonly conDatos: number
  readonly porVinculo: number
  readonly porDni: number
  readonly sinPersona: number
  readonly cuil: ConteoDeCampo
  readonly nacimiento: ConteoDeCampo
}

interface Pedido {
  readonly cuil: string | null
  readonly nacimiento: string | null
}

export const completarPersonas = async (
  sql: Ejecutor,
  contactos: readonly Fila[],
  vinculos: ReadonlyMap<string, string>,
  hoy: string,
  aplicar: boolean,
): Promise<ResumenDePersonas> => {
  const porDni = new Map<string, string[]>()
  for (const r of await sql<{ id: string; dni: string | null }[]>`
    select p.id::text as id, pp.dni from party p join person_profile pp on pp.party_id = p.id
    where p.status = 'ACTIVE' and pp.dni is not null`) {
    const d = digitos(r.dni ?? '').replace(/^0+/, '')
    if (d !== '') porDni.set(d, [...(porDni.get(d) ?? []), r.id])
  }

  const pedidos = new Map<string, Pedido>()
  let conDatos = 0
  let porVinculo = 0
  let encontradasPorDni = 0
  let sinPersona = 0
  for (const fila of contactos) {
    const cuil = cuilDeZoho(fila[CAMPOS_CONTACTO.cuil])
    const nacimiento = nacimientoDeZoho(fila[CAMPOS_CONTACTO.fechaDeNacimiento], hoy)
    if (cuil === null && nacimiento === null) continue
    conDatos += 1
    let party = vinculos.get(`Contactos:${fila[CAMPOS_CONTACTO.idDeRegistro]?.trim() ?? ''}`)
    if (party !== undefined) porVinculo += 1
    else {
      const candidatas = porDni.get(digitos(fila[CAMPOS_CONTACTO.dni]).replace(/^0+/, '')) ?? []
      if (candidatas.length === 1) {
        party = candidatas[0]
        encontradasPorDni += 1
      }
    }
    if (party === undefined) {
      sinPersona += 1
      continue
    }
    const previo = pedidos.get(party)
    pedidos.set(party, { cuil: previo?.cuil ?? cuil, nacimiento: previo?.nacimiento ?? nacimiento })
  }

  // Sólo personas activas de la base de destino.
  const actuales = await sql<{ id: string; cuil: string | null; nacimiento: string | null }[]>`
    select p.id::text as id, pp.cuil, to_char(pp.birth_date, 'YYYY-MM-DD') as nacimiento
    from party p join person_profile pp on pp.party_id = p.id
    where p.status = 'ACTIVE' and p.id = any(${[...pedidos.keys()]}::uuid[])`
  sinPersona += pedidos.size - actuales.length

  const cuil = { enZoho: 0, aCompletar: 0, distintas: 0 }
  const nacimiento = { enZoho: 0, aCompletar: 0, distintas: 0 }
  const cambios: { id: string; cuil: string | null; nacimiento: string | null }[] = []
  for (const actual of actuales) {
    const pedido = pedidos.get(actual.id)
    if (pedido === undefined) continue
    let nuevoCuil: string | null = null
    let nuevoNacimiento: string | null = null
    if (pedido.cuil !== null) {
      cuil.enZoho += 1
      if ((actual.cuil ?? '').trim() === '') {
        cuil.aCompletar += 1
        nuevoCuil = pedido.cuil
      } else if (digitos(actual.cuil ?? '') !== pedido.cuil) cuil.distintas += 1
    }
    if (pedido.nacimiento !== null) {
      nacimiento.enZoho += 1
      if (actual.nacimiento === null) {
        nacimiento.aCompletar += 1
        nuevoNacimiento = pedido.nacimiento
      } else if (actual.nacimiento !== pedido.nacimiento) nacimiento.distintas += 1
    }
    if (nuevoCuil !== null || nuevoNacimiento !== null) cambios.push({ id: actual.id, cuil: nuevoCuil, nacimiento: nuevoNacimiento })
  }

  if (aplicar && cambios.length > 0) {
    await sql`
      update person_profile pp set
        cuil = coalesce(z.cuil, pp.cuil),
        birth_date = coalesce(z.nacimiento::date, pp.birth_date)
      from jsonb_to_recordset(${sql.json(cambios)}) as z(id uuid, cuil text, nacimiento text)
      where pp.party_id = z.id`
  }

  return { leidas: contactos.length, conDatos, porVinculo, porDni: encontradasPorDni, sinPersona, cuil, nacimiento }
}
