import assert from 'node:assert/strict'
import { test } from 'node:test'

import { PUNTAJE_GRAVE, evolucionDeExposicion } from './evolucion.ts'
import { banda } from './riesgos.ts'

const v = (itemId: string, createdAt: string, p: string, i: string, vu: string, retired = false) => ({
  itemId,
  createdAt,
  retired,
  fields: { probabilidad: p, impacto: i, vulnerabilidad: vu },
})

test('sin versiones no hay serie', () => {
  assert.deepEqual(evolucionDeExposicion([], '2026-12-06'), { puntos: [], maximo: null, reduccion: 0 })
})

test('suma los puntajes vigentes al cierre de cada día y llega hasta hoy', () => {
  const e = evolucionDeExposicion(
    [
      v('r1', '2026-11-02T13:00:00Z', '4', '4', '3'), // 48
      v('r2', '2026-11-02T14:00:00Z', '2', '3', '2'), // 12
      v('r1', '2026-11-10T13:00:00Z', '2', '4', '3'), // 24: mejoró
      v('r1', '2026-11-10T15:00:00Z', '2', '4', '2'), // 16, mismo día
      v('r2', '2026-11-20T13:00:00Z', '2', '3', '2', true), // baja
    ],
    '2026-12-06',
  )
  assert.deepEqual(
    e.puntos.map((p) => [p.dia, p.exposicion, p.graves]),
    [
      ['2026-11-02', 60, 1],
      ['2026-11-10', 28, 0],
      ['2026-11-20', 16, 0],
      ['2026-12-06', 16, 0],
    ],
  )
  assert.equal(e.maximo?.dia, '2026-11-02')
  assert.equal(e.reduccion, 73)
})

test('el día es el de Argentina y un riesgo sin valorar suma cero', () => {
  const e = evolucionDeExposicion([v('r1', '2026-11-03T01:30:00Z', '5', '', '1')], '2026-11-02')
  assert.deepEqual(e.puntos, [{ dia: '2026-11-02', exposicion: 0, graves: 0 }])
  assert.equal(e.reduccion, 0)
})

test('el corte de «graves» es el de la banda alta', () => {
  assert.equal(banda(PUNTAJE_GRAVE), 'alto')
  assert.equal(banda(PUNTAJE_GRAVE - 1), 'medio')
})
