import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { grillaDelMes, mesDe, moverMes, nombreDelMes, ocupa } from './mes.ts'

describe('la grilla del calendario', () => {
  it('empieza el lunes y completa las semanas con los meses vecinos', () => {
    const semanas = grillaDelMes('2026-12')
    assert.equal(semanas.length, 5)
    assert.deepEqual(semanas[0]?.slice(0, 2), [
      { fecha: '2026-11-30', delMes: false },
      { fecha: '2026-12-01', delMes: true },
    ])
    assert.deepEqual(semanas.at(-1)?.at(-1), { fecha: '2027-01-03', delMes: false })
  })

  it('un mes que empieza el lunes no agrega una semana anterior', () => {
    const semanas = grillaDelMes('2027-02')
    assert.deepEqual(semanas[0]?.[0], { fecha: '2027-02-01', delMes: true })
    assert.equal(semanas.length, 4)
  })

  it('pasa de mes y de año, y un mes inválido vuelve al de hoy', () => {
    assert.equal(moverMes('2026-12', 1), '2027-01')
    assert.equal(moverMes('2026-01', -1), '2025-12')
    assert.equal(mesDe('2026-13', '2026-12-13'), '2026-12')
    assert.equal(mesDe(undefined, '2026-12-13'), '2026-12')
    assert.equal(mesDe('2027-03', '2026-12-13'), '2027-03')
    assert.equal(nombreDelMes('2026-12'), 'Diciembre de 2026')
  })

  it('un evento de varios días ocupa cada día del rango', () => {
    assert.equal(ocupa('2026-12-28', '2027-01-02', '2026-12-31'), true)
    assert.equal(ocupa('2026-12-28', '2027-01-02', '2027-01-03'), false)
  })
})
