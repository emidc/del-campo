// Completa la dirección de los clientes ya cargados con la que trae Zoho: la «para
// correspondencia» de cada contacto y la «de facturación» de cada cuenta. Estado es la
// provincia y Ciudad, el distrito; el país no se guarda. Sólo llena a quien no tiene
// ninguna dirección: lo que el equipo ya cargó en Broker OS no se pisa. Correrlo dos veces
// no cambia nada.
//
// El cliente se encuentra por el vínculo con Zoho («Contactos:<ID>» o «Cuentas:<ID>» en
// `party_source_link`, que puede venir de otra base).

import type { Address } from '../address.ts'
import { cleanAddress } from '../address.ts'
import type { Ejecutor } from './db.ts'
import { CAMPOS_CONTACTO, CAMPOS_CUENTA } from './zoho-fields.ts'

type Fila = Readonly<Record<string, string | undefined>>

const COLUMNAS = {
  Contactos: CAMPOS_CONTACTO,
  Cuentas: CAMPOS_CUENTA,
} as const

/** La dirección de una fila de Zoho, limpia; `null` si no trae nada o no sirve. */
export const direccionDeZoho = (modulo: keyof typeof COLUMNAS, fila: Fila): Address | null => {
  const c = COLUMNAS[modulo]
  const limpia = cleanAddress({
    address: fila[c.domicilio] ?? '',
    locality: fila[c.ciudad] ?? '',
    province: fila[c.estado] ?? '',
    postalCode: fila[c.codigoPostal] ?? '',
  })
  if ('error' in limpia) return null
  return limpia.address === null && limpia.locality === null && limpia.province === null && limpia.postalCode === null ? null : limpia
}

export interface ResumenDeDirecciones {
  readonly leidas: number
  /** Filas de Zoho con alguna dirección. */
  readonly conDireccion: number
  /** Con dirección pero sin cliente en la base de destino. */
  readonly sinCliente: number
  /** Clientes que ya tenían dirección en Broker OS: no se tocan. */
  readonly yaTenian: number
  /** Clientes a los que se les carga la dirección. */
  readonly aCompletar: number
}

export const completarDirecciones = async (
  sql: Ejecutor,
  contactos: readonly Fila[],
  cuentas: readonly Fila[],
  vinculos: ReadonlyMap<string, string>,
  aplicar: boolean,
): Promise<ResumenDeDirecciones> => {
  const pedidas = new Map<string, Address>()
  let leidas = 0
  let conDireccion = 0
  let sinCliente = 0
  for (const [modulo, filas] of [
    ['Contactos', contactos],
    ['Cuentas', cuentas],
  ] as const) {
    for (const fila of filas) {
      leidas += 1
      const direccion = direccionDeZoho(modulo, fila)
      if (direccion === null) continue
      conDireccion += 1
      const party = vinculos.get(`${modulo}:${fila[COLUMNAS[modulo].idDeRegistro]?.trim() ?? ''}`)
      if (party === undefined) sinCliente += 1
      else if (!pedidas.has(party)) pedidas.set(party, direccion)
    }
  }

  // Sólo clientes activos de la base de destino.
  const actuales = await sql<{ id: string; tiene: boolean }[]>`
    select id::text as id,
      (address is not null or locality is not null or province is not null or postal_code is not null) as tiene
    from party where status = 'ACTIVE' and id = any(${[...pedidas.keys()]}::uuid[])`
  sinCliente += pedidas.size - actuales.length
  const cambios = actuales
    .filter((a) => !a.tiene)
    .flatMap((a) => {
      const d = pedidas.get(a.id)
      return d === undefined ? [] : [{ id: a.id, address: d.address, locality: d.locality, province: d.province, postal_code: d.postalCode }]
    })

  if (aplicar && cambios.length > 0) {
    await sql`
      update party p set address = z.address, locality = z.locality, province = z.province, postal_code = z.postal_code
      from jsonb_to_recordset(${sql.json(cambios)}) as z(id uuid, address text, locality text, province text, postal_code text)
      where p.id = z.id and p.address is null and p.locality is null and p.province is null and p.postal_code is null`
  }

  return { leidas, conDireccion, sinCliente, yaTenian: actuales.length - cambios.length, aCompletar: cambios.length }
}
