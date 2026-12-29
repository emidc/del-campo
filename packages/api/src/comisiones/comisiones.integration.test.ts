// Comisiones: por `conDatos`, como `broker_app`, con RLS decidiendo. Contra Postgres real, con
// datos sintéticos y cada caso en una transacción revertida. Requiere 0078 aplicada.

import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import { conDatos } from '../acceso/datos.ts'
import { HERRAMIENTAS_MCP } from '../mcp/herramientas.ts'
import { ErrorDeHerramienta } from '../mcp/servidor.ts'
import type { Principal } from '../session/admission.ts'
import type { CobroParaImportar, DatosDeComision } from './comisiones.ts'
import {
  cargarInflacionCon,
  conceptosImportadosCon,
  controlDeComisionesCon,
  eliminarComisionCon,
  guardarComisionCon,
  guardarCuentaCon,
  historiaDeComisionesCon,
  importarCobrosCon,
  veComisionesCon,
} from './comisiones.ts'

const databaseUrl = process.env.DATABASE_URL
if (databaseUrl === undefined || databaseUrl === '') throw new Error('DATABASE_URL no está configurada: las comisiones requieren PostgreSQL real.')

const sql = postgres(databaseUrl, { max: 1, prepare: false, onnotice: () => undefined })

after(async () => {
  await sql.end()
})

class Rollback extends Error {}

const VE: Principal = { sub: 'sub-ve', email: 've@sintetico.test', displayName: null }
const NO: Principal = { sub: 'sub-no', email: 'no@sintetico.test', displayName: null }

const conEquipo = async (accion: (tx: postgres.TransactionSql) => Promise<void>): Promise<void> => {
  try {
    await sql.begin(async (tx) => {
      for (const [p, ve] of [[VE, true], [NO, false]] as const) {
        const [u] = await tx<{ id: string }[]>`
          insert into app_user (email, status, auth_provider, role, display_name, sees_commissions)
          values (${p.email}, 'ACTIVE', 'google', 'ADMINISTRADOR', ${p.email}, ${ve}) returning id`
        await tx`insert into user_credential (user_id, provider, subject) values (${u?.id ?? ''}, 'google', ${p.sub})`
      }
      await accion(tx)
      throw new Rollback()
    })
  } catch (error) {
    if (!(error instanceof Rollback)) throw error
  }
}

const CUENTA = { compania: 'Sintética', titular: 'Ana', comoSeFactura: '', diaLimite: '15', mensual: true }
const VACIA: DatosDeComision = {
  cuenta: '', mes: '2026-11', detalle: '', liquidada: '', importeLiquidado: '', llevaFactura: true, facturada: '', factura: '', cobrada: '', importeCobrado: '', nota: '',
}
const HOY = '2026-12-20'

const cuentaDe = async (tx: postgres.TransactionSql): Promise<string> => {
  assert.equal(await guardarCuentaCon(tx, VE, '', CUENTA), 'guardado')
  return (await controlDeComisionesCon(tx, VE, '2026-11', HOY))?.cuentas[0]?.id ?? ''
}

