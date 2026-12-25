// Un solo formato de número de póliza (0068), con números sintéticos: la regla de cada compañía,
// el trigger y lo que la migración hace con las pólizas ya cargadas.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) throw new Error('DATABASE_URL no está configurada: este test requiere PostgreSQL real.')
const sql = postgres(databaseUrl, { max: 1, onnotice: () => undefined })
after(() => sql.end())

const migracion = (...ruta: string[]): string => readFileSync(join(import.meta.dirname, '..', 'migrations', ...ruta), 'utf8')
const SUBIR = migracion('0068_numero_de_poliza_unico.sql')
const BAJAR = migracion('down', '0068_numero_de_poliza_unico.sql')

class Revertir extends Error {}
const descartable = async (fn: (tx: postgres.TransactionSql) => Promise<void>): Promise<void> => {
  try {
    await sql.begin(async (tx) => {
      await fn(tx)
      throw new Revertir()
    })
  } catch (error) {
    if (!(error instanceof Revertir)) throw error
  }
}

const CASOS: readonly (readonly [string, string, string])[] = [
  ['Cualquiera', '000001234567', '1234567'],
  ['Cualquiera', ' 1.234.567 ', '1234567'],
  ['Cualquiera', '1234567 / 3', '1234567/3'],
  ['Cualquiera', '1.234.567/1', '1234567/1'],
  ['Cualquiera', '123456.5', '123456/5'],
  ['Cualquiera', '0', '0'],
  ['Cualquiera', 'Contrato 123456 -  Pza. 7654321', 'Contrato 123456 - Pza. 7654321'],
  ['La Segunda', '60.123.456', '60123456'],
  ['La Segunda', '30-60123456', '60123456'],
  ['La Segunda', '002-030-0060123456-000000', '60123456'],
  ['La Segunda Vida', '1-018-0040123456-000012', '40123456'],
  ['San Cristobal', '01-07-01-30123456', '30123456'],
  ['San Cristóbal', '01070130123456', '30123456'],
  ['San Cristobal', '07-01-02123456/8', '2123456/8'],
  ['La Mercantil Andina', '516123456', '16123456'],
  ['La Mercantil Andina', '5-16123456', '16123456'],
  ['La Mercantil Andina', '05-16123456', '16123456'],
  ['La Mercantil Andina', '016123456', '16123456'],
  ['La Mercantil Andina', '301234567', '301234567'],
  ['Berkley', '4-9012345', '9012345'],
  ['SMG', '912345-0', '912345'],
  ['Zurich', '9-6012345', '96012345'],
  ['Zurich', '14-1234', '140001234'],
  ['Zurich', '14-0001234', '140001234'],
  ['La Caja', '4510-0012345-06', '4510-0012345'],
  ['La Caja', '45100012345', '4510-0012345'],
  ['La Caja', '4510001234506', '4510-0012345'],
  ['La Caja', '45100012345/04', '4510-0012345/04'],
]

describe('número de póliza unificado', () => {
  for (const [compania, escrito, esperado] of CASOS) {
    it(`${compania}: ${escrito} es ${esperado}`, async () => {
      const [fila] = await sql<{ una: string; dos: string }[]>`
        select policy_number_canonical(${compania}, ${escrito}) as una,
          policy_number_canonical(${compania}, policy_number_canonical(${compania}, ${escrito})) as dos`
      assert.deepEqual({ ...fila }, { una: esperado, dos: esperado })
    })
  }

  it('la migración unifica lo cargado, deja los pares para revisar y se puede revertir', async () => {
    await descartable(async (tx) => {
      const [org] = await tx<{ id: string }[]>`insert into party (kind) values ('ORGANIZATION') returning id`
      const [aseguradora] = await tx<{ id: string }[]>`
        insert into insurer (organization_party_id, canonical_name) values (${org?.id ?? ''}, 'La Segunda') returning id`
      const compania = aseguradora?.id ?? ''
      const guardados = async (): Promise<string[]> =>
        (await tx<{ n: string }[]>`select policy_number as n from policy where insurer_id = ${compania}`).map((f) => f.n).sort()
      const viejos = ['001530268', '1530268', '30-60123456', '60999999']

      await tx.unsafe(BAJAR)
      for (const n of viejos) await tx`insert into policy (insurer_id, policy_number) values (${compania}, ${n})`
      await tx.unsafe(SUBIR)
      assert.deepEqual(await guardados(), ['001530268', '1530268', '60123456', '60999999'])

      await tx`insert into policy (insurer_id, policy_number) values (${compania}, '70.123.456')`
      await tx`update policy set policy_number = '002-030-0061000000-000000' where policy_number = '60999999'`
      assert.deepEqual(await guardados(), ['001530268', '1530268', '60123456', '61000000', '70123456'])

      await tx.unsafe(BAJAR)
      assert.deepEqual(await guardados(), ['001530268', '1530268', '30-60123456', '61000000', '70123456'])
    })
  })
})
