// Siniestros desde el módulo Siniestros de Zoho: encuentra cliente y póliza, deja cada uno en
// su etapa con los tildes de Zoho cumplidos, suma sus interlocutores y sus notas, salta los
// que no tienen cliente y una segunda corrida no duplica nada. Datos sintéticos, en una
// transacción revertida.

import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import { getClaim, listClaims } from '../claim.ts'
import { importarNotasDeSiniestros } from './notas-siniestros-zoho.ts'
import { importarProveedores } from './proveedores-zoho.ts'
import { importarSiniestros } from './siniestros-zoho.ts'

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

const uno = <T>(filas: readonly T[]): T => {
  const [f] = filas
  if (f === undefined) throw new Error('se esperaba una fila')
  return f
}

const base = (id: string, extra: Record<string, string>): Record<string, string> => ({
  'ID de registro': id,
  Estado: 'Cierre',
  'Hora de creación': '2024-03-01 10:00:00',
  'Hora de modificación': '2024-05-02 11:30:00',
  'Fecha y hora': '2024-02-28 18:45:00',
  'Tipo de evento': 'Choque',
  Compañía: 'Compañía Sintética',
  Moneda: 'ARS',
  ...extra,
})

describe('siniestros de Zoho', () => {
  it('importa con cliente, póliza, etapa y tildes; salta los sin cliente y no duplica', async () => {
    await descartable(async (tx) => {
      const party = async (): Promise<string> => uno(await tx<{ id: string }[]>`insert into party (kind) values ('ORGANIZATION') returning id`).id
      const empresa = await party()
      await tx`insert into organization_profile (party_id, legal_name) values (${empresa}, 'Empresa Sintética SA')`
      const otra = await party()
      const companiaParty = await party()
      const insurer = uno(
        await tx<{ id: string }[]>`insert into insurer (organization_party_id, canonical_name) values (${companiaParty}, 'Compañía Sintética') returning id`,
      ).id
      // El catálogo de aseguradoras guarda el ID del proveedor de Zoho que es cada compañía.
      await tx`insert into insurer_alias (insurer_id, alias, source_system) values (${insurer}, 'prov-1', 'Zoho:Proveedores.id')`
      const juan = uno(await tx<{ id: string }[]>`insert into party (kind) values ('PERSON') returning id`).id
      await tx`insert into person_profile (party_id, first_name, last_name) values (${juan}, 'Juan', 'Sintético')`
      const poliza = uno(await tx<{ id: string }[]>`insert into policy (insurer_id, policy_number) values (${insurer}, '12.345') returning id`).id
      await tx`
        insert into policy_version (policy_id, version_number, effective_from, holder_party_id, term_start_date, term_end_date, renewal_mode, status, source_event_type)
        values (${poliza}, 1, '2024-01-01', ${empresa}, '2024-01-01', '2025-01-01', 'MANUAL', 'ACTIVE', 'ISSUANCE')
      `
      const usuario = uno(
        await tx<{ id: string }[]>`insert into app_user (email, status, auth_provider, role) values ('emi@sintetico.test', 'ACTIVE', 'google', 'ADMINISTRADOR') returning id`,
      ).id
      const vinculos = new Map([['Cuentas:cta-1', empresa], ['Cuentas:cta-2', otra], ['Contactos:con-1', juan]])
      const filas = [
        // Cerrado, cliente por la Cuenta, póliza encontrada por compañía y número.
        // La compañía, por el ID del proveedor de Zoho aunque el nombre no coincida. El contacto
        // está en la base; el liquidador, no: se crea como proveedor.
        base('z-1', {
          'Cuenta.id': 'cta-1', 'Número de Poliza': '12345', 'Número de siniestro': 'S-1', 'Liquidación realizada': 'true',
          'Monto liquidacion': '16900', 'Estudio Liquidador': 'Estudio Sintético', 'Email Liquidador': 'liq@sintetico.test',
          Compañía: 'COMPAÑIA SINTETICA S.A.', 'Compañía.id': 'prov-1', 'Contacto.id': 'con-1', Contacto: 'Juan Sintético',
          'Correo electrónico': 'Juan@Sintetico.test', 'Gestor del siniestro': 'Gestora Sintética', Riesgo: 'Flota automotor',
        }),
        // Abierto en Seguimiento, sin vínculo: el cliente sale del tomador de la póliza.
        // El liquidador es la compañía misma. Denunció alguien que no es el contacto.
        base('z-2', {
          Estado: 'Seguimiento', 'Número de Poliza': '12345', 'Informe a asegurado realizado': 'true', 'Tipo de evento': 'Cristales',
          'Estudio Liquidador': 'COMPAÑÍA SINTÉTICA', 'Nombre y apellido': 'Pedro Denunciante', 'Correo electrónico': 'pedro@sintetico.test',
        }),
        // Abierto en Apertura, con una póliza que no está en Broker OS: queda el número.
        base('z-3', {
          Estado: 'Apertura', 'Cuenta.id': 'cta-1', 'Número de Poliza': '999', Compañía: 'Compañía Inexistente',
          'Estudio Liquidador': 'estudio sintetico s.a.',
        }),
        // Sin cliente: no se importa.
        base('z-4', { 'Contacto.id': 'nadie' }),
        // Otro cliente con el número de la póliza de la empresa: no se enlaza. Estado, moneda y
        // monto que no se entienden quedan en el resumen.
        // Un liquidador que aparece una sola vez queda como texto.
        base('z-5', {
          Estado: 'Pendiente', 'Cuenta.id': 'cta-2', 'Número de Poliza': '12345', Moneda: 'EUR', 'Valor Estimado': '45.000,50',
          'Estudio Liquidador': 'Perito Suelto',
        }),
      ]

      // La prueba carga en una transacción que se revierte: no queda nada.
      let prueba: Awaited<ReturnType<typeof importarSiniestros>> | undefined
      try {
        await tx.savepoint(async (sp) => {
          prueba = await importarSiniestros(sp, filas, vinculos, usuario)
          throw new Rollback()
        })
      } catch (error) {
        if (!(error instanceof Rollback)) throw error
      }
      assert.deepEqual(prueba, {
        leidos: 5,
        yaImportados: 0,
        aImportar: 4,
        cerrados: 1,
        abiertosPorEtapa: { DOCUMENTACION: 1, DENUNCIA: 2 },
        clientePorVinculo: 3,
        clientePorPoliza: 1,
        sinCliente: 1,
        conPoliza: 2,
        polizaSinEncontrar: 1,
        polizaDeOtroCliente: 1,
        companiasSinEncontrar: ['Compañía Inexistente'],
        sinClienteIds: ['z-4'],
        liquidadoresNuevos: ['Estudio Sintético'],
        liquidadoresComoTexto: 1,
        estadosDesconocidos: ['Pendiente'],
        monedasDesconocidas: ['EUR'],
        ilegibles: ['z-5: Valor Estimado'],
      })
      assert.equal((await tx`select 1 from claim where source_system = 'Zoho'`).length, 0)
      assert.equal((await tx`select 1 from party_role where role = 'PROVEEDOR' and provider_category = 'LIQUIDADOR'`).length, 0)

      await importarSiniestros(tx, filas, vinculos, usuario)
      const cargados = await tx<{ id: string; zoho: string }[]>`
        select service_case_id::text as id, source_record_id as zoho from claim where source_system = 'Zoho' order by source_record_id`
      assert.deepEqual(cargados.map((c) => c.zoho), ['z-1', 'z-2', 'z-3', 'z-5'])

      // Se leen como cualquier siniestro (con el rol de la app: el admin ve todo).
      await tx`select set_config('authz.usuario_id', ${usuario}, true)`
      await tx`set local role broker_app`
      const [z1, z2, z3, z5] = await Promise.all(cargados.map((c) => getClaim(tx, c.id)))
      assert.ok(z1 && z2 && z3 && z5)
      assert.deepEqual(
        [z1.status, z1.stage, z1.partyId, z1.policyId, z1.claimNumber, z1.settledAmount, z1.imported, z1.title],
        ['CERRADA', 'CIERRE', empresa, poliza, 'S-1', '16900.00', true, 'Choque · 28/02/2024'],
      )
      assert.equal(z1.closedAt?.slice(0, 10), '2024-05-02')
      assert.deepEqual(
        z1.case.requirements.filter((r) => r.doneAt !== null).map((r) => r.name),
        ['Denuncia presentada a la compañía', 'Liquidación o rechazo de la compañía'],
      )
      assert.deepEqual(z1.case.events.map((e) => e.kind), ['ALTA', 'CIERRE'])
      assert.equal(z1.case.events[0]?.createdAt.slice(0, 10), '2024-03-01')
      assert.equal(z1.risk, 'Flota automotor')
      assert.equal(z1.insurerId, insurer)
      const liquidador = uno(
        await tx<{ id: string }[]>`select party_id::text as id from party_role where role = 'PROVEEDOR' and provider_category = 'LIQUIDADOR'`,
      ).id
      const interlocutores = async (id: string) =>
        (
          await tx<{ role: string; name: string; party_id: string | null; contact: string | null }[]>`
            select role, name, party_id::text, contact from service_case_contact where service_case_id = ${id} order by created_at`
        ).map((r) => [r.role, r.name, r.party_id, r.contact])
      assert.deepEqual(await interlocutores(z1.id), [
        ['CLIENTE', 'Juan Sintético', juan, 'juan@sintetico.test'],
        ['GESTOR', 'Gestora Sintética', null, null],
        ['LIQUIDADOR', 'Estudio Sintético', liquidador, 'liq@sintetico.test'],
      ])
      assert.deepEqual(await interlocutores(z2.id), [
        ['CLIENTE', 'Pedro Denunciante', null, 'pedro@sintetico.test'],
        ['LIQUIDADOR', 'Compañía Sintética', companiaParty, null],
      ])
      assert.ok(!z1.case.events.some((e) => e.body?.includes('Gestor')))

      assert.deepEqual([z2.status, z2.stage, z2.partyId, z2.policyId, z2.eventType], ['EN_CURSO', 'DOCUMENTACION', empresa, poliza, 'CRISTALES'])
      assert.deepEqual([z3.stage, z3.policyId, z3.policyNumber, z3.insurerId], ['DENUNCIA', null, '999', null])
      assert.deepEqual([z5.status, z5.stage, z5.partyId, z5.policyId, z5.policyNumber, z5.currency], ['EN_CURSO', 'DENUNCIA', otra, null, '12345', 'ARS'])
      assert.deepEqual(await interlocutores(z3.id), [['LIQUIDADOR', 'Estudio Sintético', liquidador, null]])
      assert.deepEqual(await interlocutores(z5.id), [['LIQUIDADOR', 'Perito Suelto', null, null]])
      assert.deepEqual((await listClaims(tx)).claims.map((c) => c.id).sort(), [z2.id, z3.id, z5.id].sort())

      await tx`reset role`
      const otraVez = await importarSiniestros(tx, filas, vinculos, usuario)
      assert.deepEqual([otraVez.yaImportados, otraVez.aImportar, otraVez.liquidadoresNuevos], [4, 0, []])
      assert.equal((await tx`select 1 from claim where source_system = 'Zoho'`).length, 4)

      // Las notas de Zoho entran como notas de su siniestro, con su fecha, una sola vez.
      const notas = [
        { 'ID de registro': 'n-1', 'ID principal.id': 'z-1', 'Título de la nota': 'Llamado', 'Contenido de la nota': 'Habló con el <b>liquidador</b>.<br>Pide fotos.', 'Creado por': 'Ana Sintética', 'Hora de creación': '2024-03-05 09:15:00' },
        { 'ID de registro': 'n-2', 'ID principal.id': 'z-1', 'Título de la nota': '', 'Contenido de la nota': 'Mandó las fotos.', 'Creado por': 'Ana Sintética', 'Hora de creación': '2024-03-06 10:00:00' },
        { 'ID de registro': 'n-3', 'ID principal.id': 'z-4', 'Título de la nota': '', 'Contenido de la nota': 'Sin siniestro en Broker OS.', 'Creado por': 'Ana Sintética', 'Hora de creación': '2024-03-06 10:00:00' },
        { 'ID de registro': 'n-4', 'ID principal.id': 'z-2', 'Título de la nota': '', 'Contenido de la nota': ' ', 'Creado por': 'Ana Sintética', 'Hora de creación': '2024-03-06 10:00:00' },
      ]
      assert.deepEqual(await importarNotasDeSiniestros(tx, notas, usuario), { leidas: 4, yaImportadas: 0, aImportar: 2, sinSiniestro: 1, vacias: 1 })
      assert.deepEqual(await importarNotasDeSiniestros(tx, notas, usuario), { leidas: 4, yaImportadas: 2, aImportar: 0, sinSiniestro: 1, vacias: 1 })
      await tx`select set_config('authz.usuario_id', ${usuario}, true)`
      await tx`set local role broker_app`
      const conNotas = await getClaim(tx, z1.id)
      assert.deepEqual(
        conNotas?.case.events.filter((e) => e.kind === 'NOTA').map((e) => [e.createdAt.slice(0, 10), e.body]),
        [
          ['2024-03-05', 'En Zoho, Ana Sintética:\nLlamado\nHabló con el liquidador.\nPide fotos.'],
          ['2024-03-06', 'En Zoho, Ana Sintética:\nMandó las fotos.'],
        ],
      )
    })
  })

  it('los proveedores de Zoho: las aseguradoras y los proveedores que ya están se completan; el resto no se crea', async () => {
    await descartable(async (tx) => {
      const party = async (): Promise<string> => uno(await tx<{ id: string }[]>`insert into party (kind) values ('ORGANIZATION') returning id`).id
      const porId = await party()
      const porNombre = await party()
      const insurer = uno(
        await tx<{ id: string }[]>`insert into insurer (organization_party_id, canonical_name) values (${porId}, 'Compañía Sintética') returning id`,
      ).id
      await tx`insert into insurer_alias (insurer_id, alias, source_system) values (${insurer}, 'prov-1', 'Zoho:Proveedores.id')`
      await tx`insert into insurer (organization_party_id, canonical_name) values (${porNombre}, 'Otra Aseguradora')`
      const taller = await party()
      await tx`insert into organization_profile (party_id, legal_name) values (${taller}, 'TALLER SINTÉTICO SRL')`
      await tx`insert into party_role (party_id, role, provider_category) values (${taller}, 'PROVEEDOR', 'TALLER')`
      const filas = [
        { 'ID de registro': 'prov-1', 'Nombre de Proveedor': 'COMPAÑIA SINTETICA SA', 'Correo electrónico': 'siniestros@sintetico.test' },
        { 'ID de registro': 'prov-2', 'Nombre de Proveedor': 'otra aseguradora', Teléfono: '261 555 0101' },
        { 'ID de registro': 'prov-3', 'Nombre de Proveedor': 'Gestoría Sintética', 'Correo electrónico': 'gestoria@sintetico.test' },
        { 'ID de registro': 'prov-4', 'Nombre de Proveedor': 'Taller Sintético', 'Correo electrónico': 'no es un correo' },
      ]
      assert.deepEqual(await importarProveedores(tx, filas), {
        leidos: 4, yaVinculados: 0, companias: 2, existentes: 1, sinCrear: ['Gestoría Sintética'], telefonosYCorreos: 2,
      })
      assert.deepEqual(await importarProveedores(tx, filas), {
        leidos: 4, yaVinculados: 3, companias: 0, existentes: 0, sinCrear: ['Gestoría Sintética'], telefonosYCorreos: 0,
      })
      const roles = await tx<{ nombre: string | null; categoria: string; contactos: string[] }[]>`
        select coalesce(op.legal_name, i.canonical_name) as nombre, r.provider_category as categoria,
          coalesce((select array_agg(cp.value order by cp.value) from contact_point cp where cp.party_id = r.party_id), '{}') as contactos
        from party_role r
        left join organization_profile op on op.party_id = r.party_id
        left join insurer i on i.organization_party_id = r.party_id
        where r.role = 'PROVEEDOR'
        order by 1`
      assert.deepEqual(roles.map((r) => [r.nombre, r.categoria, r.contactos]), [
        ['Compañía Sintética', 'COMPANIA', ['siniestros@sintetico.test']],
        ['Otra Aseguradora', 'COMPANIA', ['261 555 0101']],
        ['TALLER SINTÉTICO SRL', 'TALLER', []],
      ])
    })
  })
})
