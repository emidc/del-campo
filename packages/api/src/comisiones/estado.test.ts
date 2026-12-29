import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { Commission, CommissionAccount } from '@del-campo/db'

import { leerImporte } from './comisiones.ts'
import { armarControl, limiteParaFacturar, queFalta } from './estado.ts'
import { armarHistoria, totalDelMes } from './historia.ts'

const cuenta = (id: string, d: Partial<CommissionAccount> = {}): CommissionAccount => ({ id, company: id, holder: null, billingNote: null, billByDay: null, monthly: true, ...d })
const comision = (d: Partial<Commission>): Commission => ({
  id: 'c', accountId: 'A', period: '2026-11-01', reference: null, settledOn: null, settledAmount: null, invoiceNeeded: true,
  invoicedOn: null, invoiceNumber: null, collectedOn: null, collectedAmount: null, note: null, source: 'MANUAL', ...d,
})
const HOY = '2026-12-20'

describe('qué falta en una comisión', () => {
  it('sale de lo cargado, en cualquier orden', () => {
    assert.equal(queFalta(comision({ settledOn: '2026-12-02' }), HOY), 'FACTURAR')
    assert.equal(queFalta(comision({ collectedOn: '2026-12-02', collectedAmount: '1' }), HOY), 'FACTURAR')
    assert.equal(queFalta(comision({ settledOn: '2026-12-02', invoicedOn: '2026-12-05' }), HOY), 'COBRO')
    assert.equal(queFalta(comision({ settledOn: '2026-12-02', invoicedOn: '2026-12-04' }), HOY), 'RECLAMAR')
    assert.equal(queFalta(comision({ invoicedOn: '2026-12-04', collectedOn: '2026-12-10', collectedAmount: '1' }), HOY), 'NADA')
    assert.equal(queFalta(comision({ invoiceNeeded: false, settledOn: '2026-12-10' }), HOY), 'COBRO')
  })

  it('el límite para facturar cae en el mes en que liquidó y no pasa del último día', () => {
    assert.equal(limiteParaFacturar(comision({ settledOn: '2026-12-02' }), cuenta('A', { billByDay: 15 })), '2026-12-15')
    assert.equal(limiteParaFacturar(comision({ settledOn: '2026-02-02' }), cuenta('A', { billByDay: 31 })), '2026-02-28')
    assert.equal(limiteParaFacturar(comision({ settledOn: '2026-12-28' }), cuenta('A', { billByDay: 10 })), '2027-01-10')
    assert.equal(limiteParaFacturar(comision({ settledOn: '2026-12-02', invoicedOn: '2026-12-03' }), cuenta('A', { billByDay: 15 })), null)
  })

  it('suma lo que no se cobró y pone primero lo que vence, después los reclamos más grandes', () => {
    const cuentas = [cuenta('A', { billByDay: 22 })]
    const c = armarControl(
      cuentas,
      [
        comision({ id: '1', settledOn: '2026-12-01', settledAmount: '10', invoicedOn: '2026-12-01' }),
        comision({ id: '2', settledOn: '2026-12-01', settledAmount: '30', invoicedOn: '2026-12-01' }),
        comision({ id: '3', settledOn: '2026-12-15', settledAmount: '5' }),
        comision({ id: '4', collectedOn: '2026-12-15', collectedAmount: '7' }),
        comision({ id: '5', invoicedOn: '2026-12-15' }),
      ],
      '2026-11',
      HOY,
    )
    assert.deepEqual(c.pendiente, { facturado: 40, porFacturar: 5, sinImporte: 1 })
    assert.deepEqual(c.porMover.map((f) => f.comision?.id), ['3', '4', '2', '1', '5'])
  })

  it('avisa la liquidación que falta desde el primer mes cargado, sólo de las cuentas mensuales', () => {
    const cuentas = [cuenta('A'), cuenta('B'), cuenta('C', { monthly: false })]
    const cargada = comision({ settledOn: '2026-12-02' })
    const c = armarControl(cuentas, [cargada], '2026-11', HOY, '2026-11')
    // Cargar una vieja, de antes de empezar el control, no marca faltantes.
    assert.equal(armarControl(cuentas, [cargada], '2026-11', HOY).porMover.length, 1)
    assert.deepEqual(c.porMover.map((f) => [f.cuenta.id, f.mes, f.falta]), [['A', '2026-11', 'FACTURAR'], ['B', '2026-11', 'LIQUIDACION']])
    assert.equal(c.delMes.length, 2)
    assert.equal(armarControl(cuentas, [], '2026-11', HOY).porMover.length, 0)
    // Los primeros días del mes todavía no se da por demorada.
    assert.equal(armarControl(cuentas, [cargada], '2026-11', '2026-12-04', '2026-11').porMover.length, 1)
  })
})

describe('historia ajustada', () => {
  const indice = [
    { month: '2016-12', value: '100' },
    { month: '2024-11', value: '200' },
    { month: '2026-10', value: '500' },
    { month: '2026-11', value: '1000' },
  ]
  const cobro = (month: string, amount: string, company = 'A') => ({ company, holder: null, month, amount, lastOn: `${month}-10` })

  it('lleva cada cobro a pesos del último mes con IPC', () => {
    const h = armarHistoria([cobro('2024-11', '10'), cobro('2026-10', '100'), cobro('2026-11', '50', 'A ART'), cobro('2026-12', '7')], indice, '2026-12')
    assert.ok(h)
    assert.equal(h.base, '2026-11')
    assert.deepEqual(h.anios.map((a) => [a.anio, a.nominal, a.ajustado]), [['2024', 10, 50], ['2026', 157, 257]])
    // Diciembre está en curso: no entra en los últimos 12 meses.
    assert.deepEqual([h.periodo, h.ultimos], [{ desde: '2025-12', hasta: '2026-11' }, { nominal: 150, ajustado: 250 }])
    assert.deepEqual(h.companias.map((g) => [g.nombre, g.ultimos]), [['A', 200], ['A ART', 50]])
    assert.deepEqual(h.mayor, { nombre: 'A', parte: 1 })
  })

  it('compara un mes con el mismo del año anterior, sólo si terminó y tiene IPC', () => {
    const cobros = [cobro('2024-11', '10'), cobro('2025-11', '4'), cobro('2026-11', '60'), cobro('2026-12', '9')]
    const conAnterior = [...indice.slice(0, 2), { month: '2025-11', value: '100' }, ...indice.slice(2)]
    assert.deepEqual(totalDelMes(cobros, conAnterior, '2026-11', '2026-12'), { cobrado: 60, variacion: 0.5 })
    assert.deepEqual(totalDelMes(cobros, conAnterior, '2026-12', '2026-12'), { cobrado: 9, variacion: null })
  })

  it('un mes cerrado que todavía no tiene IPC no entra en la comparación', () => {
    assert.equal(armarHistoria([cobro('2026-11', '100')], indice.slice(0, 3), '2026-12')?.periodo.hasta, '2026-10')
  })

  it('no compara con 12 meses que la historia no cubre', () => {
    assert.equal(armarHistoria([cobro('2026-10', '100')], indice, '2026-12')?.anteriores, null)
    assert.equal(armarHistoria([], indice, '2026-12'), null)
  })
})

describe('leer un importe', () => {
  it('acepta el formato argentino y el decimal', () => {
    assert.deepEqual(['124.842,44', '1234.56', '12.500', '$ 1.000', '-88,00', 'mil', '1,2,3'].map(leerImporte), ['124842.44', '1234.56', '12500', '1000', '-88.00', null, null])
  })
})
