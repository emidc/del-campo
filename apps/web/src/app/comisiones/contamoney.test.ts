import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { agrupar, juntar, leerMovimientos, repetidos, sugerir } from './contamoney.ts'

// Con el formato de ContaMoney y datos inventados.
const MUESTRA = `Fecha Categoria Prioridad Concepto Importe
29-12-
2026 Comisiones Otros saldo deudor $AR -8,00
28-12-
2026 Ingresos por Comisiones Otros Meridional $AR 1.234.567,54
28-12-
2026

REPARACIONES O
ARREGLOS Otros Porton $AR -105,00

28-12-
2026 Otros gastos Hogar Necesario visa $AR
-2.468.694,39

23-12-
2026 Supermercado Imprescindibleverduleria $AR -31,00
29/12/26, 13:36 Movimientos | ContaMoney

https://old.contamoney.com/cm/#t=Movimientos 1/356

15-12-
2026 COMISIONES Necesario Productor Inventado $AR -162,73
15-12-
2026 Ingresos por Comisiones Otros La Segunda
ART Vicky $AR 1.102,32
04-12-
2026 Ingresos por Comisiones Otros la segunda bonus $AR 500,00
04-12-
2026 Ingresos por Comisiones Otros la segunda bonus $AR 500,00
03-12-
2026 Ingresos por Comisiones Otros Dólares Life $US 100,00
`

describe('leer ContaMoney', () => {
  const l = leerMovimientos(MUESTRA)

  it('se queda sólo con los ingresos por comisiones, aunque el renglón esté partido', () => {
    assert.deepEqual(
      l.cobros.map((c) => [c.fecha, c.concepto, c.importe]),
      [
        ['2026-12-28', 'meridional', '1234567.54'],
        ['2026-12-15', 'la segunda art vicky', '1102.32'],
        ['2026-12-04', 'la segunda bonus', '500.00'],
        ['2026-12-04', 'la segunda bonus', '500.00'],
      ],
    )
  })

  it('cuenta lo que deja afuera', () => {
    assert.deepEqual([l.movimientos, l.otrasComisiones, l.otraMoneda, l.sinLeer], [10, 2, 1, 0])
  })

  it('avisa si un movimiento no se pudo leer, sin mezclarlo con el siguiente', () => {
    const roto = leerMovimientos('01-12-2026 Ingresos por Comisiones Otros Zurich ilegible 02-12-2026 Ingresos por Comisiones Otros Berkley $AR 10,00')
    assert.deepEqual([roto.sinLeer, roto.cobros.map((c) => c.concepto)], [1, ['berkley']])
  })

  it('conserva dos cobros iguales del mismo día y no repite los de archivos superpuestos', () => {
    assert.equal(new Set(l.cobros.map((c) => c.clave)).size, 4)
    assert.equal(repetidos(l.cobros).length, 1)
    assert.equal(juntar([l, l]).cobros.length, 4)
  })
})

describe('compañía y titular de un concepto', () => {
  it('reconoce la compañía, el ramo y el titular', () => {
    assert.deepEqual(sugerir('la segunda art vicky'), { compania: 'La Segunda ART', titular: 'Victoria', revisar: false })
    assert.deepEqual(sugerir('berckley'), { compania: 'Berkley', titular: '', revisar: false })
    assert.deepEqual(sugerir('asociart art'), { compania: 'Asociart', titular: '', revisar: false })
  })

  it('pide revisar una inicial suelta y lo que no conoce', () => {
    assert.deepEqual(sugerir('meridional j'), { compania: 'Meridional', titular: '', revisar: true })
    assert.deepEqual(sugerir('victoria'), { compania: 'Victoria', titular: '', revisar: true })
  })

  it('usa lo que se eligió en una importación anterior y pone primero lo que hay que revisar', () => {
    const cobros = leerMovimientos(MUESTRA + '02-12-2026 Ingresos por Comisiones Otros algo raro $AR 1,00').cobros
    const grupos = agrupar(cobros, [{ concepto: 'meridional', compania: 'Meridional', titular: 'Josefina' }])
    assert.deepEqual(grupos.map((g) => [g.concepto, g.titular, g.cantidad]), [
      ['algo raro', '', 1],
      ['meridional', 'Josefina', 1],
      ['la segunda art vicky', 'Victoria', 1],
      ['la segunda bonus', '', 2],
    ])
  })
})
