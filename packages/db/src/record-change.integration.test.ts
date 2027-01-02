// El registro de cambios (0085): qué anota cada tabla, qué no, y quién lo lee. Contra Postgres
// real, con datos sintéticos y cada caso revertido. El orden entre transacciones que se confirman
// de verdad se prueba en packages/api/src/mcp/herramientas-cambios.integration.test.ts.

import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import { marcarImportacion } from './import/marcar-importacion.ts'
import { setTaskWeekly } from './task.ts'

const databaseUrl = process.env.DATABASE_URL
if (databaseUrl === undefined || databaseUrl === '') {
  throw new Error('DATABASE_URL no está configurada: el registro de cambios requiere PostgreSQL real.')
}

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

type Tx = postgres.TransactionSql

const id = async (consulta: postgres.PendingQuery<{ id: string }[]>): Promise<string> => {
  const [fila] = await consulta
  if (fila === undefined) throw new Error('se esperaba una fila')
  return fila.id
}

/** Lo que anota `accion`, sin repetir, como «tipo nombre aspecto OPERACION». */
const anota = async (tx: Tx, nombres: Readonly<Record<string, string>>, accion: () => Promise<unknown>): Promise<string[]> => {
  const [antes] = await tx<{ id: string }[]>`select coalesce(max(id), 0)::text as id from record_change`
  await accion()
  const filas = await tx<{ tipo: string; ficha: string; aspecto: string; operacion: string }[]>`
    select record_type as tipo, record_id as ficha, aspect as aspecto, operation as operacion
    from record_change where id > ${antes?.id ?? '0'} order by id`
  const nombre = (ficha: string): string => Object.entries(nombres).find(([, v]) => v === ficha)?.[0] ?? 'desconocida'
  return [...new Set(filas.map((f) => `${f.tipo} ${nombre(f.ficha)} ${f.aspecto} ${f.operacion}`))].sort()
}

const organizacion = async (tx: Tx, nombre: string): Promise<string> => {
  const party = await id(tx`insert into party (kind, display_name_cache) values ('ORGANIZATION', ${nombre}) returning id`)
  await tx`insert into organization_profile (party_id, legal_name) values (${party}, ${nombre})`
  return party
}

const sembrar = async (tx: Tx) => {
  const empresa = await organizacion(tx, 'Bodega Sintética SA')
  const otra = await organizacion(tx, 'Otra Sintética SA')
  const persona = await id(tx`insert into party (kind) values ('PERSON') returning id`)
  const compania = await id(tx`
    insert into insurer (organization_party_id, canonical_name) values (${await organizacion(tx, 'Aseguradora Sintética')}, 'Aseguradora Sintética') returning id`)
  const poliza = await id(tx`insert into policy (insurer_id, policy_number) values (${compania}, 'SINT-C-1') returning id`)
  const version = await id(tx`
    insert into policy_version (policy_id, version_number, effective_from, holder_party_id, term_start_date, term_end_date, renewal_mode, status, source_event_type)
    values (${poliza}, 1, '2026-06-01', ${empresa}, '2026-06-01', '2027-06-01', 'MANUAL', 'ACTIVE', 'ISSUANCE') returning id`)
  const usuario = await id(tx`
    insert into app_user (email, status, auth_provider, role) values ('cambios@sintetico.test', 'ACTIVE', 'google', 'OPERADOR') returning id`)
  const tarea = await id(tx`insert into task (title, party_id, created_by_user_id) values ('Sintética', ${empresa}, ${usuario}) returning id`)
  return { empresa, otra, persona, compania, poliza, version, usuario, tarea }
}