describe('comisiones', () => {
  it('las carga y las completa quien las ve', async () => {
    await conEquipo(async (tx) => {
      const cuenta = await cuentaDe(tx)
      assert.equal(await guardarCuentaCon(tx, VE, '', { ...CUENTA, compania: 'SINTÉTICA' }), 'repetido')
      const datos = { ...VACIA, cuenta, liquidada: '2026-12-02', importeLiquidado: '1.234,56' }
      assert.equal(await guardarComisionCon(tx, VE, '', datos), 'guardado')
      assert.equal(await guardarComisionCon(tx, VE, '', datos), 'repetido')
      const fila = (await controlDeComisionesCon(tx, VE, '2026-11', HOY))?.porMover[0]
      assert.deepEqual([fila?.falta, fila?.limite, fila?.comision?.settledAmount], ['FACTURAR', '2026-12-15', '1234.56'])
      const id = fila?.comision?.id ?? ''
      assert.equal(await guardarComisionCon(tx, VE, id, { ...datos, facturada: '2026-12-03', cobrada: '2026-12-10', importeCobrado: '1.000,00' }), 'guardado')
      assert.equal((await controlDeComisionesCon(tx, VE, '2026-11', HOY))?.porMover.length, 0)
      assert.equal(await eliminarComisionCon(tx, VE, id), 'guardado')
      assert.equal(await eliminarComisionCon(tx, VE, id), 'inexistente')
    })
  })

  it('otra persona del equipo, aunque administre, no ve ni toca nada', async () => {
    await conEquipo(async (tx) => {
      const cuenta = await cuentaDe(tx)
      const datos = { ...VACIA, cuenta, cobrada: '2026-12-10', importeCobrado: '10,00' }
      await guardarComisionCon(tx, VE, '', datos)
      const id = (await controlDeComisionesCon(tx, VE, '2026-11', HOY))?.delMes[0]?.comision?.id ?? ''

      assert.equal(await veComisionesCon(tx, NO), false)
      assert.equal(await controlDeComisionesCon(tx, NO, '2026-11', HOY), null)
      assert.equal(await historiaDeComisionesCon(tx, NO, HOY), null)
      assert.equal(await conceptosImportadosCon(tx, NO), null)
      assert.equal(await guardarComisionCon(tx, NO, id, datos), 'sin_acceso')
      assert.equal(await eliminarComisionCon(tx, NO, id), 'sin_acceso')
      assert.deepEqual(await importarCobrosCon(tx, NO, [COBRO]), { ok: false, problema: 'sin_acceso' })

      // Y sin pasar por el servicio, lo frena la base.
      const filas = await conDatos(tx, NO, async (t) => (await t`select id from commission union all select id from commission_account`).length)
      assert.equal(filas, 0)
      await assert.rejects(
        tx.savepoint((s) => conDatos(s, NO, (t) => t`insert into commission_account (company, created_by_user_id) values ('Otra', authz.usuario())`)),
        /row-level security/,
      )
      await assert.rejects(
        tx.savepoint((s) => conDatos(s, NO, (t) => t`update app_user set sees_commissions = true`)),
        /permission denied/,
      )
    })
  })

  it('la inflación se carga del mes que sigue y se puede corregir la última', async () => {
    await conEquipo(async (tx) => {
      const [ultimo] = await tx<{ sigue: string }[]>`select to_char(max(month) + interval '1 month', 'YYYY-MM') as sigue from price_index`
      assert.equal(await cargarInflacionCon(tx, VE, '2030-01', '1,5'), 'repetido')
      assert.equal(await cargarInflacionCon(tx, VE, ultimo?.sigue ?? '', 'mucha'), 'inflacion')
      assert.equal(await cargarInflacionCon(tx, VE, ultimo?.sigue ?? '', '15'), 'guardado')
      assert.equal(await cargarInflacionCon(tx, VE, ultimo?.sigue ?? '', '1,5'), 'guardado')
      assert.equal(await cargarInflacionCon(tx, VE, '2017-01', '1,5'), 'repetido')
      const [r] = await tx<{ r: string }[]>`select round(a.value / b.value, 3)::text as r from price_index a, price_index b order by a.month desc, b.month desc offset 1 limit 1`
      assert.equal(r?.r, '1.015')
    })
  })
})

const COBRO: CobroParaImportar = { clave: '2026-10-05|sintetica|10.00|1', fecha: '2026-10-05', concepto: 'sintetica', importe: '10.00', compania: 'Sintética', titular: 'Ana' }

