// Agregar lo nuevo de un export de Zoho a una base en uso: reconoce clientes por CUIT,
// no duplica pólizas que el equipo ya cargó, vincula renovaciones y una segunda corrida no
// carga nada. Datos sintéticos, en una transacción revertida. Requiere DATABASE_URL.

import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import { cargarNuevos } from './nuevos-zoho.ts'
import type { LoteZoho } from './nuevos-zoho.ts'

const databaseUrl = process.env.DATABASE_URL
if (databaseUrl === undefined || databaseUrl === '') throw new Error('DATABASE_URL no está configurada.')
const sql = postgres(databaseUrl, { max: 1, prepare: false, onnotice: () => undefined })
after(async () => {
  await sql.end()
})

class Rollback extends Error {}
const descartable = async (accion: (tx: postgres.TransactionSql) => Promise<void>): Promise<void> => {
  try {
    await sql.begin(async (tx) => {
      await accion(tx)
      throw new Rollback()
    })
  } catch (error) {
    if (!(error instanceof Rollback)) throw error
  }
}

const cuenta = (id: string, nombre: string, cuit: string) => ({
  'ID de registro': id, 'Nombre de Cuenta': nombre, CUIT: cuit, Teléfono: '', 'Drive URL': '',
})
const poliza = (id: string, numero: string, cuentaId: string, renovadaDe = '') => ({
  'ID de registro': id, 'Número de póliza': numero, 'Contacto.id': '', 'Cuenta.id': cuentaId,
  'Vigencia Inicio': '2026-10-01', 'Vigencia Fin': '2027-10-01', 'Compañía.id': 'prov-sint', Compañía: 'Sintética',
  Estado: 'VIGENTE', Riesgo: 'Integral de comercio', 'Renovada de póliza n°': renovadaDe, 'Tipo de renovación': 'Automática',
  Prima: '1000', Moneda: 'ARS',
})
const endoso = (id: string, polizaId: string) => ({
  'ID de registro': id, 'Número de endoso': '1', 'Pertenece a póliza N°.id': polizaId,
  'Inicio vigencia': '2026-11-01', 'Fin vigencia': '2027-10-01', 'Tipo Endoso': 'Aumento de suma',
})

