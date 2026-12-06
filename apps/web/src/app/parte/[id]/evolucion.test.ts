import assert from 'node:assert/strict'
import { test } from 'node:test'

import { evolucionDeExposicion } from './evolucion.ts'

const v = (itemId: string, createdAt: string, p: string, i: string, vu: string, retired = false) => ({
  itemId,
  createdAt,
  retired,
  fields: { probabilidad: p, impacto: i, vulnerabilidad: vu },
})

test('sin versiones no hay serie', () => {
  const e = evolucionDeExposicion([], '2026-12-06')
  assert.deepEqual(e.puntos, [])
  assert.equal(e.base, null)
  assert.equal(e.hayCambios, false)
})

test('suma los puntajes vigentes al cierre de cada día, dice qué cambió y llega hasta hoy', () => {
  const e = evolucionDeExposicion(
    [
      v('r1', '2026-11-02T13:00:00Z', '4', '4', '3'), // 48
      v('r2', '2026-11-02T14:00:00Z', '2', '3', '2'), // 12
      v('r1', '2026-11-10T13:00:00Z', '2', '4', '3'), // 24: mejoró
      v('r1', '2026-11-10T15:00:00Z', '2', '4', '2'), // 16, mismo día
      v('r2', '2026-11-15T13:00:00Z', '2', '3', '2'), // se guardó sin cambiar el puntaje
      v('r2', '2026-11-20T13:00:00Z', '2', '3', '2', true), // baja
      v('r3', '2026-11-20T14:00:00Z', '', '3', '2'), // nuevo, sin valorar
    ],
    '2026-12-06',
  )
  assert.deepEqual(
    e.puntos.map((p) => [p.dia, p.exposicion, p.porBanda.critico, p.porBanda.sin_valorar]),
    [
      ['2026-11-02', 60, 1, 0],
      ['2026-11-10', 28, 0, 0],
      ['2026-11-20', 16, 0, 1],
      ['2026-12-06', 16, 0, 1],
    ],
  )
  assert.deepEqual(e.puntos[1]?.cambios, [{ itemId: 'r1', tipo: 'valoracion', antes: 48, despues: 16 }])
  assert.deepEqual(e.puntos[2]?.cambios, [
    { itemId: 'r2', tipo: 'baja', antes: 12, despues: null },
    { itemId: 'r3', tipo: 'nuevo', antes: null, despues: null },
  ])
  assert.deepEqual(e.puntos[3]?.cambios, [])
  assert.equal(e.base?.dia, '2026-11-02')
  assert.deepEqual([...e.puntajesEnBase], [['r1', 48], ['r2', 12]])
  assert.equal(e.hayCambios, true)
})

test('una carga en varios días toma como base el punto más alto de la primera semana', () => {
  const e = evolucionDeExposicion(
    [
      v('r1', '2026-12-01T13:00:00Z', '3', '3', '3'), // 27
      v('r2', '2026-12-03T13:00:00Z', '4', '4', '4'), // 64
      v('r1', '2026-12-04T13:00:00Z', '2', '3', '3'), // 18
      v('r3', '2026-12-09T13:00:00Z', '5', '5', '5'), // fuera de la primera semana
    ],
    '2026-12-09',
  )
  assert.equal(e.base?.dia, '2026-12-03')
  assert.equal(e.base.exposicion, 91)
  assert.equal(e.hayCambios, true)
})

test('con un solo día cargado no hay evolución todavía, aunque la serie llegue a hoy', () => {
  const e = evolucionDeExposicion([v('r1', '2026-12-05T13:00:00Z', '3', '5', '4'), v('r2', '2026-12-05T13:10:00Z', '2', '2', '2')], '2026-12-06')
  assert.deepEqual(
    e.puntos.map((p) => [p.dia, p.exposicion]),
    [
      ['2026-12-05', 68],
      ['2026-12-06', 68],
    ],
  )
  assert.equal(e.base?.dia, '2026-12-05')
  assert.equal(e.hayCambios, false)
})

test('el día es el de Argentina y un riesgo sin valorar suma cero', () => {
  const e = evolucionDeExposicion([v('r1', '2026-11-03T01:30:00Z', '5', '', '1')], '2026-11-02')
  assert.deepEqual(
    e.puntos.map((p) => [p.dia, p.exposicion, p.porBanda.sin_valorar]),
    [['2026-11-02', 0, 1]],
  )
  assert.equal(e.hayCambios, false)
})
