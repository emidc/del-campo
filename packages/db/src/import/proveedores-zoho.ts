// Importa el módulo Proveedores de Zoho a los proveedores de Broker OS (0054).
//
// Casi todos los proveedores de Zoho son aseguradoras, que ya están en el catálogo: se
// reconocen por el ID del proveedor que guardó el catálogo o por el nombre, y sólo se les
// suman el teléfono y el correo. Los demás se crean como proveedores de categoría Otro, para
// que el equipo les ponga la suya. Cada uno queda vinculado a su «ID de registro»
// (`party_source_link` Proveedores): correrlo dos veces no duplica nada.
//
// Siempre carga: la prueba la hace quien llama, en una transacción que después revierte.

import { randomUUID } from 'node:crypto'

import { cleanContact } from '../contact-point.ts'
import { partyNameSql } from '../provider.ts'
import { upperName } from '../text-format.ts'
import { companiaCanonica } from '../valores-canonicos.ts'
import type { Ejecutor } from './db.ts'
import { clave, claveDeProveedor } from './siniestros-zoho.ts'

type Fila = Readonly<Record<string, string | undefined>>

export const CAMPOS_PROVEEDOR = {
  id: 'ID de registro',
  nombre: 'Nombre de Proveedor',
  telefono: 'Teléfono',
  correo: 'Correo electrónico',
} as const

export interface ResumenDeProveedores {
  readonly leidos: number
  /** Ya vinculados a su proveedor de Zoho por una corrida anterior. */
  readonly yaVinculados: number
  /** Aseguradoras del catálogo. */
  readonly companias: number
  /** Proveedores que ya estaban en Broker OS con el mismo nombre. */
  readonly existentes: number
  /** Los que se crean, como Otro. */
  readonly nuevos: readonly string[]
  readonly telefonosYCorreos: number
}

const texto = (f: Fila, campo: string): string | null => {
  const v = (f[campo] ?? '').trim()
  return v === '' ? null : v
}

export const importarProveedores = async (sql: Ejecutor, filas: readonly Fila[]): Promise<ResumenDeProveedores> => {
  const porAlias = new Map(
    (
      await sql<{ alias: string; party: string }[]>`
        select a.alias, i.organization_party_id::text as party
        from insurer_alias a join insurer i on i.id = a.insurer_id
        where a.source_system = 'Zoho:Proveedores.id'`
    ).map((r) => [r.alias, r.party]),
  )
  const aseguradoras = new Map<string, string>()
  for (const r of await sql<{ nombre: string; party: string }[]>`
    select canonical_name as nombre, organization_party_id::text as party from insurer
    union all
    select a.alias, i.organization_party_id::text from insurer_alias a join insurer i on i.id = a.insurer_id`) {
    for (const k of [clave(r.nombre), claveDeProveedor(r.nombre)]) if (k !== '' && !aseguradoras.has(k)) aseguradoras.set(k, r.party)
  }
  const vinculados = new Map(
    (
      await sql<{ id: string; party: string }[]>`
        select source_record_id as id, party_id::text as party from party_source_link
        where source_system = 'Zoho' and source_entity_type = 'Proveedores'`
    ).map((r) => [r.id, r.party]),
  )
  const proveedores = new Map<string, string>()
  for (const r of await sql<{ party: string; nombre: string }[]>`
    select p.id::text as party, ${partyNameSql(sql)} as nombre
    from party_role r
    join party p on p.id = r.party_id
    left join person_profile pp on pp.party_id = p.id
    left join organization_profile op on op.party_id = p.id
    where r.role = 'PROVEEDOR' and r.valid_to is null and p.status = 'ACTIVE'
    order by r.valid_from`) {
    const k = claveDeProveedor(r.nombre)
    if (k !== '' && !proveedores.has(k)) proveedores.set(k, r.party)
  }

  let leidos = 0
  let yaVinculados = 0
  let companias = 0
  let existentes = 0
  const nuevos: string[] = []
  const vistos = new Set<string>()
  const contactos: { party: string; canal: 'PHONE' | 'EMAIL'; valor: string; normalizado: string }[] = []
  for (const f of filas) {
    const id = texto(f, CAMPOS_PROVEEDOR.id)
    const nombre = texto(f, CAMPOS_PROVEEDOR.nombre)
    if (id === null || nombre === null || vistos.has(id)) continue
    vistos.add(id)
    leidos += 1
    let party = vinculados.get(id)
    if (party !== undefined) yaVinculados += 1
    else {
      const k = claveDeProveedor(nombre)
      party = porAlias.get(id) ?? aseguradoras.get(clave(companiaCanonica(nombre))) ?? (k === '' ? undefined : aseguradoras.get(k))
      if (party !== undefined) companias += 1
      else {
        party = k === '' ? undefined : proveedores.get(k)
        if (party !== undefined) existentes += 1
        else {
          party = randomUUID()
          const visible = upperName(nombre).slice(0, 160)
          await sql`insert into party (id, kind, display_name_cache) values (${party}, 'ORGANIZATION', ${visible})`
          await sql`insert into organization_profile (party_id, legal_name) values (${party}, ${visible})`
          await sql`insert into party_role (party_id, role, provider_category) values (${party}, 'PROVEEDOR', 'OTRO')`
          if (k !== '') proveedores.set(k, party)
          nuevos.push(visible)
        }
      }
      await sql`
        insert into party_source_link (source_system, source_entity_type, source_record_id, party_id)
        values ('Zoho', 'Proveedores', ${id}, ${party})
        on conflict do nothing`
    }
    for (const [canal, campo] of [['PHONE', CAMPOS_PROVEEDOR.telefono], ['EMAIL', CAMPOS_PROVEEDOR.correo]] as const) {
      const limpio = cleanContact(canal, texto(f, campo) ?? '')
      if (limpio !== null) contactos.push({ party, canal, valor: limpio.value, normalizado: limpio.normalized })
    }
  }
  let telefonosYCorreos = 0
  for (const c of contactos) {
    const filasNuevas = await sql`
      insert into contact_point (party_id, channel, value, normalized_value, source)
      select ${c.party}, ${c.canal}, ${c.valor}, ${c.normalizado}, 'Zoho'
      where not exists (
        select 1 from contact_point cp
        where cp.party_id = ${c.party} and cp.channel = ${c.canal} and cp.normalized_value = ${c.normalizado}
      )
      returning id`
    telefonosYCorreos += filasNuevas.length
  }
  return { leidos, yaVinculados, companias, existentes, nuevos: nuevos.sort(), telefonosYCorreos }
}