describe('registro de cambios (0085)', () => {
  it('anota la ficha y el aspecto de cada tabla del cliente', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const ve = (accion: () => Promise<unknown>) => anota(tx, m, accion)

      assert.deepEqual(await ve(() => tx`update party set description = 'x' where id = ${m.empresa}`), ['cliente empresa datos CAMBIO'])
      assert.deepEqual(await ve(() => tx`update organization_profile set activity = 'x' where party_id = ${m.empresa}`), ['cliente empresa datos CAMBIO'])
      assert.deepEqual(
        await ve(() => tx`insert into person_profile (party_id, first_name, last_name) values (${m.persona}, 'Ana', 'Sintética')`),
        ['cliente persona datos CAMBIO'],
      )
      assert.deepEqual(
        await ve(() => tx`insert into contact_point (party_id, channel, value, normalized_value) values (${m.empresa}, 'EMAIL', 'a@sintetico.test', 'a@sintetico.test')`),
        ['cliente empresa contactos CAMBIO'],
      )
      assert.deepEqual(
        await ve(() => tx`insert into organization_membership (organization_party_id, person_party_id, kind) values (${m.empresa}, ${m.persona}, 'CONTACT')`),
        ['cliente empresa contactos CAMBIO', 'cliente persona contactos CAMBIO'],
      )
      assert.deepEqual(
        await ve(() => tx`insert into client_location (party_id, name, created_by_user_id) values (${m.empresa}, 'Planta', ${m.usuario})`),
        ['cliente empresa ubicaciones CAMBIO'],
      )
      assert.deepEqual(
        await ve(() => tx`
          insert into document_link (resource_type, resource_id, drive_file_id, drive_url, drive_item_type, reconciliation_status, link_level)
          values ('PARTY', ${m.empresa}, 'f1', 'https://drive.google.com/drive/folders/f1', 'FOLDER', 'NOT_REFERENCED', 'HUMAN')`),
        ['cliente empresa documentos CAMBIO'],
      )
    })
  })

  it('anota la ficha y el aspecto de cada tabla de la póliza, y la renovación en la anterior', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const ve = (accion: () => Promise<unknown>) => anota(tx, m, accion)

      assert.deepEqual(await ve(() => tx`update policy_version set premium = 10 where id = ${m.version}`), ['poliza poliza versiones CAMBIO'])
      assert.deepEqual(
        await ve(() => tx`insert into endorsement (policy_id, number, kind, source_reference) values (${m.poliza}, 1, 'Sintético', 'sintetico-1')`),
        ['poliza poliza endosos CAMBIO'],
      )
      for (const tabla of ['policy_comment', 'policy_renewal_comment'] as const) {
        const autor = tabla === 'policy_comment' ? tx`created_by_user_id` : tx`updated_by_user_id`
        assert.deepEqual(
          await ve(() => tx`insert into ${tx(tabla)} (policy_id, body, ${autor}) values (${m.poliza}, 'Sintético', ${m.usuario})`),
          ['poliza poliza comentarios CAMBIO'],
        )
      }
      assert.deepEqual(
        await ve(() => tx`
          insert into document_link (resource_type, resource_id, drive_file_id, drive_url, drive_item_type, reconciliation_status, link_level)
          values ('POLICY', ${m.poliza}, 'd1', 'https://drive.google.com/file/d/d1/view', 'FILE', 'NOT_REFERENCED', 'HUMAN')`),
        ['poliza poliza documentos CAMBIO'],
      )

      assert.deepEqual(
        await ve(() => tx`
          insert into policy_coverage (policy_id, kind, coverage, effective_from, source_document, source_location, created_by_user_id)
          values (${m.poliza}, 'COBERTURA', 'Sintética', '2026-06-01', 'poliza.pdf', 'p. 1', ${m.usuario})`),
        ['poliza poliza coberturas CAMBIO'],
      )
      const referencia = await id(tx`
        insert into external_reference (source_system, source_entity_type, source_external_id, source_value, relation_type, resolution_status, unresolved_reason)
        values ('fixture', 'SyntheticDocument', 'DOC-1', 'Sintético', 'POLICY_DOCUMENT', 'UNRESOLVED', 'SINTETICO') returning id`)
      assert.deepEqual(
        await ve(() => tx`insert into policy_document_reference (policy_id, external_reference_id) values (${m.poliza}, ${referencia})`),
        ['poliza poliza documentos CAMBIO'],
      )

      const renovacion = await id(tx`insert into policy (insurer_id, policy_number) values (${m.compania}, 'SINT-C-2') returning id`)
      const nombres = { ...m, renovacion }
      assert.deepEqual(await anota(tx, nombres, () => tx`update policy set renewed_from_policy_id = ${m.poliza} where id = ${renovacion}`), [
        'poliza poliza renovacion CAMBIO',
        'poliza renovacion datos CAMBIO',
      ])
      assert.deepEqual(await anota(tx, nombres, () => tx`update policy set renewed_from_policy_id = null where id = ${renovacion}`), [
        'poliza poliza renovacion CAMBIO',
        'poliza renovacion datos CAMBIO',
      ])
    })
  })

  it('un automotor es un cambio del cliente y de cada póliza que lo cubre, también si cambia de dueño o se borra', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const ve = (accion: () => Promise<unknown>) => anota(tx, m, accion)
      const auto = await id(tx`insert into vehicle (party_id, plate, source) values (${m.empresa}, 'AB123CD', 'Zoho') returning id`)
      assert.deepEqual(await ve(() => tx`insert into policy_vehicle (policy_id, vehicle_id) values (${m.poliza}, ${auto})`), ['poliza poliza automotores CAMBIO'])
      assert.deepEqual(await ve(() => tx`update vehicle set brand = 'Sintética' where id = ${auto}`), [
        'cliente empresa automotores CAMBIO',
        'poliza poliza automotores CAMBIO',
      ])
      assert.deepEqual(await ve(() => tx`update vehicle set party_id = ${m.otra} where id = ${auto}`), [
        'cliente empresa automotores CAMBIO',
        'cliente otra automotores CAMBIO',
        'poliza poliza automotores CAMBIO',
      ])
      assert.deepEqual(await ve(() => tx`delete from vehicle where id = ${auto}`), ['cliente otra automotores CAMBIO', 'poliza poliza automotores CAMBIO'])
    })
  })

  it('anota la tarea, su historia y sus asignaciones, y no las acciones de una gestión', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const ve = (accion: () => Promise<unknown>) => anota(tx, m, accion)
      assert.deepEqual(await ve(() => tx`insert into task_event (task_id, kind, body, author_user_id) values (${m.tarea}, 'COMENTARIO', 'Sintético', ${m.usuario})`), ['tarea tarea historia CAMBIO'])
      const accion = await id(tx`
        insert into task_action (task_id, description, assigned_user_id, created_by_user_id) values (${m.tarea}, 'Sintética', ${m.usuario}, ${m.usuario}) returning id`)
      assert.deepEqual(await ve(() => tx`delete from task_action where id = ${accion}`), ['tarea tarea asignaciones CAMBIO'])
      await tx`select set_config('authz.usuario_id', ${m.usuario}, true)`
      assert.deepEqual(await ve(() => setTaskWeekly(tx, m.tarea, true)), ['tarea tarea datos CAMBIO'])
      assert.deepEqual(await ve(() => tx`select eliminar_tarea(${m.tarea})`), ['tarea tarea datos BAJA', 'tarea tarea historia CAMBIO'])

      const gestion = await id(tx`
        insert into service_case (kind, title, party_id, created_by_user_id) values ('OTRO', 'Sintética', ${m.empresa}, ${m.usuario}) returning id`)
      assert.deepEqual(
        await ve(() => tx`
          insert into task_action (service_case_id, description, assigned_user_id, created_by_user_id) values (${gestion}, 'Sintética', ${m.usuario}, ${m.usuario})`),
        [],
      )
    })
  })

  it('borrar una ficha es una BAJA y crearla un ALTA, con la cuenta que lo hizo', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await tx`select set_config('authz.usuario_id', ${m.usuario}, true)`
      assert.ok((await anota(tx, m, () => tx`select eliminar_contacto(${m.persona})`)).includes('cliente persona datos BAJA'))
      assert.ok((await anota(tx, m, () => tx`delete from task where id = ${m.tarea}`)).includes('tarea tarea datos BAJA'))
      assert.ok((await anota(tx, m, () => tx`select eliminar_poliza(${m.poliza})`)).includes('poliza poliza datos BAJA'))
      const filas = await tx<{ operacion: string; actor: string | null }[]>`
        select operation as operacion, actor_user_id as actor from record_change where record_id = ${m.poliza} and aspect = 'datos' order by id`
      assert.deepEqual(filas.map((f) => [f.operacion, f.actor]), [['ALTA', null], ['BAJA', m.usuario]])
    })
  })

  it('guardar sin cambiar nada no anota, ni actualizar sólo la fecha de modificación', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const ve = (accion: () => Promise<unknown>) => anota(tx, m, accion)
      assert.deepEqual(await ve(() => tx`update party set status = status where id = ${m.empresa}`), [])
      assert.deepEqual(await ve(() => tx`update task set title = title, updated_at = now() + interval '1 hour' where id = ${m.tarea}`), [])
      assert.deepEqual(await ve(() => tx`update policy_version set premium = premium where id = ${m.version}`), [])
    })
  })

  it('una importación no anota altas, cambios ni bajas; editar después esos registros, sí', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      let importada = ''
      const anotado = await anota(tx, m, async () => {
        await marcarImportacion(tx, 'sintetica')
        importada = await organizacion(tx, 'Importada Sintética SA')
        await tx`update policy_version set premium = 20 where id = ${m.version}`
        await tx`delete from task where id = ${m.tarea}`
      })
      assert.deepEqual(anotado, [])
      assert.equal((await tx`select 1 from audit_event where action = 'importacion.sintetica' and origin = 'cli'`).length, 1)

      // La marca termina con la transacción; acá se quita a mano para seguir en la misma.
      await tx`select set_config('broker.importacion', '', true)`
      const nombres = { ...m, importada }
      assert.deepEqual(await anota(tx, nombres, () => tx`update party set description = 'x' where id = ${importada}`), ['cliente importada datos CAMBIO'])
      assert.deepEqual(await anota(tx, nombres, () => tx`update policy_version set premium = 30 where id = ${m.version}`), ['poliza poliza versiones CAMBIO'])
    })
  })

  it('la marca de importación no oculta lo que hace una persona o un agente', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await marcarImportacion(tx, 'sintetica')
      await tx`select set_config('authz.usuario_id', ${m.usuario}, true)`
      assert.deepEqual(await anota(tx, m, () => tx`update party set description = 'x' where id = ${m.empresa}`), ['cliente empresa datos CAMBIO'])
    })
  })

  it('lo lee el equipo y nadie lo escribe a mano', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const cliente = await id(tx`insert into app_user (email, status, auth_provider, role) values ('portal@sintetico.test', 'ACTIVE', 'google', 'CLIENTE') returning id`)
      const baja = await id(tx`insert into app_user (email, status, auth_provider, role) values ('baja@sintetico.test', 'INACTIVE', 'google', 'OPERADOR') returning id`)
      const ve = async (usuario: string): Promise<boolean> => {
        await tx`select set_config('role', 'broker_app', true), set_config('authz.usuario_id', ${usuario}, true)`
        const filas = await tx`select 1 from record_change limit 1`
        return filas.length > 0
      }
      assert.deepEqual([await ve(m.usuario), await ve(cliente), await ve(baja)], [true, false, false])
      await ve(m.usuario)
      for (const consulta of [
        (s: Tx) => s`insert into record_change (record_type, record_id, aspect, operation) values ('tarea', gen_random_uuid(), 'datos', 'ALTA')`,
        (s: Tx) => s`update record_change set aspect = 'x'`,
        (s: Tx) => s`delete from record_change`,
        (s: Tx) => s`truncate record_change`,
      ]) {
        await assert.rejects(tx.savepoint(async (s) => { await consulta(s) }), /permission denied/)
      }
    })
  })
})
