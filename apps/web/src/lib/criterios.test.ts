import assert from 'node:assert/strict'
import { test } from 'node:test'

import { fechaDeHoy } from './criterios.ts'

test('hoy es el día de Mendoza, aunque en UTC ya sea mañana', () => {
  assert.equal(fechaDeHoy(new Date('2026-12-29T01:30:00Z')), '2026-12-28')
  assert.equal(fechaDeHoy(new Date('2026-12-29T03:00:00Z')), '2026-12-29')
})