describe('importar de ContaMoney', () => {
  it('crea las cuentas y no repite al volver a importar ni lo ya cargado a mano', async () => {
    await conEquipo(async (tx) => {
      const cuenta = await cuentaDe(tx)
      await guardarComisionCon(tx, VE, '', { ...VACIA, cuenta, cobrada: '2026-12-10', importeCobrado: '99,00' })
      const cobros = [
        COBRO,
        { ...COBRO, clave: '2026-10-05|sintetica|10.00|2' },
        { ...COBRO, clave: '2026-12-08|sintetica|99.00|1', fecha: '2026-12-08', importe: '99.00' },
        { ...COBRO, clave: '2016-12-01|otra|5.00|1', fecha: '2016-12-01', concepto: 'otra', importe: '5.00', compania: 'Otra', titular: '' },
      ]
      assert.deepEqual(await importarCobrosCon(tx, VE, cobros), { ok: true, nuevos: 3, salteados: 1 })
      assert.deepEqual(await importarCobrosCon(tx, VE, cobros), { ok: true, nuevos: 0, salteados: 4 })
      assert.deepEqual(await conceptosImportadosCon(tx, VE), [
        { concepto: 'otra', compania: 'Otra', titular: '' },
        { concepto: 'sintetica', compania: 'Sintética', titular: 'Ana' },
      ])
      const h = await historiaDeComisionesCon(tx, VE, HOY)
      assert.deepEqual(h?.anios.map((a) => [a.anio, a.nominal]), [['2016', 5], ['2026', 119]])
      // Un cobro importado que después se carga a mano cuenta una sola vez.

      await importarCobrosCon(tx, VE, [{ ...COBRO, clave: '2026-09-01|sintetica|7.00|1', fecha: '2026-09-01', importe: '7.00' }])
      await guardarComisionCon(tx, VE, '', { ...VACIA, cuenta, mes: '2026-08', cobrada: '2026-09-03', importeCobrado: '7,00' })
      assert.equal((await historiaDeComisionesCon(tx, VE, HOY))?.anios.at(-1)?.nominal, 126)
      // Las importadas son historia: no aparecen como pendientes.
      assert.equal((await controlDeComisionesCon(tx, VE, '2026-10', HOY))?.delMes.length, 0)
    })
  })
})

describe('las herramientas del agente', () => {
  const llamar = (tx: postgres.TransactionSql, principal: Principal, nombre: string, args: Record<string, unknown>) => {
    const h = HERRAMIENTAS_MCP.find((x) => x.name === nombre)
    if (h === undefined) throw new Error(`falta ${nombre}`)
    const base = { principal, aplicacion: { connection: 'OAUTH', connectedApp: 'Sintética' }, conexion: tx } as unknown as Parameters<typeof h.ejecutar>[0]
    return h.ejecutar(base, args) as Promise<Record<string, unknown>>
  }
  const LIQUIDADA = { compania: 'sintética', titular: 'ana', mes: '2026-11', liquidada: '2026-12-02', importe_liquidado: '1234.56' }

  it('completa la misma comisión en correos distintos y no pisa lo guardado', async () => {
    await conEquipo(async (tx) => {
      await cuentaDe(tx)
      assert.equal((await llamar(tx, VE, 'registrar_comision', LIQUIDADA)).resultado, 'CREATED')
      assert.equal((await llamar(tx, VE, 'registrar_comision', LIQUIDADA)).resultado, 'EXISTING')
      const pago = { compania: 'Sintética', titular: 'Ana', mes: '2026-11', cobrada: '2026-12-10', importe_cobrado: '1.000,00' }
      assert.equal((await llamar(tx, VE, 'registrar_comision', pago)).resultado, 'CREATED')
      const otro = await llamar(tx, VE, 'registrar_comision', { ...LIQUIDADA, importe_liquidado: '9' })
      assert.equal(otro.resultado, 'CONFLICT')
      const leido = (await llamar(tx, VE, 'leer_comisiones', { mes: '2026-11' })) as { comisiones: Record<string, unknown>[] }
      assert.deepEqual(leido.comisiones.map((c) => [c.importe_liquidado, c.importe_cobrado, c.falta]), [['1234.56', '1000.00', 'FACTURAR']])
      // El registro de operaciones lo lee todo el equipo: no puede llevar importes.
      const registro = JSON.stringify(await tx`select * from agent_operation`)
      assert.doesNotMatch(registro, /1234|1000/)
    })
  })

  it('no inventa cuentas ni responde a quien no las ve', async () => {
    await conEquipo(async (tx) => {
      await cuentaDe(tx)
      const esperar = (p: Principal, nombre: string, args: Record<string, unknown>, patron: RegExp) =>
        assert.rejects(tx.savepoint((s) => llamar(s, p, nombre, args)), (e: unknown) => e instanceof ErrorDeHerramienta && patron.test(e.message))
      await esperar(VE, 'registrar_comision', { ...LIQUIDADA, compania: 'Desconocida' }, /Cargadas: Sintética \(Ana\)/)
      await esperar(NO, 'registrar_comision', LIQUIDADA, /no ve las comisiones/)
      await esperar(NO, 'leer_comisiones', { mes: '2026-11' }, /no ve las comisiones/)
      assert.equal((await llamar(tx, VE, 'registrar_comision', { ...LIQUIDADA, compania: 'Desconocida', cuenta_nueva: true })).resultado, 'CREATED')
    })
  })
})
