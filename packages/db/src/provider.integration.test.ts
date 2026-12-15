// Proveedores (0054) e interlocutores de un siniestro vinculados a la base. Contra Postgres
// real, con datos sintéticos y cada caso en una transacción revertida.

import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import { addClaimContact, listClaimContactCandidates, listClaimContacts } from './claim-contact.ts'
import { listClients } from './policy-query.ts'
import { createProvider, getProviderStatus, listProviders, updateProviderCategory } from './provider.ts'
import { createServiceCase } from './service-case.ts'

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

interface Mundo {
  readonly empresa: string
  readonly empleada: string
  readonly aseguradora: string
  readonly op: string
  readonly revisor: string
}

const sembrar = async (tx: postgres.TransactionSql): Promise<Mundo> => {
  const party = async (kind: string): Promise<string> => uno(await tx<{ id: string }[]>`insert into party (kind) values (${kind}) returning id`).id
  const empresa = await party('ORGANIZATION')
  await tx`insert into organization_profile (party_id, legal_name) values (${empresa}, 'EMPRESA SINTÉTICA SA')`
  const empleada = await party('PERSON')
  await tx`insert into person_profile (party_id, first_name, last_name) values (${empleada}, 'Lola', 'Sintética')`
  await tx`insert into organization_membership (organization_party_id, person_party_id) values (${empresa}, ${empleada})`
  const aseguradora = await party('ORGANIZATION')
  await tx`insert into insurer (organization_party_id, canonical_name) values (${aseguradora}, 'Aseguradora Sintética')`
  const usuario = async (email: string, role: string): Promise<string> =>
    uno(await tx<{ id: string }[]>`insert into app_user (email, status, auth_provider, role) values (${email}, 'ACTIVE', 'google', ${role}) returning id`).id
  return { empresa, empleada, aseguradora, op: await usuario('op@sintetico.test', 'OPERADOR'), revisor: await usuario('rev@sintetico.test', 'REVISOR') }
}

const como = async (tx: postgres.TransactionSql, usuario: string): Promise<void> => {
  await tx`reset role`
  await tx`select set_config('authz.usuario_id', ${usuario}, true)`
  await tx`set local role broker_app`
}

describe('proveedores (0054)', () => {
  it('una aseguradora es proveedor Compañía; el equipo carga los demás y no se listan como clientes', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await como(tx, m.op)
      assert.deepEqual(await getProviderStatus(tx, m.aseguradora), { category: 'COMPANIA', insurer: true })

      const creado = await createProvider(tx, { category: 'LIQUIDADOR', name: ' estudio sintético ', phone: '261 555 0101', email: 'Liq@Sintetico.test' })
      assert.equal(creado.kind, 'ok')
      const liquidador = creado.partyId
      assert.deepEqual(await createProvider(tx, { category: 'COMPANIA', name: 'Otra', phone: '', email: '' }), {
        kind: 'invalid',
        message: 'Elegí una categoría de la lista.',
      })

      const lista = await listProviders(tx, '', 50)
      assert.deepEqual(
        lista.providers.map((p) => [p.name, p.category, p.phones, p.emails]),
        [
          ['Aseguradora Sintética', 'COMPANIA', [], []],
          ['Estudio Sintético', 'LIQUIDADOR', ['261 555 0101'], ['liq@sintetico.test']],
        ],
      )
      assert.deepEqual((await listProviders(tx, 'estudio', 50)).providers.map((p) => p.partyId), [liquidador])
      assert.deepEqual((await listClients(tx, 'ORGANIZATION', '', 50)).clients.map((c) => c.partyId), [m.empresa])

      assert.deepEqual(await updateProviderCategory(tx, liquidador, 'TALLER'), { kind: 'ok' })
      assert.equal((await getProviderStatus(tx, liquidador))?.category, 'TALLER')
      assert.equal((await updateProviderCategory(tx, m.aseguradora, 'TALLER')).kind, 'invalid')
      assert.equal(await getProviderStatus(tx, m.empresa), null)

      // Quien no es del equipo no carga proveedores.
      await como(tx, m.revisor)
      await assert.rejects(createProvider(tx, { category: 'OTRO', name: 'Otro', phone: '', email: '' }), /row-level security/)
    })
  })

  it('un interlocutor puede ser el cliente, uno de sus contactos o un proveedor, con sus datos de la base', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await como(tx, m.op)
      const creado = await createProvider(tx, { category: 'TALLER', name: 'Taller Sintético', phone: '', email: 'taller@sintetico.test' })
      const taller = creado.kind === 'ok' ? creado.partyId : ''
      const siniestro = await createServiceCase(tx, {
        kind: 'SINIESTRO', title: 'Choque', partyId: m.empresa, policyId: null, dueDate: null, note: null,
      })

      assert.deepEqual(
        (await listClaimContactCandidates(tx, siniestro)).map((c) => [c.name, c.category]),
        [
          ['EMPRESA SINTÉTICA SA', null],
          ['Lola Sintética', null],
          ['Aseguradora Sintética', 'COMPANIA'],
          ['Taller Sintético', 'TALLER'],
        ],
      )

      await addClaimContact(tx, siniestro, { role: 'TALLER', partyId: taller, name: '', contact: null, assignedUserId: null, pending: null })
      await addClaimContact(tx, siniestro, { role: 'CLIENTE', partyId: m.empleada, name: '', contact: 'lola@sintetico.test', assignedUserId: null, pending: null })
      await addClaimContact(tx, siniestro, { role: 'GESTOR', partyId: null, name: 'Gestor Sintético', contact: null, assignedUserId: null, pending: null })
      assert.deepEqual(
        (await listClaimContacts(tx, siniestro)).map((k) => [k.role, k.name, k.partyId, k.emails, k.contact]),
        [
          ['CLIENTE', 'Lola Sintética', m.empleada, [], 'lola@sintetico.test'],
          ['GESTOR', 'Gestor Sintético', null, [], null],
          ['TALLER', 'Taller Sintético', taller, ['taller@sintetico.test'], null],
        ],
      )

      // Un contacto que es interlocutor no se elimina.
      const [bloqueos] = await tx<{ b: string[] }[]>`select public.bloqueos_de_contacto(${taller}) as b`
      assert.deepEqual(bloqueos?.b, ['GESTIONES'])
    })
  })
})
