import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { TaskSummary } from '@del-campo/api'

import { agruparPorFecha, atajosDeFecha, urgenciaDeTarea, vencimientoDeTarea } from './senales.ts'

const HOY = '2026-12-28'
const tarea = (id: string, dueDate: string | null, priority: TaskSummary['priority'] = null) =>
  ({ id, dueDate, priority, status: 'PENDIENTE' }) as TaskSummary

test('la lista se agrupa por fecha, sin grupos vacíos y con la prioridad alta primero', () => {
  const grupos = agruparPorFecha(
    [tarea('lejos', '2027-01-04'), tarea('sin', null), tarea('hoy', HOY), tarea('hoy-alta', HOY, 'ALTA'), tarea('ayer', '2026-12-27'), tarea('domingo', '2027-01-03')],
    HOY,
  )
  assert.deepEqual(
    grupos.map((g) => [g.etiqueta, g.tareas.map((t) => t.id)]),
    [
      ['Vencidas', ['ayer']],
      ['Hoy', ['hoy-alta', 'hoy']],
      ['Esta semana', ['domingo']],
      ['Más adelante', ['lejos']],
      ['Sin fecha', ['sin']],
    ],
  )
  assert.deepEqual(agruparPorFecha([tarea('hoy', HOY)], HOY).map((g) => g.clave), ['HOY'])
})

test('una tarea hecha no vence', () => {
  assert.equal(vencimientoDeTarea({ dueDate: '2026-12-01', status: 'HECHA' }, HOY), null)
  assert.equal(urgenciaDeTarea({ dueDate: '2026-12-01', status: 'PENDIENTE' }, HOY), 'VENCIDO')
  assert.equal(urgenciaDeTarea({ dueDate: HOY, status: 'EN_CURSO' }, HOY), 'POR_VENCER')
  assert.equal(urgenciaDeTarea({ dueDate: '2027-02-01', status: 'EN_CURSO' }, HOY), null)
})

test('los atajos son hoy, mañana y el lunes que viene', () => {
  assert.deepEqual(atajosDeFecha('2026-12-28').map((a) => a.fecha), ['2026-12-28', '2026-12-29', '2027-01-04'])
  assert.deepEqual(atajosDeFecha('2026-12-30').map((a) => a.fecha), ['2026-12-30', '2026-12-31', '2027-01-04'])
  assert.deepEqual(atajosDeFecha('2027-01-03').map((a) => a.etiqueta), ['Hoy', 'Mañana'])
})
