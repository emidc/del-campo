// Comentarios del equipo en una póliza: por `conDatos`, como `broker_app`, con RLS
// decidiendo. Contra Postgres real, con datos sintéticos y cada caso en una transacción
// revertida. Requiere DATABASE_URL con 0062 aplicada.

import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import { AccesoDenegado } from '../acceso/datos.ts'
import type { Principal } from '../session/admission.ts'
import { borrarComentarioDePolizaCon, comentarPolizaCon, comentariosDePolizaCon, editarComentarioDePolizaCon } from './comentarios.ts'

const databaseUrl = process.env.DATABASE_URL
if (databaseUrl === undefined || databaseUrl === '') {
  throw new Error('DATABASE_URL no está configurada: los comentarios requieren PostgreSQL real.')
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

const quien: Principal = { sub: 'sub-comentarios', email: 'sub-comentarios@sintetico.test', displayName: null }

/** Dos pólizas; quien mira es del equipo, o inactivo si se pide. */
const sembrar = async (tx: postgres.TransactionSql, estado = 'ACTIVE') => {
  const [org] = await tx<{ id: string }[]>`insert into party (kind) values ('ORGANIZATION') returning id`
  if (org === undefined) throw new Error('sin semilla')
  const [aseguradora] = await tx<{ id: string }[]>`
    insert into insurer (organization_party_id, canonical_name) values (${org.id}, 'Aseguradora Sintética') returning id`
  if (aseguradora === undefined) throw new Error('sin semilla')
  const [poliza] = await tx<{ id: string }[]>`insert into policy (insurer_id, policy_number) values (${aseguradora.id}, 'SIN-C1') returning id`
  const [otra] = await tx<{ id: string }[]>`insert into policy (insurer_id, policy_number) values (${aseguradora.id}, 'SIN-C2') returning id`
  const [usuario] = await tx<{ id: string }[]>`
    insert into app_user (email, status, auth_provider, role, display_name)
    values ('sub-comentarios@sintetico.test', ${estado}, 'google', 'OPERADOR', 'Ana Sintética') returning id`
  if (poliza === undefined || otra === undefined || usuario === undefined) throw new Error('sin semilla')
  await tx`insert into user_credential (user_id, provider, subject) values (${usuario.id}, 'google', 'sub-comentarios')`
  return { poliza: poliza.id, otra: otra.id }
}

describe('comentarios de una póliza', () => {
  it('el equipo comenta y borra, y queda quién lo escribió', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      assert.equal(await comentarPolizaCon(tx, quien, m.poliza, '  Pidieron cotizar con otra compañía.\r\n'), 'guardado')
      assert.equal(await comentarPolizaCon(tx, quien, m.poliza, 'Ya respondió el productor.'), 'guardado')
      const comentarios = await comentariosDePolizaCon(tx, quien, m.poliza)
      assert.deepEqual(
        comentarios.map((c) => [c.body, c.author]),
        [
          ['Ya respondió el productor.', 'Ana Sintética'],
          ['Pidieron cotizar con otra compañía.', 'Ana Sintética'],
        ],
      )
      assert.equal(await borrarComentarioDePolizaCon(tx, quien, m.poliza, comentarios[0]?.id ?? ''), 'guardado')
      assert.deepEqual((await comentariosDePolizaCon(tx, quien, m.poliza)).map((c) => c.body), ['Pidieron cotizar con otra compañía.'])
    })
  })

  it('cualquiera del equipo edita un comentario y queda quién lo editó', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      assert.equal(await comentarPolizaCon(tx, quien, m.poliza, 'Falta la inspección.'), 'guardado')
      const [usuario] = await tx<{ id: string }[]>`
        insert into app_user (email, status, auth_provider, role, display_name)
        values ('sub-otro@sintetico.test', 'ACTIVE', 'google', 'OPERADOR', 'Beto Sintético') returning id`
      if (usuario === undefined) throw new Error('sin semilla')
      await tx`insert into user_credential (user_id, provider, subject) values (${usuario.id}, 'google', 'sub-otro')`
      const otro: Principal = { sub: 'sub-otro', email: 'sub-otro@sintetico.test', displayName: null }
      const [antes] = await comentariosDePolizaCon(tx, quien, m.poliza)
      if (antes === undefined) throw new Error('sin comentario')
      assert.equal(antes.editedAt, null)
      assert.equal(await editarComentarioDePolizaCon(tx, otro, m.poliza, antes.id, '**Inspección hecha** el 22/12.'), 'guardado')
      const [despues] = await comentariosDePolizaCon(tx, quien, m.poliza)
      if (despues === undefined) throw new Error('sin comentario')
      assert.equal(despues.body, '**Inspección hecha** el 22/12.')
      assert.equal(despues.author, 'Ana Sintética')
      assert.equal(despues.editedBy, 'Beto Sintético')
      assert.ok(despues.editedAt instanceof Date)
      assert.equal(await editarComentarioDePolizaCon(tx, otro, m.poliza, antes.id, '   '), 'vacio')
      assert.equal(await editarComentarioDePolizaCon(tx, otro, m.otra, antes.id, 'Hola'), 'inexistente')
    })
  })

  it('no guarda uno vacío ni borra el de otra póliza', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      assert.equal(await comentarPolizaCon(tx, quien, m.poliza, '  \n '), 'vacio')
      assert.equal(await comentarPolizaCon(tx, quien, m.poliza, 'x'.repeat(5001)), 'vacio')
      assert.equal(await comentarPolizaCon(tx, quien, m.poliza, 'Hola'), 'guardado')
      const [c] = await comentariosDePolizaCon(tx, quien, m.poliza)
      assert.equal(await borrarComentarioDePolizaCon(tx, quien, m.otra, c?.id ?? ''), 'inexistente')
      assert.equal((await comentariosDePolizaCon(tx, quien, m.otra)).length, 0)
      assert.equal((await comentariosDePolizaCon(tx, quien, m.poliza)).length, 1)
    })
  })

  it('al eliminar la póliza se borran sus comentarios', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await comentarPolizaCon(tx, quien, m.poliza, 'Hola')
      await tx`delete from policy where id = ${m.poliza}`
      const [n] = await tx<{ n: number }[]>`select count(*)::int as n from policy_comment where policy_id = ${m.poliza}`
      assert.equal(n?.n, 0)
    })
  })

  it('quien no es del equipo no ve ni escribe comentarios', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx, 'INACTIVE')
      await assert.rejects(comentariosDePolizaCon(tx, quien, m.poliza), AccesoDenegado)
      await assert.rejects(comentarPolizaCon(tx, quien, m.poliza, 'hola'), AccesoDenegado)
    })
  })
})
