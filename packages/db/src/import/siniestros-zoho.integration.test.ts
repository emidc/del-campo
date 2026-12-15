// Siniestros desde el módulo Siniestros de Zoho: encuentra cliente y póliza, deja cada uno en
// su etapa con los tildes de Zoho cumplidos, salta los que no tienen cliente y una segunda
// corrida no duplica nada. Datos sintéticos, en una transacción revertida.

import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import { getClaim, listClaims } from '../claim.ts'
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
      const insurer = uno(
        await tx<{ id: string }[]>`insert into insurer (organization_party_id, canonical_name) values (${await party()}, 'Compañía Sintética') returning id`,
      ).id
      const poliza = uno(await tx<{ id: string }[]>`insert into policy (insurer_id, policy_number) values (${insurer}, '12.345') returning id`).id
      await tx`
        insert into policy_version (policy_id, version_number, effective_from, holder_party_id, term_start_date, term_end_date, renewal_mode, status, source_event_type)
        values (${poliza}, 1, '2024-01-01', ${empresa}, '2024-01-01', '2025-01-01', 'MANUAL', 'ACTIVE', 'ISSUANCE')
      `
      const usuario = uno(
        await tx<{ id: string }[]>`insert into app_user (email, status, auth_provider, role) values ('emi@sintetico.test', 'ACTIVE', 'google', 'ADMINISTRADOR') returning id`,
      ).id
      const vinculos = new Map([['Cuentas:cta-1', empresa], ['Cuentas:cta-2', otra]])
      const filas = [
        // Cerrado, cliente por la Cuenta, póliza encontrada por compañía y número.
        base('z-1', {
          'Cuenta.id': 'cta-1', 'Número de Poliza': '12345', 'Número de siniestro': 'S-1', 'Liquidación realizada': 'true',
          'Monto liquidacion': '16900', 'Estudio Liquidador': 'Estudio Sintético', 'Email Liquidador': 'liq@sintetico.test',
        }),
        // Abierto en Seguimiento, sin vínculo: el cliente sale del tomador de la póliza.
        base('z-2', { Estado: 'Seguimiento', 'Número de Poliza': '12345', 'Informe a asegurado realizado': 'true', 'Tipo de evento': 'Cristales' }),
        // Abierto en Apertura, con una póliza que no está en Broker OS: queda el número.
        base('z-3', { Estado: 'Apertura', 'Cuenta.id': 'cta-1', 'Número de Poliza': '999', Compañía: 'Compañía Inexistente' }),
        // Sin cliente: no se importa.
        base('z-4', { 'Contacto.id': 'nadie' }),
        // Otro cliente con el número de la póliza de la empresa: no se enlaza. Estado, moneda y
        // monto que no se entienden quedan en el resumen.
        base('z-5', { Estado: 'Pendiente', 'Cuenta.id': 'cta-2', 'Número de Poliza': '12345', Moneda: 'EUR', 'Valor Estimado': '45.000,50' }),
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
        estadosDesconocidos: ['Pendiente'],
        monedasDesconocidas: ['EUR'],
        ilegibles: ['z-5: Valor Estimado'],
      })
      assert.equal((await tx`select 1 from claim where source_system = 'Zoho'`).length, 0)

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
      assert.deepEqual(
        (await tx<{ role: string; name: string; contact: string }[]>`select role, name, contact from service_case_contact where service_case_id = ${z1.id}`).map((r) => [r.role, r.name, r.contact]),
        [['LIQUIDADOR', 'Estudio Sintético', 'liq@sintetico.test']],
      )

      assert.deepEqual([z2.status, z2.stage, z2.partyId, z2.policyId, z2.eventType], ['EN_CURSO', 'DOCUMENTACION', empresa, poliza, 'CRISTALES'])
      assert.deepEqual([z3.stage, z3.policyId, z3.policyNumber, z3.insurerId], ['DENUNCIA', null, '999', null])
      assert.deepEqual([z5.status, z5.stage, z5.partyId, z5.policyId, z5.policyNumber, z5.currency], ['EN_CURSO', 'DENUNCIA', otra, null, '12345', 'ARS'])
      assert.deepEqual((await listClaims(tx)).claims.map((c) => c.id).sort(), [z2.id, z3.id, z5.id].sort())

      await tx`reset role`
      const otraVez = await importarSiniestros(tx, filas, vinculos, usuario)
      assert.deepEqual([otraVez.yaImportados, otraVez.aImportar], [4, 0])
      assert.equal((await tx`select 1 from claim where source_system = 'Zoho'`).length, 4)
    })
  })
})
