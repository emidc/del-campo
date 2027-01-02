// Las tareas del MCP como las llama el agente: por `conDatos`, a nombre de quien lo conectó,
// contra Postgres real con datos sintéticos y cada caso revertido.

import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'

import { commentTask, countUnreadAgentLoads, createTask, deleteTask } from '@del-campo/db'
import postgres from 'postgres'

import { conDatos } from '../acceso/datos.ts'
import { origenDeTareaCon } from '../polizas/carga-de-agente.ts'
import type { Principal } from '../session/admission.ts'
import { HERRAMIENTAS_MCP } from './herramientas.ts'
import { ErrorDeHerramienta } from './servidor.ts'

const databaseUrl = process.env.DATABASE_URL
if (databaseUrl === undefined || databaseUrl === '') {
  throw new Error('DATABASE_URL no está configurada: las herramientas de tareas requieren PostgreSQL real.')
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

const MANU: Principal = { sub: 'sub-manu', email: 'manu@sintetico.test', displayName: null }
const EVA: Principal = { sub: 'sub-eva', email: 'eva@sintetico.test', displayName: null }

const uno = <T>(filas: readonly T[]): T => {
  const [fila] = filas
  if (fila === undefined) throw new Error('se esperaba una fila')
  return fila
}

const usuario = async (tx: postgres.TransactionSql, nombre: string, p: Principal, status: string): Promise<string> => {
  const { id } = uno(await tx<{ id: string }[]>`
    insert into app_user (email, status, auth_provider, role, display_name)
    values (${p.email}, ${status}, 'google', 'OPERADOR', ${nombre}) returning id`)
  await tx`insert into user_credential (user_id, provider, subject) values (${id}, 'google', ${p.sub})`
  return id
}

const sembrar = async (tx: postgres.TransactionSql) => {
  const org = async (nombre: string): Promise<string> => {
    const { id } = uno(await tx<{ id: string }[]>`insert into party (kind, display_name_cache) values ('ORGANIZATION', ${nombre}) returning id`)
    await tx`insert into organization_profile (party_id, legal_name) values (${id}, ${nombre})`
    return id
  }
  const [empresa, otra] = [await org('Bodega Sintética SA'), await org('Otra Sintética SA')]
  const aseguradora = uno(await tx<{ id: string }[]>`
    insert into insurer (organization_party_id, canonical_name) values (${await org('Aseguradora Sintética')}, 'Aseguradora Sintética') returning id`).id
  const poliza = uno(await tx<{ id: string }[]>`insert into policy (insurer_id, policy_number) values (${aseguradora}, 'SINT-T-1') returning id`).id
  await tx`
    insert into policy_version (policy_id, version_number, effective_from, holder_party_id, term_start_date, term_end_date, renewal_mode, status, source_event_type)
    values (${poliza}, 1, '2026-06-01', ${empresa}, '2026-06-01', '2027-06-01', 'MANUAL', 'ACTIVE', 'ISSUANCE')`
  return {
    empresa,
    otra,
    poliza,
    manu: await usuario(tx, 'Manu', MANU, 'ACTIVE'),
    eva: await usuario(tx, 'Eva', EVA, 'ACTIVE'),
    baja: await usuario(tx, 'Baja', { sub: 'sub-baja', email: 'baja@sintetico.test', displayName: null }, 'INACTIVE'),
  }
}

interface Tarea {
  readonly resultado: string
  readonly tarea_id: string
  readonly enlace: string
  readonly estado: string
  readonly comentario: string | null
  readonly ultimo_comentario: string | null
  readonly clave: string | null
  readonly agente: string | null
  readonly responsable: { readonly responsable_id: string; readonly nombre: string } | null
  readonly cliente: { readonly cliente_id: string } | null
  readonly poliza: { readonly poliza_id: string; readonly numero: string } | null
  readonly tarea_anterior: Tarea | null
}

const llamar = async <T>(tx: postgres.TransactionSql, nombre: string, argumentos: Record<string, unknown> = {}, principal = MANU): Promise<T> => {
  const h = HERRAMIENTAS_MCP.find((x) => x.name === nombre)
  if (h === undefined) throw new Error(`no existe ${nombre}`)
  const contexto = { principal, usuarioId: '', aplicacion: { connection: 'OAUTH' as const, connectedApp: 'ChatGPT' }, conexion: tx }
  return JSON.parse(JSON.stringify(await h.ejecutar(contexto, argumentos))) as T
}

const crear = (tx: postgres.TransactionSql, argumentos: Record<string, unknown>) => llamar<Tarea>(tx, 'crear_tarea', argumentos)
const buscar = async (tx: postgres.TransactionSql, argumentos: Record<string, unknown>, principal = MANU): Promise<readonly Tarea[]> =>
  (await llamar<{ tareas: Tarea[] }>(tx, 'buscar_tareas', argumentos, principal)).tareas

const rechaza = (promesa: Promise<unknown>, patron: RegExp): Promise<void> =>
  assert.rejects(promesa, (error) => error instanceof ErrorDeHerramienta && patron.test(error.message))

const cuantas = async (tx: postgres.TransactionSql): Promise<number> => uno(await tx<{ n: number }[]>`select count(*)::int as n from task`).n

const pedido = (m: { readonly poliza: string; readonly eva: string }) => ({
  titulo: 'Corregir vencimiento',
  comentario: 'Broker OS dice 01/07/2027 y el PDF, 01/04/2027.',
  responsable_id: m.eva,
  poliza_id: m.poliza,
  clave: 'vencimiento',
  prioridad: 'ALTA',
  agente: 'Dot',
  skill: 'conciliacion',
  ejecucion_id: 'corrida-1',
})

describe('herramientas MCP de tareas', () => {
  it('lista los responsables activos y crea la tarea a nombre de uno, con su origen y sin avisar una carga', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const { responsables } = await llamar<{ responsables: { responsable_id: string; nombre: string }[] }>(tx, 'listar_responsables')
      assert.ok(responsables.some((r) => r.responsable_id === m.eva && r.nombre === 'Eva'))
      assert.ok(!responsables.some((r) => r.responsable_id === m.baja))

      const t = await crear(tx, pedido(m))
      assert.deepEqual([t.resultado, t.estado, t.responsable?.nombre, t.cliente?.cliente_id, t.poliza?.numero], ['CREATED', 'PENDIENTE', 'Eva', m.empresa, 'SINT-T-1'])
      assert.ok(t.enlace.endsWith(`/tareas/${t.tarea_id}`))
      assert.deepEqual((await buscar(tx, { responsable_id: m.eva }, EVA)).map((x) => x.tarea_id), [t.tarea_id])

      const origen = await origenDeTareaCon(tx, EVA, t.tarea_id)
      assert.deepEqual([origen?.agentName, origen?.userName, origen?.skillName, origen?.executionId], ['Dot', 'Manu', 'conciliacion', 'corrida-1'])
      const manual = await conDatos(tx, MANU, (d) =>
        createTask(d, { title: 'A mano', partyId: null, policyId: null, serviceCaseId: null, dueDate: null, assignedUserId: null, comment: null }))
      assert.equal(await origenDeTareaCon(tx, EVA, manual), null)
      assert.equal(await conDatos(tx, MANU, (d) => countUnreadAgentLoads(d)), 0)
    })
  })

  it('el mismo hallazgo no crea otra tarea en otra corrida, y uno distinto sí', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const t = await crear(tx, pedido(m))
      const otra = await crear(tx, { ...pedido(m), titulo: 'Revisar la fecha de fin', clave: ' Vencimiento ', ejecucion_id: 'corrida-2', responsable_id: m.manu })
      assert.deepEqual([otra.resultado, otra.tarea_id, otra.responsable?.nombre], ['EXISTING', t.tarea_id, 'Eva'])
      const distinta = await crear(tx, { ...pedido(m), clave: 'Importes endoso 5' })
      assert.deepEqual([distinta.resultado, distinta.clave], ['CREATED', 'importes-endoso-5'])
      // Sin póliza, el hallazgo es del cliente: no se cruza con los de sus pólizas.
      const { poliza_id: _, ...sinPoliza } = pedido(m)
      const delCliente = await crear(tx, { ...sinPoliza, cliente_id: m.empresa })
      assert.equal(delCliente.resultado, 'CREATED')
      assert.equal((await crear(tx, { ...sinPoliza, cliente_id: m.otra })).resultado, 'CREATED')
      assert.equal((await crear(tx, { ...sinPoliza, cliente_id: m.empresa })).tarea_id, delCliente.tarea_id)
      assert.equal(await cuantas(tx), 4)
    })
  })

  it('si la tarea se cerró o se eliminó, lo informa y sólo crea otra si se lo confirman', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const t = await crear(tx, pedido(m))
      await tx`update task set status = 'HECHA', done_at = now() where id = ${t.tarea_id}`
      const cerrada = await crear(tx, pedido(m))
      assert.deepEqual([cerrada.resultado, cerrada.tarea_anterior?.tarea_id, cerrada.tarea_anterior?.estado], ['CONFLICT', t.tarea_id, 'HECHA'])
      assert.equal(await cuantas(tx), 1)

      const nueva = await crear(tx, { ...pedido(m), volver_a_crear: true })
      assert.equal(nueva.resultado, 'CREATED')
      const reintento = await crear(tx, { ...pedido(m), volver_a_crear: true })
      assert.deepEqual([reintento.resultado, reintento.tarea_id], ['EXISTING', nueva.tarea_id])

      await conDatos(tx, MANU, (d) => deleteTask(d, nueva.tarea_id))
      const eliminada = await crear(tx, pedido(m))
      assert.deepEqual([eliminada.resultado, eliminada.tarea_anterior], ['CONFLICT', null])
    })
  })

  it('busca por póliza, estado y texto, también las creadas a mano', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const manual = await conDatos(tx, MANU, (d) =>
        createTask(d, { title: 'Corregir prima', partyId: m.empresa, policyId: m.poliza, serviceCaseId: null, dueDate: null, assignedUserId: m.eva, comment: 'Según la Pólizá' }))
      const t = await crear(tx, pedido(m))
      const todas = await buscar(tx, { poliza_id: m.poliza })
      assert.deepEqual(todas.map((x) => x.tarea_id).sort(), [manual, t.tarea_id].sort())
      assert.deepEqual(todas.find((x) => x.tarea_id === manual)?.agente, null)
      assert.deepEqual([todas.find((x) => x.tarea_id === t.tarea_id)?.agente, todas.find((x) => x.tarea_id === t.tarea_id)?.clave], ['Dot', 'vencimiento'])
      assert.deepEqual((await buscar(tx, { texto: 'SEGÚN LA POLIZA' })).map((x) => x.comentario), ['Según la Pólizá'])
      assert.equal((await buscar(tx, { texto: 'sintetica', cliente_id: m.empresa })).length, 2)
      assert.equal((await buscar(tx, { cliente_id: m.otra })).length, 0)
      await tx`update task set status = 'HECHA', done_at = now() where id = ${manual}`
      assert.deepEqual((await buscar(tx, { poliza_id: m.poliza })).map((x) => x.tarea_id), [t.tarea_id])
      assert.deepEqual((await buscar(tx, { poliza_id: m.poliza, estado: 'HECHA' })).map((x) => x.tarea_id), [manual])
      assert.equal((await buscar(tx, { poliza_id: m.poliza, estado: 'TODAS' })).length, 2)
      await rechaza(buscar(tx, { estado: 'cualquiera' }), /estado/)
    })
  })

  it('relee varias tareas por id en una llamada, en cualquier estado y con su último comentario', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const t = await crear(tx, pedido(m))
      const cerrada = await crear(tx, { ...pedido(m), clave: 'otra' })
      await crear(tx, { ...pedido(m), clave: 'ajena' })
      await conDatos(tx, EVA, (d) => commentTask(d, t.tarea_id, 'Ya se lo pedí a la compañía.'))
      await tx`update task set status = 'HECHA', done_at = now() where id = ${cerrada.tarea_id}`
      const inexistente = '11111111-1111-4111-8111-111111111111'

      const leidas = await buscar(tx, { tarea_ids: [t.tarea_id.toUpperCase(), cerrada.tarea_id, inexistente, t.tarea_id] })
      assert.deepEqual(leidas.map((x) => [x.tarea_id, x.estado]), [[t.tarea_id, 'PENDIENTE'], [cerrada.tarea_id, 'HECHA']])
      assert.deepEqual([leidas[0]?.comentario, leidas[0]?.ultimo_comentario], [pedido(m).comentario, 'Ya se lo pedí a la compañía.'])
      assert.deepEqual((await buscar(tx, { tarea_ids: [t.tarea_id, cerrada.tarea_id], estado: 'HECHA' })).map((x) => x.tarea_id), [cerrada.tarea_id])

      for (const tarea_ids of [[], 'x', ['x'], Array.from({ length: 51 }, () => inexistente)]) await rechaza(buscar(tx, { tarea_ids }), /tarea_ids/)
    })
  })

  it('no asigna a otro si el responsable no sirve, ni acepta una póliza de otro cliente', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      for (const responsable_id of [m.baja, '11111111-1111-4111-8111-111111111111']) await rechaza(crear(tx, { ...pedido(m), responsable_id }), /responsable no existe/)
      await rechaza(crear(tx, { ...pedido(m), responsable_id: undefined }), /listar_responsables/)
      await rechaza(crear(tx, { ...pedido(m), clave: ' - ' }), /clave/)
      await rechaza(crear(tx, { ...pedido(m), vencimiento: '01/04/2027' }), /AAAA-MM-DD/)
      await rechaza(crear(tx, { ...pedido(m), prioridad: 'URGENTE' }), /prioridad/)
      await rechaza(crear(tx, { ...pedido(m), cliente_id: m.otra }), /no es de ese cliente/)
      await rechaza(crear(tx, { ...pedido(m), poliza_id: m.empresa }), /No existe una póliza/)
      assert.equal(await cuantas(tx), 0)
    })
  })
})