describe('nuevos de Zoho', () => {
  it('agrega lo nuevo sin duplicar clientes ni pólizas, y una segunda corrida no carga nada', async () => {
    await descartable(async (tx) => {
      const [{ id: org } = { id: '' }] = await tx<{ id: string }[]>`insert into party (kind) values ('ORGANIZATION') returning id`
      const [{ id: aseg } = { id: '' }] = await tx<{ id: string }[]>`insert into insurer (organization_party_id, canonical_name) values (${org}, 'Sintética') returning id`
      await tx`insert into insurer_alias (insurer_id, alias, source_system) values (${aseg}, 'prov-sint', 'Zoho:Proveedores.id')`

      // Un prospecto que el equipo cargó a mano, con CUIT, y su póliza anterior.
      const [{ id: prospecto } = { id: '' }] = await tx<{ id: string }[]>`insert into party (kind, display_name_cache) values ('ORGANIZATION', 'ACME') returning id`
      await tx`insert into organization_profile (party_id, legal_name, cuit) values (${prospecto}, 'ACME', '30-99999999-7')`
      await tx`insert into party_role (party_id, role) values (${prospecto}, 'PROSPECT')`
      const [{ id: vieja } = { id: '' }] = await tx<{ id: string }[]>`insert into policy (insurer_id, policy_number) values (${aseg}, 'SINT-100') returning id`
      await tx`
        insert into policy_version (policy_id, version_number, effective_from, holder_party_id, term_start_date, term_end_date, renewal_mode, status, source_event_type, source_event_id)
        values (${vieja}, 1, '2025-10-01', ${prospecto}, '2025-10-01', '2026-10-01', 'MANUAL', 'ACTIVE', 'Polizas', 'zoho-sint-vieja')`
      // Una póliza que el equipo ya cargó en Broker OS con el mismo número que trae Zoho.
      const [{ id: cargada } = { id: '' }] = await tx<{ id: string }[]>`insert into policy (insurer_id, policy_number) values (${aseg}, 'SINT-300') returning id`
      await tx`insert into policy (insurer_id, policy_number) values (${aseg}, '60123456')`

      const lote: LoteZoho = {
        cuentas: [cuenta('c-acme', 'acme', '30999999997'), cuenta('c-nueva', 'nueva sa', '30-88888888-1')],
        contactos: [],
        polizas: [poliza('p-renueva', 'SINT-101', 'c-acme', 'SINT-100'), poliza('p-nueva', 'SINT-200', 'c-nueva'), poliza('p-ya', 'SINT-300', 'c-nueva'), poliza('p-otra', 'SINT-400', 'c-nadie'), poliza('p-ceros', '0060.123.456', 'c-nueva')],
        endosos: [endoso('e-1', 'p-nueva'), endoso('e-2', 'p-ya'), endoso('e-3', 'p-de-otro-lado')],
        automotores: [],
      }

      const r = await cargarNuevos(tx, lote, new Map())
      assert.equal(r.clientes.reconocidosPorIdentificador, 1)
      assert.equal(r.clientes.prospectosConvertidos, 1)
      assert.deepEqual(r.clientes.nuevos, { empresas: 1, personas: 0 })
      assert.equal(r.polizas.nuevas, 2)
      assert.equal(r.polizas.yaCargadasEnBrokerOs, 2, 'una de las dos viene escrita con ceros y puntos')
      assert.equal(r.polizas.renovacionesVinculadas, 1)
      assert.equal(r.polizas.anterioresMarcadasRenovadas, 1)
      assert.deepEqual(r.endosos, { leidos: 3, nuevos: 2, yaEstaban: 0, sinPoliza: 1 })
      assert.deepEqual(r.revisar, [
        { modulo: 'Polizas', zohoId: 'p-otra', motivo: 'poliza_sin_tomador' },
      ])

      const [renueva] = await tx<{ renewed_from_policy_id: string; holder_party_id: string }[]>`
        select p.renewed_from_policy_id, pv.holder_party_id from policy p join policy_version pv on pv.policy_id = p.id
        where p.policy_number = 'SINT-101'`
      assert.deepEqual(renueva, { renewed_from_policy_id: vieja, holder_party_id: prospecto })
      const [anterior] = await tx<{ status: string }[]>`select status from policy_version where policy_id = ${vieja}`
      assert.equal(anterior?.status, 'RENEWED')
      const [rol] = await tx<{ abierto: boolean }[]>`select valid_to is null as abierto from party_role where party_id = ${prospecto}`
      assert.equal(rol?.abierto, false)
      const [nueva] = await tx<{ display_name_cache: string; cuit: string }[]>`
        select p.display_name_cache, op.cuit from party_source_link l join party p on p.id = l.party_id
        join organization_profile op on op.party_id = p.id where l.source_record_id = 'c-nueva'`
      assert.deepEqual(nueva, { display_name_cache: 'Nueva SA', cuit: '30-88888888-1' })
      const [delEquipo] = await tx<{ n: number }[]>`select count(*)::int as n from endorsement where policy_id = ${cargada}`
      assert.equal(delEquipo?.n, 1, 'el endoso de Zoho se agrega a la póliza que el equipo ya tenía')

      const otra = await cargarNuevos(tx, lote, new Map())
      assert.equal(otra.clientes.yaEstaban, 2)
      assert.deepEqual(otra.clientes.nuevos, { empresas: 0, personas: 0 })
      assert.equal(otra.polizas.nuevas, 0)
      assert.equal(otra.polizas.yaEstaban, 2)
      assert.equal(otra.endosos.nuevos, 0)
    })
  })
})
