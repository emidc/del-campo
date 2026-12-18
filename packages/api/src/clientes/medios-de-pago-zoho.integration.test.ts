// Medios de pago traídos de Zoho: se cargan cifrados con la clave de la app, a nombre de quien
// corre el script, sin titular, y la ficha los muestra como cualquier otro. Contra Postgres
// real, con datos inventados y en una transacción revertida. La CLI se prueba sólo hasta
// antes de la base: sin las columnas de Zoho no sigue, y nunca imprime un número.

import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

import { aplicarMediosDePagoZoho, mediosExistentes, planificarMediosDePagoZoho, vinculosDeClientes } from '@del-campo/db'
import postgres from 'postgres'

import { cifrar } from '../correo/cifrado.ts'
import type { Principal } from '../session/admission.ts'
import { mediosDePagoCon, revelarNumeroCon } from './medios-de-pago.ts'

const databaseUrl = process.env.DATABASE_URL
if (databaseUrl === undefined || databaseUrl === '') {
  throw new Error('DATABASE_URL no está configurada: la carga de medios de pago desde Zoho requiere PostgreSQL real.')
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

const quien: Principal = { sub: 'sub-medios-zoho', email: 'sub-medios-zoho@sintetico.test', displayName: null }
const CLAVE = randomBytes(32)
const VISA = '4111111111111111'
const CBU = '0070999000000123456784'

describe('medios de pago desde Zoho', () => {
  it('se cargan cifrados, sin titular y a nombre de quien corre el script; la segunda vez no se repiten', async () => {
    await descartable(async (tx) => {
      const [cliente] = await tx<{ id: string }[]>`insert into party (kind, display_name_cache) values ('PERSON', 'Cliente Sintético') returning id`
      const [usuario] = await tx<{ id: string }[]>`
        insert into app_user (email, status, auth_provider, role, display_name)
        values ('sub-medios-zoho@sintetico.test', 'ACTIVE', 'google', 'OPERADOR', 'Ana Sintética') returning id`
      if (cliente === undefined || usuario === undefined) throw new Error('sin semilla')
      await tx`insert into user_credential (user_id, provider, subject) values (${usuario.id}, 'google', 'sub-medios-zoho')`
      await tx`insert into party_source_link (source_system, source_entity_type, source_record_id, party_id) values ('Zoho', 'Contactos', 'zoho-sint-1', ${cliente.id})`

      const filas = [
        { entidad: 'Contactos', zohoId: 'zoho-sint-1', banco: 'Galicia', cbu: `${CBU} (CA)`, tarjetaNumero: VISA, tarjetaMarca: 'Visa', tarjetaVencimiento: '1/6/27' },
      ] as const
      const plan = planificarMediosDePagoZoho(filas, await vinculosDeClientes(tx), await mediosExistentes(tx))
      assert.equal(await aplicarMediosDePagoZoho(tx, plan.altas, usuario.id, (n) => cifrar(n, CLAVE)), 2)

      const medios = await mediosDePagoCon(tx, quien, cliente.id)
      assert.deepEqual(
        medios.map((m) => [m.kind, m.cardBrand, m.holderName, m.cardExpiry, m.bank, m.last4, m.updatedBy]),
        [
          ['DEBITO', null, null, null, 'Banco Galicia', '6784', 'Ana Sintética'],
          ['CREDITO', 'VISA', null, '2027-06-01', 'Galicia', '1111', 'Ana Sintética'],
        ],
      )
      const [debito, tarjeta] = medios
      assert.ok(debito !== undefined && tarjeta !== undefined)
      assert.deepEqual(await revelarNumeroCon(tx, quien, CLAVE, cliente.id, debito.id), { ok: true, numero: CBU })
      assert.deepEqual(await revelarNumeroCon(tx, quien, CLAVE, cliente.id, tarjeta.id), { ok: true, numero: VISA })

      const otraVez = planificarMediosDePagoZoho(filas, await vinculosDeClientes(tx), await mediosExistentes(tx))
      assert.deepEqual([otraVez.altas.length, otraVez.yaCargados], [0, 2])
    })
  })

  it('la CLI no sigue si al export le faltan las columnas, y no imprime números', () => {
    const carpeta = mkdtempSync(join(tmpdir(), 'medios-zoho-'))
    const contactos = join(carpeta, 'Contactos.csv')
    const cuentas = join(carpeta, 'Cuentas.csv')
    writeFileSync(contactos, `ID de registro,Banco,CBU,Tarjeta Nro\nzoho-sint-1,Galicia,${CBU},${VISA}\n`)
    writeFileSync(cuentas, 'ID de registro,Banco,CBU,Tarjeta número,Tarjeta marca,Tarjeta vencimiento\n')
    const cli = fileURLToPath(new URL('./medios-de-pago-zoho-cli.ts', import.meta.url))
    let salida = ''
    try {
      execFileSync(process.execPath, [cli, contactos, cuentas, '--usuario=ana@sintetico.test'], {
        env: { ...process.env, MEDIOS_DE_PAGO_DATABASE_URL: databaseUrl, MEDIOS_DE_PAGO_KEY: CLAVE.toString('base64') },
        stdio: 'pipe',
      })
      assert.fail('tenía que cortar')
    } catch (error) {
      const e = error as { status?: number; stdout?: Buffer; stderr?: Buffer }
      assert.equal(e.status, 1)
      salida = `${e.stdout?.toString() ?? ''}${e.stderr?.toString() ?? ''}`
    }
    assert.match(salida, /no tiene «Tarjeta número» o «Tarjeta», «Tarjeta marca», «Tarjeta vencimiento»/)
    assert.match(salida, /Encabezados parecidos: Banco, CBU, Tarjeta Nro/)
    assert.equal(salida.includes(VISA) || salida.includes(CBU), false)
  })
})
